import assert from 'node:assert/strict';
import test from 'node:test';
import { drills, lessons, pieces, sections } from '../src/course.js';
import { createEngine } from '../src/engine.js';
import { eventNoteLabel, makeScore, noteInfo, noteLabel } from '../src/notation.js';

const STORAGE_KEY = 'piano-learn.progress.v1';

function activity(events, settings = {}) {
  return {
    id: 'check',
    bpm: 120,
    beatsPerBar: 3,
    repetitions: 1,
    events: events.map(([notes, beats]) => ({ notes, beats })),
    ...settings,
  };
}

function environment(t) {
  const timers = new Map();
  const data = new Map();
  const oscillators = [];
  let time = 0;
  let nextTimer = 0;

  function install(name, value) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else delete globalThis[name];
    });
  }

  class TestAudioContext {
    state = 'running';
    destination = {};
    get currentTime() { return time / 1000; }
    createDynamicsCompressor() { return { connect() {} }; }
    createGain() {
      const gain = { setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} };
      return { gain, connect() {}, disconnect() {} };
    }
    createOscillator() {
      const oscillator = {
        frequency: {}, connect() {}, disconnect() {},
        start(at) { this.startedAt = at; },
        stop(at) { this.stoppedAt = at; },
      };
      oscillators.push(oscillator);
      return oscillator;
    }
    async close() { this.state = 'closed'; }
  }

  install('performance', { now: () => time });
  install('setTimeout', (callback, delay) => {
    const id = nextTimer++;
    timers.set(id, { at: time + delay, callback });
    return id;
  });
  install('clearTimeout', (id) => timers.delete(id));
  install('localStorage', {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  });
  install('AudioContext', TestAudioContext);
  install('navigator', {});

  function advance(to) {
    assert.ok(to >= time);
    while (true) {
      const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > to) break;
      const [id, timer] = next;
      time = timer.at;
      timers.delete(id);
      timer.callback();
    }
    time = to;
  }

  return { advance, data, oscillators, timers };
}

function tap(engine, note, source = 'screen') {
  engine.noteOn(note, 88, source);
  engine.noteOff(note, source);
}

test('свободная практика проверяет повторную атаку, одновременность и паузу', async (t) => {
  const { advance } = environment(t);
  const engine = createEngine();
  t.after(() => engine.destroy());
  engine.setActivity(activity([[[60], 1], [[60], 1], [[64, 67], 1], [[], 0.5], [[65], 1]]));
  await engine.startPractice();
  tap(engine, 61);
  engine.noteOn(60);
  engine.noteOn(60);
  assert.equal(engine.getState().eventIndex, 1);
  engine.noteOff(60);
  tap(engine, 60, 'computer');

  tap(engine, 64);
  engine.noteOn(67);
  assert.equal(engine.getState().eventIndex, 2);
  engine.noteOn(64, 80, 'computer');
  assert.equal(engine.getState().eventIndex, 3);
  engine.releaseInput('computer');
  engine.noteOff(67);
  advance(249);
  assert.equal(engine.getState().eventIndex, 3);
  advance(250);
  assert.equal(engine.getState().eventIndex, 4);
  tap(engine, 65);
  assert.deepEqual(engine.getState().stats, { correct: 4, errors: 1, repeats: 0 });
  assert.equal(engine.getState().phase, 'complete');
  assert.deepEqual(engine.getState().progress.check, { completed: false, attempts: 1, bestRepeats: 0, bestErrors: 1 });
});

