import { sections, lessons, drills, pieces } from './course.js';
import { createEngine } from './engine.js';
import { eventNoteLabel, makeHandDiagram, makeScore, noteInfo, noteLabel } from './notation.js';

const $ = id => document.getElementById(id);
const inCourseOrder = items => sections.flatMap(section => items.filter(item => item.sectionId === section.id));
const activities = { lessons: inCourseOrder(lessons), drills: inCourseOrder(drills), pieces: inCourseOrder(pieces) };
const libraryNames = { lessons: 'Уроки', drills: 'Моторика', pieces: 'Пьесы' };
const activityNames = { lessons: 'Урок', drills: 'Упражнение', pieces: 'Пьеса' };
const theoryNames = { lessons: 'Разбор урока', drills: 'Как устроено упражнение', pieces: 'Разбор пьесы' };
const stepDestinations = {
  piano: { label: 'К клавиатуре', id: 'piano-title' },
  midi: { label: 'Подключить MIDI' },
  score: { label: 'К нотам', id: 'sheet-title' },
  sample: { label: 'К прослушиванию', id: 'sample-button' },
  practice: { label: 'К упражнению', id: 'practice-button' },
};
const activityById = new Map(Object.entries(activities).flatMap(([collection, list]) => list.map(activity => [activity.id, { activity, collection }])));
const engine = createEngine();
const pcKeys = [
  ['KeyZ', 48, 'Z'], ['KeyS', 49, 'S'], ['KeyX', 50, 'X'], ['KeyD', 51, 'D'], ['KeyC', 52, 'C'],
  ['KeyV', 53, 'V'], ['KeyG', 54, 'G'], ['KeyB', 55, 'B'], ['KeyH', 56, 'H'], ['KeyN', 57, 'N'], ['KeyJ', 58, 'J'], ['KeyM', 59, 'M'],
  ['KeyQ', 60, 'Q'], ['Digit2', 61, '2'], ['KeyW', 62, 'W'], ['Digit3', 63, '3'], ['KeyE', 64, 'E'],
  ['KeyR', 65, 'R'], ['Digit5', 66, '5'], ['KeyT', 67, 'T'], ['Digit6', 68, '6'], ['KeyY', 69, 'Y'], ['Digit7', 70, '7'], ['KeyU', 71, 'U'], ['KeyI', 72, 'I'],
];
const pcToNote = new Map(pcKeys.map(([code, note]) => [code, note]));
const noteToPc = new Map(pcKeys.map(([, note, label]) => [note, label]));
const flatSpellings = new Map([[1, 'D'], [3, 'E'], [6, 'G'], [8, 'A'], [10, 'B']]);
const keyboardButtons = new Map();
const computerHeld = new Map();
const pointerHeld = new Map();
const screenKeyHeld = new Map();
const midiButtonLabels = { connected: 'MIDI подключён', requesting: 'Подключение MIDI', disconnected: 'MIDI отключён', 'select-input': 'Выбрать MIDI' };
const score = $('score');
const scoreScroll = $('score-scroll');
const pianoScroll = $('piano-scroll');
const instruments = $('lesson-instruments');
const labelsToggle = $('labels-toggle');
const libraryDialog = $('library-dialog');
const midiDialog = $('midi-dialog');

