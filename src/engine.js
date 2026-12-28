const STORAGE_KEY = 'piano-learn.progress.v1';
const EMPTY_STATS = { correct: 0, errors: 0, repeats: 0 };
const AUDIO_ERROR = 'Веб-аудио недоступно. Проверьте настройки звука в браузере.';

function readProgress() {
  try {
    const saved = JSON.parse(globalThis.localStorage.getItem(STORAGE_KEY));
    const entries = Object.entries(saved ?? {}).filter(([, value]) => value
      && typeof value.completed === 'boolean'
      && ['attempts', 'bestRepeats', 'bestErrors'].every((key) => (
        Number.isSafeInteger(value[key]) && value[key] >= 0
      )));
    return Object.fromEntries(entries.map(([id, value]) => [id, {
      completed: value.completed,
      attempts: value.attempts,
      bestRepeats: value.bestRepeats,
      bestErrors: value.bestErrors,
    }]));
  } catch {
    return {};
  }
}

function createAudio(reportError) {
  let context;
  let output;
  let pendingResume;
  const voices = new Set();

  function resume() {
    if (pendingResume) return pendingResume;
    try {
      if (!context) {
        context = new globalThis.AudioContext();
        output = context.createDynamicsCompressor();
        output.connect(context.destination);
      }
      if (context.state === 'running') {
        reportError(null);
        return Promise.resolve(true);
      }
      pendingResume = context.resume().then(() => {
        reportError(null);
        return true;
      }, () => {
        reportError(AUDIO_ERROR);
        return false;
      }).finally(() => { pendingResume = null; });
      return pendingResume;
    } catch {
      reportError(AUDIO_ERROR);
      return Promise.resolve(false);
    }
  }

  function voice(frequency, volume, start, duration, kind) {
    const envelope = context.createGain();
    envelope.connect(output);
    const click = kind === 'click';
    const attack = click ? 0.002 : 0.008;
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(volume, start + attack);
    envelope.gain.setTargetAtTime(click ? 0 : volume * 0.1, start + attack, click ? 0.016 : 0.48);

    const oscillator = context.createOscillator();
    oscillator.type = click ? 'sine' : 'triangle';
    oscillator.frequency.value = frequency;
    oscillator.connect(envelope);
    const entry = {
      kind,
      release(at = context.currentTime) {
        if (!voices.has(entry)) return;
        envelope.gain.cancelScheduledValues(at);
        envelope.gain.setTargetAtTime(0, at, 0.026);
        oscillator.stop(at + 0.13);
      },
      stop() {
        if (!voices.delete(entry)) return;
        oscillator.stop(context.currentTime);
        envelope.disconnect();
      },
    };
    voices.add(entry);
    oscillator.onended = () => {
      if (voices.delete(entry)) envelope.disconnect();
      oscillator.disconnect();
    };
    oscillator.start(start);
    if (duration !== null) entry.release(start + duration);
    return entry;
  }

  return {
    resume,
    get running() { return context?.state === 'running'; },
    get time() { return context.currentTime; },
    note(note, velocity, kind = 'input', start = context.currentTime, duration = null) {
      const frequency = 440 * 2 ** ((note - 69) / 12);
      return voice(frequency, velocity / 127 * 0.21, start, duration, kind);
    },
    click(accent) {
      if (context?.state === 'running') {
        voice(accent ? 1330 : 880, accent ? 0.19 : 0.13, context.currentTime, 0.038, 'click');
      }
    },
    silence(kind) {
      for (const entry of voices) {
        if (!kind || entry.kind === kind) entry.stop();
      }
    },
    close() {
      if (context && context.state !== 'closed') void context.close().catch(() => {});
    },
  };
}

function rhythmTimeline(activity, beatLength, origin) {
  const events = [];
  let time = origin;
  for (let repeat = 0; repeat < activity.repetitions; repeat += 1) {
    for (const event of activity.events) {
      const end = time + event.beats * beatLength;
      events.push({ event, target: time, end, window: 0 });
      time = end;
    }
  }

  const tolerance = Math.min(150, beatLength * 0.23);
  events.forEach((item, index) => {
    if (!item.event.notes.length) return;
    const previous = events[index - 1];
    const before = previous ? previous.end - previous.target : Infinity;
    item.window = Math.min(tolerance, before * 0.4, (item.end - item.target) * 0.4);
  });
  events.forEach((item, index) => {
    item.deadline = item.event.notes.length
      ? item.target + item.window
      : item.end - (events[index + 1]?.window ?? 0);
  });
  return { events, end: time };
}