test('ритм проверяет окно доли, пропуск, размер такта, повтор и отмену', async (t) => {
  const { advance, oscillators, timers } = environment(t);
  const engine = createEngine();
  t.after(() => engine.destroy());
  engine.setActivity(activity([[[60], 1], [[64, 67], 0.5], [[], 0.5], [[65], 1]]));
  engine.setMode('rhythm');
  engine.setMetronome(true);
  await engine.startPractice();
  assert.equal(engine.getState().countIn, 3);
  advance(500);
  assert.equal(engine.getState().countIn, 2);
  advance(1000);
  assert.equal(engine.getState().countIn, 1);
  advance(1490);
  tap(engine, 60);
  advance(1500);
  assert.equal(engine.getState().phase, 'practice');
  assert.equal(engine.getState().beat, 0);
  assert.deepEqual(oscillators.filter(({ type }) => type === 'sine').map(({ frequency }) => frequency.value), [1330, 880, 880, 1330]);

  advance(1800);
  tap(engine, 64);
  assert.equal(engine.getState().feedback.message, 'Рано. Дождитесь нужной доли.');
  advance(2050);
  tap(engine, 64);
  advance(2110);
  assert.equal(engine.getState().feedback.message, 'Аккорд пропущен.');
  advance(2300);
  tap(engine, 65);
  assert.equal(engine.getState().feedback.message, 'На этой доле пауза.');
  advance(2500);
  tap(engine, 65);
  advance(3000);
  assert.equal(engine.getState().phase, 'complete');
  assert.deepEqual(engine.getState().stats, { correct: 2, errors: 3, repeats: 0 });

  await engine.startPractice();
  advance(4500);
  tap(engine, 60);
  advance(4960);
  engine.noteOn(64);
  advance(5020);
  engine.noteOn(67);
  engine.noteOff(64);
  engine.noteOff(67);
  advance(5500);
  tap(engine, 65);
  advance(6000);
  assert.deepEqual(engine.getState().stats, { correct: 3, errors: 0, repeats: 1 });
  assert.deepEqual(engine.getState().progress.check, { completed: true, attempts: 2, bestRepeats: 1, bestErrors: 0 });

  await engine.startPractice();
  engine.setTempo(90);
  advance(10000);
  assert.equal(engine.getState().phase, 'idle');
  assert.equal(engine.getState().progress.check.attempts, 2);
  assert.equal(timers.size, 0);
});

test('образец планирует аккорд и паузу по AudioContext, отдельно от практики', async (t) => {
  const { advance, oscillators, timers } = environment(t);
  const engine = createEngine();
  t.after(() => engine.destroy());
  const score = activity([[[60, 67], 1], [[], 1], [[64], 2]], { bpm: 240 });
  engine.setActivity(score);
  await engine.startPractice();
  await engine.playSample();
  assert.equal(engine.getState().phase, 'sample');
  assert.deepEqual(oscillators.map(({ startedAt }) => startedAt), [0.045, 0.045, 0.545]);
  advance(45);
  assert.deepEqual(engine.getState().sampleNotes, [60, 67]);
  advance(295);
  assert.deepEqual(engine.getState().sampleNotes, []);
  advance(545);
  assert.deepEqual(engine.getState().sampleNotes, [64]);
  advance(1044);
  assert.equal(engine.getState().phase, 'sample');
  advance(1045);
  assert.equal(engine.getState().phase, 'idle');
  assert.deepEqual(engine.getState().stats, { correct: 0, errors: 0, repeats: 0 });
  assert.deepEqual(engine.getState().progress, {});

  await engine.playSample();
  const pendingVoices = oscillators.slice(-3);
  engine.setActivity({ ...score, id: 'next' });
  assert.ok(pendingVoices.every(({ stoppedAt }) => stoppedAt === 1.045));
  assert.equal(timers.size, 0);
  assert.deepEqual(engine.getState().sampleNotes, []);
});

class TestInput extends EventTarget {
  constructor(id) {
    super();
    this.id = id;
    this.name = `Клавиатура ${id}`;
    this.state = 'connected';
  }
  async open() { this.isOpen = true; }
  async close() { this.isOpen = false; }
  send(...bytes) {
    const event = new Event('midimessage');
    Object.defineProperties(event, {
      data: { value: Uint8Array.from(bytes) },
      timeStamp: { value: performance.now() },
    });
    this.dispatchEvent(event);
  }
}