const icons = {
  music: '<path d="M8.2 14.5V5.8l7-1.6v8.4M8.2 14.5a2.1 2.1 0 1 1-4.1 0 2.1 2.1 0 0 1 4.1 0-2 2 0 0 1 0 .1Zm7-2a2.1 2.1 0 1 1-4.1 0 2.1 2.1 0 0 1 4.1 0-2 2 0 0 1 0 .1Z"/>',
  piano: '<rect x="3" y="4.5" width="14" height="11" rx="2"/><path d="M7 5v10m6-10v10M5.5 5v4.5M11.5 5v4.5"/>',
  hand: '<path d="M6 17c0-3.1-3.4-5.3-3.4-7a1.2 1.2 0 0 1 2-.8l1.5 1.3V5.6a1.2 1.2 0 0 1 2.4 0v3.2-5a1.2 1.2 0 0 1 2.4 0V8 4.8a1.2 1.2 0 0 1 2.4 0v4.4-2a1.2 1.2 0 0 1 2.4 0v4.5c0 3-2.2 3.9-2.2 5.3Z"/>',
  play: '<path d="M7 4.5a.7.7 0 0 1 1.1-.6l7.4 5.5a.7.7 0 0 1 0 1.2l-7.4 5.5a.7.7 0 0 1-1.1-.6z" fill="currentColor" stroke="none"/>',
  stop: '<rect x="5.1" y="5.1" width="9.8" height="9.8" rx="1.3" fill="currentColor" stroke="none"/>',
  computer: '<rect x="2.5" y="5.5" width="15" height="9" rx="1.5"/><path d="M5.3 8.6h.4m2.8 0h.4m2.8 0h.4m2.8 0h.4m-9.9 3h.4m2.8 0h3.5m2.8 0h.4"/>',
  metronome: '<path d="M5 16h10a.8.8 0 0 0 .8-1L12.8 4h-5.6l-3 11a.8.8 0 0 0 .8 1Zm5-3 5.7-8M8 13h4"/>',
  book: '<path d="M10 15.6C8.6 14 6.5 13.6 3.1 14V5.2c3.4-.4 5.5 0 6.9 1.6m0 8.8c1.4-1.6 3.5-2 6.9-1.6V5.2c-3.4-.4-5.5 0-6.9 1.6m0 8.8V6.8"/>',
  close: '<path d="m5 5 10 10M15 5 5 15"/>',
  check: '<path d="m4.5 10.1 3.5 3.8 7.7-7.8"/>',
};

function icon(name, size = 17) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
}

for (const node of document.querySelectorAll('[data-icon]')) node.innerHTML = icon(node.dataset.icon);

let collection = 'lessons';
let libraryCollection = 'lessons';
let current;
let labels = true;
let scoreWidth;
let lastScoreEvent;
let lastTargetKey;
let lastProgress;
let lastMidi;
let routeFocus = false;
let readingReturn;

function setText(node, value) {
  if (node.textContent !== value) node.textContent = value;
}

function changeButton(button, symbol, label) {
  if (button.lastElementChild.textContent === label) return;
  button.firstElementChild.innerHTML = icon(symbol);
  button.lastElementChild.textContent = label;
}

function chevron() {
  const node = document.createElement('span');
  node.className = 'chevron';
  node.setAttribute('aria-hidden', 'true');
  return node;
}

function keyboardNoteName(note) {
  const spelling = flatSpellings.get(note % 12);
  if (!spelling) return noteLabel(note, true);
  const { letter, octave } = noteInfo(note, spelling);
  return `${noteLabel(note, true)} или ${letter}${octave}`;
}

function openActivity(activity, focus = true) {
  routeFocus = focus;
  const desired = `#${activity.id}`;
  if (location.hash === desired) {
    routeFocus = false;
    if (focus) $('lesson-title').focus();
    return;
  }
  location.hash = desired;
}

function neighbouringActivity(offset) {
  if (offset > 0 && current.nextActivityId) return activityById.get(current.nextActivityId)?.activity;
  const list = activities[collection];
  return list[list.indexOf(current) + offset];
}

function jumpToInstrument(id, origin) {
  readingReturn = origin;
  const destination = $(id);
  destination.focus({ preventScroll: true });
  destination.closest('.card').scrollIntoView({ block: 'start' });
}

function showMidiDialog() {
  releaseAllKeys();
  midiDialog.showModal();
}