export function createEngine() {
  const listeners = new Set();
  const timers = new Set();
  const held = new Map();
  const state = {
    activity: null,
    mode: 'free',
    bpm: 60,
    metronome: false,
    phase: 'idle',
    eventIndex: 0,
    repeatIndex: 0,
    countIn: null,
    beat: null,
    sampleNotes: [],
    feedback: null,
    stats: { ...EMPTY_STATS },
    progress: readProgress(),
    audioError: null,
    storageError: null,
    midi: {
      status: 'idle', inputs: [], selectedId: null, message: 'Подключите MIDI-клавиатуру и включите MIDI.',
    },
  };
  const audio = createAudio((error) => {
    if (state.audioError !== error) {
      state.audioError = error;
      emit();
    }
  });
  let destroyed = false;
  let transport = 0;
  let practice;
  let midiAccess;
  let midiPort;
  let pendingPort;
  let failedPort;

  function getState() {
    return {
      ...state,
      heldNotes: [...new Set([...held.values()].map(({ note }) => note))].sort((a, b) => a - b),
      sampleNotes: [...state.sampleNotes],
      feedback: state.feedback && { ...state.feedback },
      stats: { ...state.stats },
      progress: Object.fromEntries(Object.entries(state.progress).map(([id, value]) => [id, { ...value }])),
      midi: { ...state.midi, inputs: state.midi.inputs.map((input) => ({ ...input })) },
    };
  }

  function emit() {
    if (!listeners.size) return;
    const snapshot = getState();
    for (const listener of listeners) listener(snapshot);
  }

  function schedule(at, run) {
    const generation = transport;
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (generation === transport) run();
    }, Math.max(0, Math.ceil(at - performance.now())));
    timers.add(timer);
    return timer;
  }

  function cancelTimer(timer) {
    clearTimeout(timer);
    timers.delete(timer);
  }

  function clearTransport() {
    transport += 1;
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    practice = undefined;
    held.clear();
    audio.silence();
    state.phase = 'idle';
    state.eventIndex = 0;
    state.repeatIndex = 0;
    state.countIn = null;
    state.beat = null;
    state.sampleNotes = [];
    state.feedback = null;
  }

  function stop() {
    clearTransport();
    emit();
  }

  function setActivity(activity) {
    clearTransport();
    state.activity = activity;
    state.bpm = activity?.bpm ?? 60;
    state.stats = { ...EMPTY_STATS };
    emit();
  }

  function setMode(mode) {
    if ((mode !== 'free' && mode !== 'rhythm') || state.mode === mode) return;
    clearTransport();
    state.mode = mode;
    state.stats = { ...EMPTY_STATS };
    emit();
  }

  function setTempo(bpm) {
    if (!Number.isFinite(bpm)) return;
    const tempo = Math.min(240, Math.max(20, Math.round(bpm)));
    if (state.bpm === tempo) return;
    clearTransport();
    state.bpm = tempo;
    state.stats = { ...EMPTY_STATS };
    emit();
  }

  function setMetronome(enabled) {
    state.metronome = Boolean(enabled);
    if (!state.metronome) audio.silence('click');
    emit();
  }

  function startBeatClock(origin, beatLength, end = Infinity, countdown = 0) {
    const meter = state.activity.beatsPerBar;
    function tick(index) {
      const now = performance.now();
      if (now >= end) return;
      const current = Math.max(index, Math.floor((now - origin) / beatLength));
      state.beat = current % meter;
      if (current < countdown) {
        state.countIn = countdown - current;
      } else if (state.phase === 'count-in') {
        state.phase = 'practice';
        state.countIn = null;
        if (state.feedback?.kind === 'info') {
          state.feedback = { kind: 'info', message: 'Сыграйте ноты в указанные доли.' };
        }
      }
      if (state.metronome) audio.click(state.beat === 0);
      const next = origin + (current + 1) * beatLength;
      if (next < end) schedule(next, () => tick(current + 1));
      emit();
    }
    if (origin <= performance.now()) tick(0);
    else schedule(origin, () => tick(0));
  }

  async function playSample() {
    if (!state.activity || destroyed) return;
    clearTransport();
    const generation = transport;
    emit();
    const ready = await audio.resume();
    if (!ready || generation !== transport) return;

    const lead = 0.045;
    const origin = performance.now() + lead * 1000;
    const audioOrigin = audio.time + lead;
    const beatLength = 60000 / state.bpm;
    let elapsed = 0;
    state.phase = 'sample';
    state.feedback = { kind: 'info', message: 'Звучит образец.' };
    state.activity.events.forEach((event, index) => {
      const at = elapsed;
      const duration = event.beats * beatLength;
      for (const note of event.notes) {
        audio.note(note, 78, 'sample', audioOrigin + at / 1000, duration * 0.85 / 1000);
      }
      schedule(origin + at, () => {
        state.eventIndex = index;
        state.sampleNotes = event.notes;
        emit();
      });
      elapsed += duration;
    });
    startBeatClock(origin, beatLength, origin + elapsed);
    schedule(origin + elapsed, () => {
      state.phase = 'idle';
      state.eventIndex = 0;
      state.sampleNotes = [];
      state.beat = null;
      state.feedback = null;
      emit();
    });
    emit();
  }

  function currentEvent() {
    return state.activity.events[state.eventIndex];
  }

  function saveResult() {
    const { id, repetitions } = state.activity;
    const previous = Object.hasOwn(state.progress, id) ? state.progress[id] : undefined;
    const { errors, repeats } = state.stats;
    const entry = {
      completed: Boolean(previous?.completed) || repeats >= repetitions,
      attempts: Math.min(Number.MAX_SAFE_INTEGER, (previous?.attempts ?? 0) + 1),
      bestRepeats: Math.max(previous?.bestRepeats ?? 0, repeats),
      bestErrors: Math.min(previous?.bestErrors ?? errors, errors),
    };
    state.progress = { ...state.progress, [id]: entry };
    try {
      globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress));
      state.storageError = null;
    } catch {
      state.storageError = 'Не удалось сохранить прогресс в браузере.';
    }
  }

  function finishPractice() {
    transport += 1;
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    practice = undefined;
    audio.silence('click');
    state.phase = 'complete';
    state.beat = null;
    state.countIn = null;
    state.feedback = state.stats.errors
      ? { kind: 'info', message: 'Тренировка завершена. Можно повторить упражнение.' }
      : { kind: 'success', message: 'Тренировка выполнена без ошибок.' };
    saveResult();
  }

  function advance() {
    practice.attacks.clear();
    const lastEvent = state.eventIndex === state.activity.events.length - 1;
    if (lastEvent) {
      if (practice.cleanRepeat) state.stats.repeats += 1;
      practice.cleanRepeat = true;
      if (state.repeatIndex === state.activity.repetitions - 1) {
        practice.finished = true;
        if (state.mode === 'free') finishPractice();
        return;
      }
      state.repeatIndex += 1;
      state.eventIndex = 0;
    } else {
      state.eventIndex += 1;
    }
    practice.index += 1;
  }

  function mistake(message) {
    practice.cleanRepeat = false;
    state.stats.errors += 1;
    state.feedback = { kind: 'error', message };
  }

  function freeRest() {
    if (!practice || currentEvent().notes.length) return;
    state.feedback = { kind: 'info', message: 'Пауза. Дождитесь следующей ноты.' };
    schedule(performance.now() + currentEvent().beats * 60000 / state.bpm, () => {
      advance();
      if (practice) {
        state.feedback = { kind: 'info', message: 'Сыграйте следующую ноту.' };
        freeRest();
      }
      emit();
    });
  }

  function expireRhythm(time) {
    while (!practice.finished && practice.timeline.events[practice.index].deadline <= time) {
      const { event } = practice.timeline.events[practice.index];
      if (event.notes.length) {
        mistake(event.notes.length > 1 ? 'Аккорд пропущен.' : 'Нота пропущена.');
      }
      advance();
    }
  }

  function scheduleRhythmDeadline() {
    cancelTimer(practice.deadlineTimer);
    if (practice.finished) return;
    const deadline = practice.timeline.events[practice.index].deadline;
    practice.deadlineTimer = schedule(deadline, () => {
      expireRhythm(performance.now());
      scheduleRhythmDeadline();
      emit();
    });
  }

  async function startPractice() {
    if (!state.activity || destroyed) return;
    clearTransport();
    state.stats = { ...EMPTY_STATS };
    const generation = transport;
    const beatLength = 60000 / state.bpm;
    const audioReady = audio.resume();
    const attempt = { attacks: new Set(), cleanRepeat: true, index: 0, finished: false };
    if (state.mode === 'rhythm') {
      const countdown = state.activity.beatsPerBar;
      state.phase = 'count-in';
      state.countIn = countdown;
      state.feedback = { kind: 'info', message: 'Отсчёт. Приготовьтесь.' };
      emit();
      await audioReady;
      if (generation !== transport) return;
      const origin = performance.now();
      practice = attempt;
      practice.timeline = rhythmTimeline(state.activity, beatLength, origin + countdown * beatLength);
      scheduleRhythmDeadline();
      schedule(practice.timeline.end, () => {
        expireRhythm(Infinity);
        finishPractice();
        emit();
      });
      startBeatClock(origin, beatLength, practice.timeline.end, countdown);
    } else {
      practice = attempt;
      state.phase = 'practice';
      state.feedback = { kind: 'info', message: 'Сыграйте ноты по порядку.' };
      freeRest();
      emit();
      await audioReady;
      if (generation === transport) startBeatClock(performance.now(), beatLength);
    }
  }

  function grade(key, note, time) {
    if (!practice || practice.finished) return;
    if (state.mode === 'rhythm') {
      expireRhythm(time);
      if (practice.finished) return;
      const item = practice.timeline.events[practice.index];
      if (time < item.target - item.window) {
        if (state.phase !== 'count-in') mistake('Рано. Дождитесь нужной доли.');
        scheduleRhythmDeadline();
        return;
      }
    }

    const event = currentEvent();
    if (!event.notes.includes(note)) {
      mistake(event.notes.length ? 'Сыграна другая нота.' : 'На этой доле пауза.');
    } else {
      practice.attacks.add(key);
      const tones = new Set([...practice.attacks].map((attack) => held.get(attack).note));
      if (event.notes.every((pitch) => tones.has(pitch))) {
        state.stats.correct += 1;
        state.feedback = { kind: 'success', message: 'Верно.' };
        advance();
        if (state.mode === 'free') freeRest();
      }
    }

    if (state.mode === 'rhythm') scheduleRhythmDeadline();
  }

  function noteOn(note, velocity = 88, source = 'screen', time = performance.now()) {
    if (destroyed || !Number.isInteger(note) || note < 0 || note > 127 || !Number.isFinite(velocity)) return;
    if (velocity <= 0) {
      noteOff(note, source);
      return;
    }
    const key = `${source}:${note}`;
    if (held.has(key)) return;
    const press = { note, source };
    held.set(key, press);
    const play = () => { press.voice = audio.note(note, Math.min(127, velocity)); };
    if (audio.running) {
      play();
    } else {
      void audio.resume().then((ready) => {
        if (ready && held.get(key) === press) play();
      });
    }
    grade(key, note, time);
    emit();
  }

  function release(key, press) {
    held.delete(key);
    practice?.attacks.delete(key);
    press.voice?.release();
  }

  function noteOff(note, source = 'screen') {
    const key = `${source}:${note}`;
    const press = held.get(key);
    if (!press) return;
    release(key, press);
    emit();
  }

  function releaseInput(source) {
    for (const [key, press] of held) {
      if (press.source === source) release(key, press);
    }
    emit();
  }

  function onMidiMessage(event) {
    if (event.data.length < 3) return;
    const [status, note, velocity] = event.data;
    const command = status & 0xf0;
    const source = `midi:${status & 0x0f}`;
    if (command === 0x90 && velocity > 0) noteOn(note, velocity, source, event.timeStamp);
    if (command === 0x80 || command === 0x90 && velocity === 0) noteOff(note, source);
  }

  function midiStatus(status, message) {
    state.midi.status = status;
    state.midi.message = message;
    emit();
  }

  function detachMidiPort() {
    const old = midiPort ?? pendingPort?.port;
    midiPort = undefined;
    pendingPort = undefined;
    if (!old) return;
    old.removeEventListener('midimessage', onMidiMessage);
    void old.close().catch(() => {});
    for (const [key, press] of held) {
      if (press.source.startsWith('midi:')) release(key, press);
    }
  }

  async function syncMidi() {
    if (!midiAccess || destroyed) return;
    const inputs = [...midiAccess.inputs.values()].filter((input) => input.state === 'connected');
    state.midi.inputs = inputs.map(({ id, name, manufacturer }) => ({
      id, name: name || 'MIDI-вход', manufacturer: manufacturer || '',
    }));
    if (!state.midi.selectedId && inputs.length === 1) state.midi.selectedId = inputs[0].id;
    const input = inputs.find(({ id }) => id === state.midi.selectedId);
    if (!input) {
      detachMidiPort();
      failedPort = undefined;
      if (state.midi.selectedId) {
        midiStatus('disconnected', 'Выбранная клавиатура отключена.');
      } else if (inputs.length) {
        midiStatus('select-input', 'Выберите MIDI-вход.');
      } else {
        midiStatus('no-inputs', 'MIDI-клавиатура не найдена.');
      }
      return;
    }
    if (input === midiPort || input === pendingPort?.port || input === failedPort) {
      emit();
      return;
    }
    detachMidiPort();
    const request = { port: input };
    pendingPort = request;
    midiStatus('requesting', 'Открываем MIDI-вход…');
    try {
      await input.open();
    } catch {
      if (pendingPort === request) {
        pendingPort = undefined;
        failedPort = input;
        midiStatus('error', 'Не удалось открыть MIDI-вход.');
      }
      return;
    }
    if (pendingPort !== request) return;
    pendingPort = undefined;
    midiPort = input;
    input.addEventListener('midimessage', onMidiMessage);
    midiStatus('connected', `Подключено: ${input.name || 'MIDI-вход'}.`);
  }

  async function enableMidi() {
    if (destroyed || state.midi.status === 'requesting') return;
    void audio.resume();
    if (midiAccess) {
      failedPort = undefined;
      await syncMidi();
      return;
    }
    if (typeof globalThis.navigator?.requestMIDIAccess !== 'function') {
      midiStatus('unsupported', 'Web MIDI недоступен. Откройте страницу в поддерживаемом браузере по HTTPS или на localhost.');
      return;
    }
    midiStatus('requesting', 'Запрашиваем доступ к MIDI…');
    try {
      const access = await globalThis.navigator.requestMIDIAccess({ sysex: false });
      if (destroyed) return;
      midiAccess = access;
      midiAccess.addEventListener('statechange', syncMidi);
    } catch (error) {
      if (destroyed) return;
      if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') {
        midiStatus('denied', 'Браузер запретил доступ к MIDI. Проверьте разрешения сайта.');
      } else {
        midiStatus('error', 'Не удалось получить доступ к MIDI.');
      }
      return;
    }
    await syncMidi();
  }

  async function selectMidiInput(id) {
    if (!midiAccess || !state.midi.inputs.some((input) => input.id === id)) return;
    state.midi.selectedId = id;
    failedPort = undefined;
    await syncMidi();
  }

  return {
    getState,
    subscribe(listener) {
      listeners.add(listener);
      listener(getState());
      return () => listeners.delete(listener);
    },
    setActivity,
    setMode,
    setTempo,
    setMetronome,
    startPractice,
    stop,
    playSample,
    enableMidi,
    selectMidiInput,
    noteOn,
    noteOff,
    releaseInput,
    destroy() {
      destroyed = true;
      listeners.clear();
      midiAccess?.removeEventListener('statechange', syncMidi);
      detachMidiPort();
      clearTransport();
      audio.close();
    },
  };
}
