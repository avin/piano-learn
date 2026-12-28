const letters = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const naturalPitches = [0, 2, 4, 5, 7, 9, 11];
const defaultLetters = ['C', 'C', 'D', 'D', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B'];
const signs = { '-1': '♭', 0: '♮', 1: '♯' };
const signNames = { '♭': 'бемоль', '♮': 'бекар', '♯': 'диез' };
const signatureLetters = { '-1': 'BEADGCF', 1: 'FCGDAEB' };
const signaturePositions = {
  treble: { '-1': [71, 76, 69, 74, 67, 72, 65], 1: [77, 72, 79, 74, 69, 76, 71] },
  bass: { '-1': [47, 52, 45, 50, 43, 48, 41], 1: [53, 48, 55, 50, 45, 52, 47] },
};

export function noteInfo(note, spelling = defaultLetters[note % 12]) {
  const index = letters.indexOf(spelling);
  const alteration = ((note % 12 - naturalPitches[index] + 13) % 12) - 1;
  if (index < 0 || !Object.hasOwn(signs, alteration)) {
    throw new RangeError(`Высоту MIDI ${note} нельзя записать через ${spelling} с одним знаком.`);
  }
  const octave = Math.floor((note - alteration) / 12) - 1;
  const sign = alteration ? signs[alteration] : '';
  const letter = spelling + sign;
  return {
    name: letter,
    letter,
    step: octave * 7 + index,
    octave,
    accidental: Boolean(alteration),
    alteration,
    spelling,
  };
}

function pitchLabel(pitch, withOctave = false, symbol = '') {
  return `${pitch.letter}${symbol === signs[0] ? symbol : ''}${withOctave ? pitch.octave : ''}`;
}

export function noteLabel(note, withOctave = false) {
  return pitchLabel(noteInfo(note), withOctave);
}

function resolveSignature(number = 0) {
  const alteration = Math.sign(number);
  const order = [...(signatureLetters[alteration] ?? '')].slice(0, Math.abs(number));
  const byPitchClass = new Map(order.map((letter) => [
    (naturalPitches[letters.indexOf(letter)] + alteration + 12) % 12,
    letter,
  ]));
  return { alteration, order, byPitchClass };
}

function notate(activity, signature = resolveSignature(activity.keySignature)) {
  const current = new Map();
  let beat = 0;
  return activity.events.map((event) => {
    const notes = event.notes.map((note, index) => {
      const pitch = noteInfo(note, event.spellings?.[index] ?? signature.byPitchClass.get(note % 12));
      const hand = activity.clef === 'grand' ? event.hands?.[index] : undefined;
      const position = `${hand ?? ''}:${pitch.step}`;
      const baseline = signature.order.includes(pitch.spelling) ? signature.alteration : 0;
      const previous = current.get(position) ?? baseline;
      current.set(position, pitch.alteration);
      return {
        pitch, hand, finger: event.fingers[index],
        accidental: pitch.alteration === previous ? '' : signs[pitch.alteration],
      };
    });
    beat += event.beats;
    if (beat === activity.beatsPerBar) {
      current.clear();
      beat = 0;
    }
    return notes;
  });
}

export function eventNoteLabel(activity, event, index, withOctave = false) {
  const { pitch, accidental } = notate(activity)[activity.events.indexOf(event)][index];
  return pitchLabel(pitch, withOctave, accidental);
}

const clefs = {
  treble: `<path d="M 26,74 C 40,69 39,55 29,53 C 20,51 14,58 18,65 C 19,67 22,69 24,69 C 17,66 18,59 24,57 C 31,54 37,59 34,66 C 32,72 25,73 20,72 C 6,69 6,56 14,48 C 21,41 36,31 34,17 C 34,13 31,8 29,8 C 24,7 20,18 20,28 C 20,43 27,62 30,77 C 33,92 20,96 17,88 C 18,89 24,88 24,84 C 24,79 16,77 14,82 C 10,97 33,97 33,83 C 33,75 24,47 23,32 C 22,23 26,15 30,14 C 35,14 32,24 26,31 C 21,38 8,46 7,57 C 5,69 17,78 26,74 Z"/>`,
  bass: `<path d="M8 16 C10 6 28 5 31 16 C37 33 18 42 10 46 C20 38 29 28 25 17 C23 11 15 10 11 15 C17 12 20 18 17 21 C13 26 6 22 8 16Z"/><circle cx="37" cy="11" r="2.1"/><circle cx="37" cy="21" r="2.1"/>`,
};

function drawAccidental(symbol, x, y, className) {
  return `<text class="staff-symbol ${className}" x="${x}" y="${y + 6}" font-size="18" text-anchor="middle" aria-label="${signNames[symbol]}">${symbol}</text>`;
}

function drawStaff(clef, top, width, beats, signature) {
  const lines = Array.from({ length: 5 }, (_, i) => `<path class="staff-line" d="M20 ${top + i * 10}H${width - 18}"/>`).join('');
  const symbol = clef === 'bass' ? `<g transform="translate(24 ${top - 6})">${clefs.bass}</g>` : `<g transform="translate(24 ${top - 23}) scale(.79)">${clefs.treble}</g>`;
  const signatureMarks = signature.order.map((_, index) => {
    const pitch = noteInfo(signaturePositions[clef][signature.alteration][index]);
    return drawAccidental(signs[signature.alteration], 62 + index * 12, noteY(pitch, clef, top), 'staff-key-sign');
  }).join('');
  const meterX = 70 + signature.order.length * 12;
  return `${lines}<g class="staff-symbol">${symbol}</g>${signatureMarks}<text x="${meterX}" y="${top + 18}" font-size="21" font-weight="bold" text-anchor="middle" fill="currentColor">${beats}<tspan x="${meterX}" dy="20">4</tspan></text>`;
}

function noteY(pitch, clef, top) {
  const bottomStep = clef === 'bass' ? noteInfo(43).step : noteInfo(64).step;
  return top + 40 - (pitch.step - bottomStep) * 5;
}

function drawLedger(x, y, top) {
  const lines = [];
  for (let height = top - 10; height >= y; height -= 10) lines.push(height);
  for (let height = top + 50; height <= y; height += 10) lines.push(height);
  return lines.map(height => `<path class="staff-ledger" d="M${x - 10} ${height}h20"/>`).join('');
}

function drawRest(x, top, beats) {
  if (beats >= 2) {
    const y = beats >= 4 ? top + 10 : top + 16;
    return `<rect class="staff-symbol" x="${x - 6}" y="${y}" width="12" height="4"/>${beats === 3 ? `<circle class="staff-symbol" cx="${x + 10}" cy="${y + 3}" r="1.7"/>` : ''}`;
  }
  if (beats >= 1) return `<path class="staff-symbol" d="M${x - 2} ${top + 5}l8 9 -5 7 4 7c-8 -3 -9 2 -4 5 -9 -3 -8 -9 -3 -10l-4 -5 5 -7z"/>${beats === 1.5 ? `<circle class="staff-symbol" cx="${x + 10}" cy="${top + 15}" r="1.7"/>` : ''}`;
  return `<path class="staff-symbol-outline" d="M${x - 3} ${top + 36}l10 -19c-6 7 -9 6 -10 3"/><circle class="staff-symbol" cx="${x - 4}" cy="${top + 19}" r="3"/>`;
}

function drawNotes(notes, clef, x, top, beats) {
  if (!notes.length) return drawRest(x, top, beats);
  const ys = notes.map(({ pitch }) => noteY(pitch, clef, top));
  const highest = Math.min(...ys);
  const lowest = Math.max(...ys);
  const up = (highest + lowest) / 2 > top + 20;
  const full = beats >= 4;
  const head = full || beats >= 2 ? 'staff-symbol-outline' : 'staff-symbol';
  const stemX = x + (up ? 5.5 : -5.5);
  const stemStart = up ? lowest : highest;
  const stemEnd = up ? highest - 27 : lowest + 27;
  const stem = full ? '' : `<path class="staff-symbol-outline" d="M${stemX} ${stemStart}V${stemEnd}"/>`;
  const flag = beats === .5 ? `<path class="staff-symbol" transform="translate(${stemX} ${stemEnd}) scale(1 ${up ? 1 : -1})" d="M0 0c2 5 10 8 11 15 1 4-1 7-3 9 2-4 2-8-1-11L0 8Z"/>` : '';
  const dots = beats === 3 || beats === 1.5 ? ys.map(y => `<circle class="staff-symbol" cx="${x + 10}" cy="${(y - top) % 10 === 0 ? y - 4 : y}" r="1.65"/>`).join('') : '';
  const heads = ys.map((y, index) => x + (index && Math.abs(ys[index - 1] - y) <= 5 ? (up ? -8 : 8) : 0));
  const accidentalX = Math.min(...heads) - 14;
  const columns = [];
  return `${ys.map((y, index) => {
    const headX = heads[index];
    const { accidental } = notes[index];
    let mark = '';
    if (accidental) {
      let column = columns.findIndex(heights => heights.every(height => Math.abs(height - y) >= 18));
      if (column < 0) column = columns.push([]) - 1;
      columns[column].push(y);
      mark = drawAccidental(accidental, accidentalX - column * 11, y, 'staff-accidental');
    }
    return `${drawLedger(headX, y, top)}${mark}<ellipse class="${head}" cx="${headX}" cy="${y}" rx="${full ? 6.5 : 6}" ry="3.8" transform="rotate(${full ? 0 : -20} ${headX} ${y})"/>`;
  }).join('')}${stem}${flag}${dots}`;
}

function drawEvent({ notes, label, beats }, x, slotWidth, index, staves, height, silentHands) {
  const fingerNames = notes.map(({ finger, hand }) => `${hand === 'right' ? 'П' : hand === 'left' ? 'Л' : ''}${finger}`).join(' + ');
  const half = Math.min(42, slotWidth / 2 - 3);
  const halo = `<g class="score-event" data-score-halo="${index}"><rect class="score-halo" x="${x - half}" y="16" width="${half * 2}" height="${height - 29}" rx="9"/></g>`;
  const figure = `<g class="score-event" data-score-event="${index}">
  ${staves.filter(({ hand }) => !silentHands.includes(hand)).map(({ clef, top, hand }) => drawNotes(notes.filter(note => !hand || note.hand === hand), clef, x, top, beats)).join('')}
  ${fingerNames ? `<text class="score-finger" x="${x}" y="29" text-anchor="middle">${fingerNames}</text>` : ''}
  <text class="score-notename" x="${x}" y="${height - 19}" text-anchor="middle">${label}</text></g>`;
  return { halo, figure };
}

export function makeScore(activity, availableWidth) {
  const { clef, beatsPerBar } = activity;
  const signature = resolveSignature(activity.keySignature);
  const events = notate(activity, signature).map((notes, index) => ({
    notes,
    beats: activity.events[index].beats,
    label: notes.map(({ pitch, accidental }) => pitchLabel(pitch, true, accidental)).join(' + ') || 'Пауза',
  }));
  const staves = clef === 'grand' ? [{ clef: 'treble', top: 50, hand: 'right' }, { clef: 'bass', top: 132, hand: 'left' }] : [{ clef, top: 50 }];
  const height = clef === 'grand' ? 232 : 156;
  const slotWidths = events.map(({ notes, label }) => Math.max(41, notes.length * 52 + 6, label.length * 6 + 8));
  const totals = slotWidths.reduce((sum, width) => sum + width, 0);
  const start = 90 + signature.order.length * 12;
  const width = Math.max(start + totals + 18, availableWidth);
  const stretch = (width - start - 18) / totals;
  let x = start;
  let beat = 0;
  let first = 0;
  const bars = [];
  const positions = events.map((event, index) => {
    const slot = slotWidths[index] * stretch;
    const position = { x: x + slot / 2, slot };
    x += slot;
    beat += event.beats;
    if (beat === beatsPerBar) {
      const measure = events.slice(first, index + 1);
      const silentHands = staves.filter(({ hand }) => hand && measure.every(item => !item.notes.some(note => note.hand === hand))).map(({ hand }) => hand);
      const left = first ? bars.at(-1).x : start;
      bars.push({ x, midpoint: (left + x) / 2, end: index, silentHands });
      first = index + 1;
      beat = 0;
    }
    return position;
  });
  let barIndex = 0;
  const figures = events.map((event, index) => {
    const { x, slot } = positions[index];
    const bar = bars[barIndex];
    if (index === bar.end) barIndex += 1;
    return drawEvent(event, x, slot, index, staves, height, bar.silentHands);
  });
  const barRests = bars.map(({ midpoint, silentHands }) => staves.filter(({ hand }) => silentHands.includes(hand)).map(({ top }) => drawRest(midpoint, top, 4)).join('')).join('');
  const symbols = staves.map(staff => drawStaff(staff.clef, staff.top, width, beatsPerBar, signature)).join('');
  const barBottom = staves.at(-1).top + 40;
  const barLines = bars.map(({ x }, index) => `<path class="staff-bar" d="M${x - (index === bars.length - 1 ? 4 : 0)} 50V${barBottom}"/>`).join('');
  const barNumbers = bars.length > 1 ? bars.map((_, index) => `<text class="staff-bar-number" x="${index ? bars[index - 1].x + 5 : start}" y="13">${index + 1}</text>`).join('') : '';
  const finalBar = `<path d="M${width - 18} 50V${barBottom}" stroke="currentColor" stroke-width="2.6"/>`;
  const startBar = clef === 'grand' ? `<path class="staff-bar" d="M20 50V${barBottom}"/><path class="staff-symbol-outline" d="M17 49c-12 5 0 43-12 62 12 19 0 57 12 62"/>` : '';
  return {
    width,
    markup: `<svg class="score-svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="sans-serif" role="img" aria-label="Ноты упражнения, размер ${beatsPerBar}/4">${figures.map(({ halo }) => halo).join('')}${symbols}${startBar}${barLines}${barNumbers}${finalBar}${barRests}${figures.map(({ figure }) => figure).join('')}</svg>`,
  };
}

const palm = 'M48 124 C47 113 34 107 29 98 L15 80 C10 74 14 67 21 68 C27 68 35 76 41 83 L40 38 C40 31 48 29 51 35 L58 66 L56 24 C56 16 66 16 68 23 L73 64 L76 25 C77 18 86 18 88 25 L87 66 L94 39 C96 32 104 34 105 41 L102 80 C101 97 91 108 88 124 Z';
const fingers = [[20, 72], [44, 35], [61, 22], [83, 24], [100, 38]];

export function makeHandDiagram(activity) {
  const sides = activity.hand === 'both' ? ['left', 'right'] : [activity.hand];
  return `<svg class="hand-diagram-svg" viewBox="0 0 222 128" font-family="sans-serif" role="img" aria-label="Пальцы: 1 — большой, 2 — указательный, 3 — средний, 4 — безымянный, 5 — мизинец">${sides.map(side => {
    const mirror = side === 'left';
    const position = sides.length === 2 ? (mirror ? 4 : 118) : 52;
    const used = new Set(activity.events.flatMap(({ fingers, hands }) => fingers.filter((_, index) => activity.hand !== 'both' || hands?.[index] === side)));
    const scale = sides.length === 2 ? .89 : 1;
    const image = `<path class="hand-fill" transform="${mirror ? 'translate(113 0) scale(-1 1)' : ''}" d="${palm}"/><path class="hand-fold" transform="${mirror ? 'translate(113 0) scale(-1 1)' : ''}" d="M44 86q12 -10 27 -3m-21 7q9 0 14 12"/>`;
    const numerals = fingers.map(([x, y], index) => {
      const cx = mirror ? 113 - x : x;
      const active = used.has(index + 1) ? ' is-used' : '';
      return `<circle class="hand-dot${active}" cx="${cx}" cy="${y - 4}" r="8"/><text class="hand-num${active}" x="${cx}" y="${y}" text-anchor="middle">${index + 1}</text>`;
    }).join('');
    return `<g transform="translate(${position} ${sides.length === 2 ? 10 : 0}) scale(${scale})">${image}${numerals}</g>`;
  }).join('')}</svg>`;
}