function renderReading(activity) {
  setText($('theory-title'), theoryNames[collection]);
  $('theory-content').replaceChildren(...activity.theory.map(text => {
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    return paragraph;
  }));

  const noteNames = activity.noteNames ?? [];
  $('note-names').hidden = !noteNames.length;
  const letters = noteNames.map(({ letter }) => {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = letter;
    return cell;
  });
  const translations = noteNames.map(({ name }) => {
    const cell = document.createElement('td');
    cell.textContent = name;
    return cell;
  });
  $('note-name-letters').replaceChildren(...letters);
  $('note-name-translations').replaceChildren(...translations);

  $('practice-steps').replaceChildren(...activity.steps.map((step, index) => {
    const item = document.createElement('li');
    const text = document.createElement('p');
    text.textContent = step;
    item.append(text);
    const target = activity.stepLinks?.[index + 1];
    if (target) {
      const { id, label } = stepDestinations[target];
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'text-button step-link';
      button.textContent = label;
      if (target === 'midi') {
        button.setAttribute('aria-haspopup', 'dialog');
        button.addEventListener('click', showMidiDialog);
      } else {
        button.classList.add('mobile-jump');
        button.setAttribute('aria-controls', id);
        button.addEventListener('click', () => jumpToInstrument(id, button));
      }
      item.append(button);
    }
    return item;
  }));

  setText($('hand-title'), { right: 'Правая рука', left: 'Левая рука', both: 'Обе руки' }[activity.hand]);
  $('hand-diagram').innerHTML = makeHandDiagram(activity);
  setText($('practice-tip'), activity.tip);
  $('fragment-instructions').hidden = activity.events.reduce((sum, event) => sum + event.beats, 0) <= activity.beatsPerBar;

  const related = [...drills, ...pieces].filter(item => item.sectionId === activity.sectionId && item.id !== activity.id);
  $('related-activities').hidden = !related.length;
  $('related-list').replaceChildren(...related.map(item => {
    const row = document.createElement('li');
    const link = document.createElement('a');
    link.className = 'text-button';
    link.href = `#${item.id}`;
    link.textContent = item.title;
    link.addEventListener('click', event => {
      event.preventDefault();
      openActivity(item);
    });
    row.append(link);
    return row;
  }));
}

function selectRoute() {
  const entry = activityById.get(location.hash.slice(1));
  const { activity, collection: nextCollection } = entry ?? activityById.get(lessons[0].id);
  if (current === activity) return;
  const focus = routeFocus;
  routeFocus = false;
  current = activity;
  collection = nextCollection;
  readingReturn = $('steps-title');
  lastTargetKey = undefined;
  lastScoreEvent = undefined;
  lastProgress = undefined;
  labels = !activity.independent && !(collection === 'pieces' && activity.sectionId === 'transfer');
  labelsToggle.checked = labels;
  document.body.classList.toggle('hide-note-aids', !labels);
  const sectionName = sections.find(section => section.id === activity.sectionId).title;
  const position = activities[collection].indexOf(activity);
  $('breadcrumb-library').dataset.library = collection;
  setText($('breadcrumb-library'), libraryNames[collection]);
  setText($('breadcrumb-section'), sectionName);
  setText($('breadcrumb-activity'), `${activityNames[collection]} ${position + 1} из ${activities[collection].length}`);
  setText($('lesson-title'), activity.title);
  setText($('lesson-summary'), activity.summary);
  renderReading(activity);
  const scoreSource = $('score-source');
  scoreSource.hidden = !activity.source;
  if (activity.source) {
    $('score-source-link').href = activity.source.url;
    setText($('score-source-link'), activity.source.citation);
  }
  for (const navLink of document.querySelectorAll('.nav-link')) {
    if (navLink.dataset.library === collection) navLink.setAttribute('aria-current', 'page');
    else navLink.removeAttribute('aria-current');
  }
  const previous = neighbouringActivity(-1);
  const next = neighbouringActivity(1);
  $('prev-lesson').hidden = !previous;
  $('next-lesson').hidden = !next;
  if (previous) $('prev-lesson').replaceChildren(chevron(), document.createTextNode(previous.title));
  if (next) $('next-lesson').replaceChildren(document.createTextNode(next.title), chevron());
  $('tempo').value = activity.bpm;
  drawScore();
  scoreScroll.scrollLeft = 0;
  pianoScroll.scrollLeft = 0;
  refreshKeyboardGuidance();
  engine.setActivity(activity);
  if (focus) {
    window.scrollTo({ top: 0 });
    $('lesson-title').focus({ preventScroll: true });
  }
}