test('Web MIDI запрашивается явно, переключает входы и освобождает ноты', async (t) => {
  environment(t);
  const access = new EventTarget();
  access.inputs = new Map();
  let requests = 0;
  navigator.requestMIDIAccess = async (options) => {
    assert.deepEqual(options, { sysex: false });
    requests += 1;
    if (requests === 1) throw new DOMException('Denied', 'NotAllowedError');
    return access;
  };
  const engine = createEngine();
  t.after(() => engine.destroy());
  assert.equal(requests, 0);
  assert.equal(engine.getState().midi.status, 'idle');
  await engine.enableMidi();
  assert.equal(engine.getState().midi.status, 'denied');
  await engine.enableMidi();
  assert.equal(engine.getState().midi.status, 'no-inputs');

  const first = new TestInput('a');
  access.inputs.set(first.id, first);
  access.dispatchEvent(new Event('statechange'));
  await Promise.resolve();
  assert.equal(engine.getState().midi.status, 'connected');
  assert.equal(engine.getState().midi.selectedId, 'a');
  first.send(0x99, 60, 88);
  first.send(0x90, 60, 75);
  assert.deepEqual(engine.getState().heldNotes, [60]);
  first.send(0x99, 60, 0);
  assert.deepEqual(engine.getState().heldNotes, [60]);
  first.send(0x80, 60, 24);
  assert.deepEqual(engine.getState().heldNotes, []);
  first.send(0x93, 62, 88);
  first.send(0x83, 62, 24);
  assert.deepEqual(engine.getState().heldNotes, []);

  const second = new TestInput('b');
  access.inputs.set(second.id, second);
  access.dispatchEvent(new Event('statechange'));
  first.send(0x93, 63, 88);
  await engine.selectMidiInput(second.id);
  assert.equal(first.isOpen, false);
  assert.equal(second.isOpen, true);
  first.send(0x93, 66, 88);
  assert.deepEqual(engine.getState().heldNotes, []);
  engine.noteOn(68);
  second.send(0x9f, 64, 88);
  assert.deepEqual(engine.getState().heldNotes, [64, 68]);
  second.state = 'disconnected';
  access.dispatchEvent(new Event('statechange'));
  assert.equal(engine.getState().midi.status, 'disconnected');
  assert.equal(engine.getState().midi.selectedId, 'b');
  assert.deepEqual(engine.getState().heldNotes, [68]);

  second.state = 'connected';
  access.dispatchEvent(new Event('statechange'));
  await Promise.resolve();
  assert.equal(engine.getState().midi.status, 'connected');
  second.send(0x9f, 65, 88);
  assert.deepEqual(engine.getState().heldNotes, [65, 68]);
});

test('localStorage восстанавливает валидные записи и переживает запрет доступа', async (t) => {
  const { data } = environment(t);
  data.set(STORAGE_KEY, '{broken');
  const engine = createEngine();
  t.after(() => engine.destroy());
  assert.deepEqual(engine.getState().progress, {});
  engine.setActivity(activity([[[60], 1]], { repetitions: 2 }));
  await engine.startPractice();
  tap(engine, 60);
  assert.equal(engine.getState().repeatIndex, 1);
  tap(engine, 60);
  assert.deepEqual(engine.getState().progress.check, { completed: true, attempts: 1, bestRepeats: 2, bestErrors: 0 });

  const saved = JSON.parse(data.get(STORAGE_KEY));
  data.set(STORAGE_KEY, JSON.stringify({ ...saved, broken: { attempts: -5 } }));
  const resumed = createEngine();
  t.after(() => resumed.destroy());
  assert.deepEqual(resumed.getState().progress, saved);

  localStorage.getItem = localStorage.setItem = () => { throw new DOMException('Denied', 'SecurityError'); };
  const denied = createEngine();
  t.after(() => denied.destroy());
  denied.setActivity(activity([[[62], 1]]));
  await denied.startPractice();
  tap(denied, 62);
  assert.equal(denied.getState().phase, 'complete');
  assert.equal(denied.getState().progress.check.completed, true);
  assert.ok(denied.getState().storageError);
});

function notationFixture(notes, settings = {}) {
  return {
    beatsPerBar: 4,
    hand: 'right',
    clef: 'treble',
    events: notes.map((entry) => {
      const [midi, letter, hand] = typeof entry === 'number' ? [entry] : entry;
      return { notes: [midi], fingers: [2], spellings: [letter ?? null], hands: [hand], beats: 1 };
    }),
    ...settings,
  };
}

function renderedEvents(markup) {
  return [...markup.matchAll(/data-score-event="\d+">([\s\S]*?)<\/g>/g)].map(([, event]) => event);
}

function printedAccidentals(event) {
  return [...event.matchAll(/class="staff-symbol staff-accidental"[^>]*>([♯♭♮])<\/text>/g)].map(([, symbol]) => symbol).join('');
}

test('знаки действуют на нужную ступень и октаву до тактовой черты', () => {
  const score = notationFixture([61, 61, 73, 60, 60, 61, 61, 60]);
  const events = renderedEvents(makeScore(score, 680).markup);
  assert.deepEqual(events.map(printedAccidentals), ['♯', '', '♯', '♮', '', '♯', '', '♮']);
  assert.equal(eventNoteLabel(score, score.events[3], 0, true), 'C♮4');
  assert.equal(eventNoteLabel(score, score.events[4], 0, true), 'C4');
});