function drawScore() {
  if (!current) return;
  scoreWidth = scoreScroll.clientWidth;
  const model = makeScore(current, scoreWidth);
  score.style.setProperty('--score-min-width', `${model.width}px`);
  score.innerHTML = model.markup;
  lastScoreEvent = undefined;
  const state = engine.getState();
  if (state.activity === current) renderScore(state);
}

function fitInstrumentColumn() {
  instruments.classList.toggle('can-stick', instruments.offsetHeight + 28 <= window.innerHeight);
}

function renderScore(state) {
  const eventIndex = state.phase === 'complete' ? -1 : state.eventIndex;
  const key = `${state.phase}:${eventIndex}`;
  if (key === lastScoreEvent) return;
  lastScoreEvent = key;
  for (const event of score.querySelectorAll('[data-score-event]')) {
    const index = Number(event.dataset.scoreEvent);
    event.classList.toggle('is-current', index === eventIndex);
    event.classList.toggle('is-passed', index < eventIndex || state.phase === 'complete');
  }
  for (const halo of score.querySelectorAll('[data-score-halo]')) halo.classList.toggle('is-current', Number(halo.dataset.scoreHalo) === eventIndex);
  if (eventIndex < 0) return;
  const box = score.querySelector(`.score-event[data-score-event="${eventIndex}"]`).getBoundingClientRect();
  const viewport = scoreScroll.getBoundingClientRect();
  if (box.left < viewport.left + 12 || box.right > viewport.right - 12) {
    scoreScroll.scrollLeft += (box.left + box.right - viewport.left - viewport.right) / 2;
  }
}

function buildKeyboard() {
  const piano = $('piano');
  const white = [];
  const black = [];
  for (let note = 48; note <= 72; note += 1) {
    const pitch = noteInfo(note);
    const button = document.createElement('button');
    button.className = pitch.accidental ? 'key black' : 'key white';
    button.type = 'button';
    button.dataset.note = String(note);
    button.setAttribute('aria-label', `${keyboardNoteName(note)}, клавиша компьютера ${noteToPc.get(note)}`);
    const label = document.createElement('span');
    label.className = 'key-label';
    const hint = document.createElement('kbd');
    hint.className = 'pc-label';
    hint.textContent = noteToPc.get(note);
    button.append(hint);
    if (pitch.accidental) {
      const { letter: flatPitch } = noteInfo(note, flatSpellings.get(note % 12));
      for (const name of [pitch.letter, flatPitch]) {
        const spelling = document.createElement('span');
        spelling.textContent = `${name}${pitch.octave}`;
        label.append(spelling);
      }
      button.append(label);
      black.push({ button, slot: white.length });
    } else {
      label.textContent = `${pitch.letter}${pitch.octave}`;
      button.append(label);
      white.push(button);
    }
    keyboardButtons.set(note, button);
  }
  piano.style.setProperty('--white-count', white.length);
  for (const { button, slot } of black) button.style.setProperty('--key-pos', `${100 * slot / white.length}%`);
  piano.append(...keyboardButtons.values());
}