test('энгармонические написания занимают разные позиции при одинаковом MIDI', () => {
  const score = notationFixture([[70, 'B'], [70, 'A'], 71, 69]);
  const events = renderedEvents(makeScore(score, 500).markup);
  assert.deepEqual(events.map(printedAccidentals), ['♭', '♯', '♮', '♮']);
  assert.equal(eventNoteLabel(score, score.events[0], 0, true), 'B♭4');
  assert.equal(eventNoteLabel(score, score.events[1], 0, true), 'A♯4');
  assert.equal(noteLabel(60, true), 'C4');
  assert.equal(noteLabel(66, true), 'F♯4');
  assert.equal(noteInfo(63, 'E').name, 'E♭');
  const pitchY = (event) => Number(event.match(/<ellipse [^>]+ cy="(\d+)"/)[1]);
  assert.equal(pitchY(events[1]) - pitchY(events[0]), 5);
  assert.equal(noteInfo(60, 'B').octave, 3);
  assert.equal(noteInfo(59, 'C').octave, 4);
});

test('ключевые знаки действуют на обоих станах, локальные остаются на своём', () => {
  const score = notationFixture([
    [65, 'F', 'right'], [66, 'F', 'left'],
    [66, 'F', 'right'], [53, 'F', 'left'],
  ], { clef: 'grand', hand: 'both', beatsPerBar: 2, keySignature: 1 });
  const { markup } = makeScore(score, 500);
  assert.equal((markup.match(/staff-key-sign/g) ?? []).length, 2);
  assert.deepEqual(renderedEvents(markup).map(printedAccidentals), ['♮', '', '', '♮']);
  assert.match(markup, /font-family="sans-serif"/);
  assert.match(markup, /размер 2\/4/);
});

test('первый урок связывает шаги и международные подписи с клавиатурой', () => {
  const first = lessons[0];
  assert.deepEqual(first.noteNames.map(({ letter }) => letter), ['C', 'D', 'E', 'F', 'G', 'A', 'B']);
  assert.equal(first.steps.length, 7);
  assert.deepEqual(first.stepLinks, { 1: 'piano', 2: 'midi', 4: 'score', 5: 'sample', 7: 'practice' });
  const labels = [...makeScore(first, 340).markup.matchAll(/class="score-notename"[^>]*>([^<]+)<\/text>/g)].map(([, label]) => label);
  assert.deepEqual(labels, ['C4', 'D4', 'E4']);
  for (const activity of [...lessons.slice(1), ...drills, ...pieces]) {
    assert.equal(activity.noteNames, undefined, activity.id);
    assert.ok(activity.theory.length && activity.steps.length && activity.tip.trim(), activity.id);
  }
});

async function connectedMidiEngine(t) {
  const { advance } = environment(t);
  const input = new TestInput('course');
  const access = new EventTarget();
  access.inputs = new Map([[input.id, input]]);
  navigator.requestMIDIAccess = async () => access;

  const engine = createEngine();
  t.after(() => engine.destroy());
  await engine.enableMidi();
  assert.equal(engine.getState().midi.status, 'connected');
  return { advance, engine, input };
}

test('знаки «К Элизе» соответствуют ожидаемым клавишам MIDI', async (t) => {
  const { advance, engine, input } = await connectedMidiEngine(t);
  const score = pieces.at(-1);
  assert.equal(score.id, 'fur-elise');
  assert.equal(lessons.at(-1).nextActivityId, score.id);
  assert.equal(score.keySignature, -3);
  const { markup } = makeScore(score, 340);
  const printed = renderedEvents(markup);
  assert.equal((markup.match(/staff-key-sign/g) ?? []).length, 6);
  const firstSharp = score.events.findIndex((event) => event.notes.includes(66));
  const firstFlat = score.events.findIndex((event) => event.notes.includes(63));
  assert.match(printedAccidentals(printed[firstSharp]), /♯/);
  assert.doesNotMatch(printedAccidentals(printed[firstFlat]), /♭/);
  assert.equal(eventNoteLabel(score, score.events[firstSharp], score.events[firstSharp].notes.indexOf(66)), 'F♯');
  assert.equal(eventNoteLabel(score, score.events[firstFlat], score.events[firstFlat].notes.indexOf(63)), 'E♭');

  engine.setActivity(score);
  await engine.startPractice();
  const play = (notes) => {
    notes.forEach((note) => input.send(0x95, note, 80));
    notes.forEach((note) => input.send(0x85, note, 64));
  };
  for (const event of score.events.slice(0, firstSharp)) {
    if (event.notes.length) play(event.notes);
    else advance(Math.ceil(performance.now() + event.beats * 60000 / score.bpm));
  }
  play([65]);
  assert.equal(engine.getState().eventIndex, firstSharp);
  assert.equal(engine.getState().stats.errors, 1);
  play(score.events[firstSharp].notes);
  assert.equal(engine.getState().eventIndex, firstSharp + 1);
});