function refreshKeyboardGuidance() {
  const event = current.events.find(item => item.notes.length);
  const first = event.notes;
  const firstLabel = first.map((_, index) => eventNoteLabel(current, event, index, true)).join(' и ');
  const keyLabels = first.map(note => noteToPc.get(note)).join(' и ');
  setText($('piano-instructions'), labels
    ? `${first.length > 1 ? 'Начните с двух клавиш одновременно' : 'Первая клавиша'} — ${firstLabel}. На компьютере ${keyLabels}.`
    : 'Подсказки скрыты. Найдите первую ноту на нотном стане.');
}

function renderKeyboard(state) {
  const event = current.events[state.eventIndex];
  const target = labels && ['idle', 'practice', 'count-in'].includes(state.phase) ? event?.notes ?? [] : [];
  const active = new Set([...state.heldNotes, ...state.sampleNotes]);
  for (const [note, button] of keyboardButtons) {
    button.classList.toggle('is-target', target.includes(note));
    button.classList.toggle('is-active', active.has(note));
  }
  const targetKey = target.join(',');
  if (targetKey !== lastTargetKey) {
    lastTargetKey = targetKey;
    if (!target.length) return;
    const keys = target.map(note => keyboardButtons.get(note)?.getBoundingClientRect()).filter(Boolean);
    const viewport = pianoScroll.getBoundingClientRect();
    if (!keys.length) return;
    const left = Math.min(...keys.map(box => box.left));
    const right = Math.max(...keys.map(box => box.right));
    if (left < viewport.left || right > viewport.right) {
      pianoScroll.scrollLeft += (left + right - viewport.left - viewport.right) / 2;
    }
  }
}

function renderGuide(state) {
  const event = current.events[state.eventIndex];
  const targetText = state.phase === 'complete' ? 'Упражнение сыграно' :
    !labels ? state.phase === 'sample' ? 'Звучит пример' : 'Самостоятельная игра по нотам' :
    event?.notes.length ? `${event.notes.length > 1 ? 'Ноты вместе' : state.phase === 'idle' ? 'Первая нота' : 'На стане'} — ${event.notes.map((_, index) => eventNoteLabel(current, event, index, true)).join(' + ')}` :
    'Пауза';
  setText($('target-label'), targetText);
  const dots = $('target-dots');
  const marker = `${state.beat ?? 0}/${current.beatsPerBar}`;
  if (dots.dataset.marker === marker) return;
  dots.dataset.marker = marker;
  dots.replaceChildren(...Array.from({ length: current.beatsPerBar }, (_, index) => {
    const dot = document.createElement('span');
    dot.className = `target-dot${Math.floor(state.beat ?? 0) === index ? ' is-current' : ''}`;
    return dot;
  }));
}

function renderProgress(state) {
  const completed = lessons.filter(lesson => state.progress[lesson.id]?.completed).length;
  const progressKey = lessons.map(lesson => Number(Boolean(state.progress[lesson.id]?.completed))).join('');
  if (lastProgress !== progressKey) {
    lastProgress = progressKey;
    setText($('progress-count'), `${completed} / ${lessons.length}`);
    $('progress-count').parentElement.setAttribute('aria-label', `Прогресс курса, пройдено ${completed} из ${lessons.length} уроков`);
    $('progress-marks').replaceChildren(...lessons.map(lesson => {
      const mark = document.createElement('span');
      mark.className = 'progress-mark';
      mark.classList.toggle('is-done', Boolean(state.progress[lesson.id]?.completed));
      mark.classList.toggle('is-current', lesson.id === current.id);
      return mark;
    }));
  }
  const running = state.phase === 'practice' || state.phase === 'count-in';
  const next = neighbouringActivity(1);
  $('next-button').hidden = !(state.phase === 'complete' && state.progress[current.id]?.completed && next);
  changeButton($('practice-button'), running ? 'stop' : 'play', running ? 'Остановить' : state.phase === 'complete' ? 'Повторить упражнение' : 'Начать упражнение');
  changeButton($('sample-button'), state.phase === 'sample' ? 'stop' : 'play', state.phase === 'sample' ? 'Остановить пример' : 'Послушать пример');
  const feedback = state.audioError ?? state.storageError ?? (state.phase === 'count-in'
    ? `Отсчёт: ${state.countIn ?? current.beatsPerBar}`
    : state.feedback?.message ?? (state.phase === 'sample' ? 'Звучит пример' : running ? 'Сыграйте ноты по порядку' : state.mode === 'rhythm' ? 'Считайте доли. Проверяется момент нажатия.' : 'Готовы сыграть?'));
  setText($('practice-status'), feedback);
  $('practice-status').closest('.practice-meta').dataset.kind = state.audioError || state.storageError ? 'error' : state.feedback?.kind ?? 'info';
  const repetitions = `${state.stats.repeats} из ${current.repetitions} повторов`;
  const result = state.stats.correct || state.stats.errors ? ` · верно ${state.stats.correct} · ошибок ${state.stats.errors}` : '';
  setText($('practice-count'), `${repetitions}${result}${state.progress[current.id]?.completed ? ' · пройдено' : ''}`);
}