test('все уроки, упражнения и пьесы записываются и проходят по MIDI в обоих режимах', async (t) => {
  const { advance, engine, input } = await connectedMidiEngine(t);

  const coursework = [...lessons, ...drills, ...pieces];
  const sectionOrder = sections.map(({ id }) => id);
  assert.ok(sections.length >= 9 && lessons.length >= 22 && drills.length >= 12 && pieces.length >= 5);
  const firstBlackKeyLesson = lessons.find(({ events }) => events.some(({ notes }) => notes.some((midi) => noteInfo(midi).accidental)));
  assert.equal(firstBlackKeyLesson?.sectionId, 'chromatic');
  assert.equal(new Set(coursework.map(({ id }) => id)).size, coursework.length);
  assert.ok(lessons.every((lesson, index) => !index || sectionOrder.indexOf(lesson.sectionId) >= sectionOrder.indexOf(lessons[index - 1].sectionId)));
  for (const score of coursework) {
    assert.ok(sectionOrder.includes(score.sectionId), score.id);
    const meter = score.beatsPerBar;
    assert.ok([2, 3, 4].includes(meter), score.id);
    if (score.keySignature !== undefined) assert.ok(Number.isInteger(score.keySignature) && Math.abs(score.keySignature) <= 7, score.id);
    let beat = 0;
    for (const event of score.events) {
      assert.ok([0.5, 1, 1.5, 2, 3, 4].includes(event.beats), score.id);
      beat += event.beats;
      assert.ok(beat <= meter, score.id);
      if (beat === meter) beat = 0;
      assert.equal(new Set(event.notes).size, event.notes.length, score.id);
      assert.ok(event.notes.every((midi) => Number.isInteger(midi) && midi >= 48 && midi <= 72), score.id);
      assert.equal(event.fingers.length, event.notes.length, score.id);
      assert.ok(event.fingers.every((finger) => Number.isInteger(finger) && finger >= 1 && finger <= 5), score.id);
      if (score.hand === 'both' && event.notes.length) {
        assert.equal(event.hands.length, event.notes.length, score.id);
        assert.ok(event.hands.every((hand) => hand === 'left' || hand === 'right'), score.id);
      }
      assert.equal(new Set(event.fingers.map((finger, index) => `${event.hands?.[index] ?? score.hand}:${finger}`)).size, event.notes.length, score.id);
      if (event.spellings) {
        assert.equal(event.spellings.length, event.notes.length, score.id);
        event.spellings.forEach((letter, index) => {
          if (letter) assert.doesNotThrow(() => noteInfo(event.notes[index], letter), score.id);
        });
      }
    }
    assert.equal(beat, 0, score.id);
    assert.equal(renderedEvents(makeScore(score, 680).markup).length, score.events.length, score.id);

    const correct = score.events.filter(({ notes }) => notes.length).length * score.repetitions;
    const beatLength = 60000 / score.bpm;
    engine.setActivity(score);
    for (const mode of ['free', 'rhythm']) {
      engine.setMode(mode);
      await engine.startPractice();
      let nextBeat = performance.now() + (mode === 'rhythm' ? meter * beatLength : 0);
      for (let repeat = 0; repeat < score.repetitions; repeat += 1) {
        for (const event of score.events) {
          if (mode === 'rhythm') advance(nextBeat);
          event.notes.forEach((midi) => input.send(0x95, midi, 78));
          event.notes.forEach((midi) => input.send(0x95, midi, 0));
          nextBeat += event.beats * beatLength;
          if (mode === 'free' && !event.notes.length) advance(Math.ceil(performance.now() + event.beats * beatLength));
        }
      }
      if (mode === 'rhythm') advance(Math.ceil(nextBeat) + 1);
      assert.equal(engine.getState().phase, 'complete', `${score.id} (${mode})`);
      assert.deepEqual(engine.getState().stats, { correct, errors: 0, repeats: score.repetitions }, `${score.id} (${mode})`);
    }
    assert.equal(engine.getState().progress[score.id].attempts, 2, score.id);
    assert.equal(engine.getState().progress[score.id].completed, true, score.id);
  }
});