function renderMidi({ midi, heldNotes }) {
  $('midi-preview').hidden = midi.status !== 'connected';
  setText($('midi-preview'), heldNotes.length
    ? `Нажаты ${heldNotes.map(note => `${keyboardNoteName(note)}, MIDI ${note}`).join(' · ')}`
    : 'Нажмите клавишу контроллера. Здесь появятся её нота и октава.');
  const key = JSON.stringify(midi);
  if (key === lastMidi) return;
  lastMidi = key;
  $('midi-button').dataset.status = midi.status;
  setText($('midi-button-text'), midiButtonLabels[midi.status] ?? 'Подключить MIDI');
  setText($('midi-message'), midi.message);
  $('midi-connect').disabled = midi.status === 'requesting' || midi.status === 'unsupported';
  $('midi-connect').hidden = ['select-input', 'connected'].includes(midi.status);
  $('midi-select-label').hidden = !midi.inputs.length;
  const devices = midi.inputs.map(({ id, name, manufacturer }) => new Option(name || manufacturer || id, id));
  if (midi.inputs.length) {
    $('midi-select').replaceChildren(new Option('Выберите устройство', ''), ...devices);
    $('midi-select').value = midi.selectedId ?? '';
  }
}

function render(state) {
  renderMidi(state);
  if (!current || state.activity !== current) return;
  for (const button of document.querySelectorAll('[data-mode]')) button.setAttribute('aria-pressed', String(button.dataset.mode === state.mode));
  $('metronome-button').setAttribute('aria-pressed', String(state.metronome));
  if (document.activeElement !== $('tempo')) $('tempo').value = state.bpm;
  renderScore(state);
  renderKeyboard(state);
  renderGuide(state);
  renderProgress(state);
}

function renderLibrary(kind) {
  libraryCollection = kind;
  setText($('library-title'), libraryNames[kind]);
  for (const button of document.querySelectorAll('[data-library-tab]')) button.setAttribute('aria-pressed', String(button.dataset.libraryTab === kind));
  const host = $('library-list');
  const { progress } = engine.getState();
  const intro = document.createElement('p');
  intro.className = 'library-intro';
  intro.textContent = {
    lessons: 'Уроки идут от первых клавиш к самостоятельной игре с листа. К пройденным урокам можно возвращаться.',
    drills: 'Используйте упражнения своего раздела для короткого разогрева. Знакомые упражнения полезно повторять в новом темпе.',
    pieces: 'Переходите к пьесе после уроков указанного раздела. В разделе самостоятельной игры подсказки выключены при открытии.',
  }[kind];
  host.replaceChildren(intro);
  const nextLesson = lessons.find(lesson => !progress[lesson.id]?.completed);
  if (kind === 'lessons' && nextLesson && lessons.some(lesson => progress[lesson.id]?.completed)) {
    const resume = document.createElement('button');
    resume.type = 'button';
    resume.className = 'text-button library-resume';
    resume.textContent = `Продолжить с урока «${nextLesson.title}»`;
    resume.addEventListener('click', () => {
      libraryDialog.close();
      openActivity(nextLesson);
    });
    host.append(resume);
  }
  for (const section of sections) {
    const group = activities[kind].filter(activity => activity.sectionId === section.id);
    if (!group.length) continue;
    const groupNode = document.createElement('section');
    groupNode.className = 'library-list-group';
    const heading = document.createElement('h3');
    heading.textContent = kind === 'pieces' ? `После раздела «${section.title}»` : section.title;
    groupNode.append(heading);
    for (const activity of group) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'library-row';
      if (current === activity) button.setAttribute('aria-current', 'page');
      const number = document.createElement('span');
      number.className = 'library-row-number';
      number.textContent = String(activities[kind].indexOf(activity) + 1);
      const content = document.createElement('span');
      const title = document.createElement('span');
      title.className = 'library-row-title';
      title.textContent = activity.title;
      const summary = document.createElement('span');
      summary.className = 'library-row-summary';
      summary.textContent = activity.summary;
      content.append(title, summary);
      const status = document.createElement('span');
      if (progress[activity.id]?.completed) {
        status.className = 'library-row-complete';
        status.setAttribute('aria-label', 'Пройдено');
        status.innerHTML = icon('check');
      } else {
        status.append(chevron());
      }
      button.append(number, content, status);
      button.addEventListener('click', () => {
        libraryDialog.close();
        openActivity(activity);
      });
      groupNode.append(button);
    }
    host.append(groupNode);
  }
}

function playScreen(note) {
  engine.noteOn(note, 88, 'screen');
}

function endPointer(event) {
  const note = pointerHeld.get(event.pointerId);
  if (note === undefined) return;
  pointerHeld.delete(event.pointerId);
  engine.noteOff(note, 'screen');
}

function releaseAllKeys() {
  pointerHeld.clear();
  computerHeld.clear();
  screenKeyHeld.clear();
  engine.releaseInput('screen');
  engine.releaseInput('computer');
}

buildKeyboard();
$('keyboard-help').setAttribute('aria-controls', 'keyboard-help-panel');
$('keyboard-help').setAttribute('aria-expanded', 'false');
$('progress-marks').style.setProperty('--lesson-count', lessons.length);
$('computer-mapping').textContent = 'Белые клавиши — Z X C V B N M и Q W E R T Y U I. Чёрные — S D G H J и 2 3 5 6 7. C♯4 и D♭4 играются одной клавишей 2. Раскладку переключать не нужно.';
engine.subscribe(render);
selectRoute();

const layoutObserver = new ResizeObserver(() => {
  if (scoreScroll.clientWidth !== scoreWidth) drawScore();
  fitInstrumentColumn();
});
layoutObserver.observe(scoreScroll);
layoutObserver.observe(instruments);
window.addEventListener('resize', fitInstrumentColumn);
window.addEventListener('hashchange', selectRoute);
window.addEventListener('blur', releaseAllKeys);
document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAllKeys(); });

document.addEventListener('click', event => {
  const libraryButton = event.target.closest('[data-library]');
  const libraryTab = event.target.closest('[data-library-tab]');
  const close = event.target.closest('[data-close]');
  if (libraryButton) {
    renderLibrary(libraryButton.dataset.library);
    libraryDialog.showModal();
  }
  if (libraryTab && libraryTab.dataset.libraryTab !== libraryCollection) renderLibrary(libraryTab.dataset.libraryTab);
  if (close) close.closest('dialog').close();
});
for (const dialog of [libraryDialog, midiDialog]) {
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
}

document.querySelector('.brand').addEventListener('click', event => {
  event.preventDefault();
  openActivity(lessons[0]);
});
document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault();
  $('lesson-title').focus();
});
$('jump-to-instruments').addEventListener('click', () => {
  jumpToInstrument('sheet-title', $('jump-to-instruments'));
});
$('jump-to-steps').addEventListener('click', () => {
  readingReturn.focus({ preventScroll: true });
  const step = readingReturn.closest('li');
  (step ?? $('practice-instructions')).scrollIntoView({ block: step ? 'center' : 'start' });
});
$('midi-button').addEventListener('click', showMidiDialog);
$('midi-connect').addEventListener('click', () => void engine.enableMidi());
$('midi-select').addEventListener('change', event => { if (event.target.value) void engine.selectMidiInput(event.target.value); });

labelsToggle.addEventListener('change', () => {
  labels = labelsToggle.checked;
  document.body.classList.toggle('hide-note-aids', !labels);
  refreshKeyboardGuidance();
  render(engine.getState());
});
$('keyboard-help').addEventListener('click', () => {
  const help = $('keyboard-help-panel');
  help.hidden = !help.hidden;
  $('piano').classList.toggle('show-pc-labels', !help.hidden);
  $('keyboard-help').setAttribute('aria-expanded', String(!help.hidden));
});
$('sample-button').addEventListener('click', () => {
  if (engine.getState().phase === 'sample') engine.stop();
  else void engine.playSample();
});
$('practice-button').addEventListener('click', () => {
  if (['practice', 'count-in'].includes(engine.getState().phase)) engine.stop();
  else void engine.startPractice();
});
$('tempo').addEventListener('change', event => {
  if (event.target.value) engine.setTempo(event.target.valueAsNumber);
  event.target.value = engine.getState().bpm;
});
for (const button of document.querySelectorAll('[data-mode]')) button.addEventListener('click', () => engine.setMode(button.dataset.mode));
$('metronome-button').addEventListener('click', () => engine.setMetronome(!engine.getState().metronome));

function goToNeighbour(offset) {
  const next = neighbouringActivity(offset);
  if (next) openActivity(next);
}

$('prev-lesson').addEventListener('click', () => goToNeighbour(-1));
$('next-lesson').addEventListener('click', () => goToNeighbour(1));
$('next-button').addEventListener('click', () => goToNeighbour(1));

const piano = $('piano');
piano.addEventListener('pointerdown', event => {
  const key = event.target.closest('[data-note]');
  if (!key || event.button !== 0) return;
  const note = Number(key.dataset.note);
  pointerHeld.set(event.pointerId, note);
  key.setPointerCapture(event.pointerId);
  playScreen(note);
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) piano.addEventListener(type, endPointer);
piano.addEventListener('click', event => {
  const key = event.target.closest('[data-note]');
  if (event.detail !== 0 || !key || screenKeyHeld.size) return;
  const note = Number(key.dataset.note);
  playScreen(note);
  window.setTimeout(() => engine.noteOff(note, 'screen'), 180);
});

document.addEventListener('keydown', event => {
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.target.closest('input, select, textarea, [contenteditable], dialog')) return;
  const key = event.target.closest('[data-note]');
  if (key && ['Enter', 'Space'].includes(event.code)) {
    event.preventDefault();
    const note = Number(key.dataset.note);
    screenKeyHeld.set(event.code, note);
    playScreen(note);
    return;
  }
  const note = pcToNote.get(event.code);
  if (note === undefined) return;
  event.preventDefault();
  computerHeld.set(event.code, note);
  engine.noteOn(note, 88, 'computer');
});

document.addEventListener('keyup', event => {
  const screenNote = screenKeyHeld.get(event.code);
  if (screenNote !== undefined) {
    event.preventDefault();
    screenKeyHeld.delete(event.code);
    engine.noteOff(screenNote, 'screen');
  }
  const computerNote = computerHeld.get(event.code);
  if (computerNote !== undefined) {
    event.preventDefault();
    computerHeld.delete(event.code);
    engine.noteOff(computerNote, 'computer');
  }
});
