/**
 * The handbook's drawings and charts, as inline SVG that takes its colours from the page (so it
 * follows the light and dark theme). The charts use the numbers of a real simulator run.
 */
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const svg = (w, h, body, label) =>
  `<svg class="dg" viewBox="0 0 ${w} ${h}" style="max-width:${w}px;min-width:${Math.min(w, 640)}px" role="img" aria-label="${esc(label)}">
<defs>${['ink', 'red', 'green', 'accent'].map((c) => `<marker id="a-${c}-${w}x${h}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="f-${c}"/></marker>`).join('')}</defs>
${body}</svg>`;

const text = (x, y, s, cls = '', anchor = 'middle') => `<text x="${x}" y="${y}" text-anchor="${anchor}" class="${cls}">${esc(s)}</text>`;
const lines = (x, y, list, cls = '', anchor = 'middle', gap = 16) => list.map((s, i) => text(x, y + i * gap, s, cls, anchor)).join('');

/** A box with a title and further lines, centred. */
function box(x, y, w, h, title, sub = [], cls = '') {
  const top = y + h / 2 - ((sub.length * 15) / 2) + 5;
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" class="box ${cls}"/>` + text(x + w / 2, top, title, 'strong') + lines(x + w / 2, top + 17, sub, 'small', 'middle', 15);
}
const group = (x, y, w, h, title) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" class="group"/>` + text(x + 12, y + 20, title, 'caps', 'start');

function arrowMaker(w, h) {
  return (d, { color = 'ink', dashed = false, both = false } = {}) =>
    `<path d="${d}" class="line s-${color}${dashed ? ' dashed' : ''}" marker-end="url(#a-${color}-${w}x${h})"${both ? ` marker-start="url(#a-${color}-${w}x${h})"` : ''}/>`;
}

export function architecture() {
  const w = 900, h = 520, a = arrowMaker(w, h);
  return svg(
    w, h,
    group(10, 10, 560, 372, 'Browser: the app') +
      group(26, 40, 528, 118, 'Interface (React, canvas)') +
      box(40, 72, 160, 70, 'Board', ['circuit-canvas.tsx', 'draw, wire, select']) +
      box(210, 72, 160, 70, 'Panels', ['inspector, tests,', 'trains, game, levels']) +
      box(380, 72, 160, 70, 'Logic analyzer', ['probes, breakpoints,', 'CSV recording']) +
      group(26, 188, 528, 182, 'src/core: engine with no DOM') +
      box(40, 220, 160, 62, 'SimulationWorld', ['ticks, history, reset'], 'accent') +
      box(210, 220, 160, 62, 'Entities', ['one class per type']) +
      box(380, 220, 160, 62, 'Wire graph', ['red and green networks']) +
      box(40, 294, 160, 62, 'Blueprint codec', ['2.0 and 1.1 strings']) +
      box(210, 294, 160, 62, 'Trains', ['schedules, inserters']) +
      box(380, 294, 160, 62, 'Test bench, live', ['stimuli, game frames']) +
      a('M290 158 V188', { both: true }) +
      group(640, 10, 250, 190, 'Vite server (this computer)') +
      box(660, 42, 210, 62, 'Icon plugin', ['reads art from your game']) +
      box(660, 116, 210, 68, 'Bridge relay', ['events and POST ⇄ UDP']) +
      group(640, 232, 250, 150, 'Factorio (the game)') +
      box(660, 266, 210, 96, 'cnsim-bridge mod', ['live.lua: requests', 'watcher.lua: every tick', 'follow.lua: find the board'], 'accent') +
      a('M660 73 H570', {}) + a('M570 150 H660', { both: true }) + text(615, 141, 'HTTP', 'small') +
      a('M850 184 V266', { both: true }) + text(842, 220, 'UDP 34200', 'small', 'end') +
      group(10, 404, 880, 106, 'Node: tests and generators') +
      box(30, 432, 250, 62, 'vitest', ['engine, levels, showcases']) +
      box(325, 432, 250, 62, 'Game harness', ['private headless server, RCON']) +
      box(620, 432, 250, 62, 'Generators', ['game data, icons, showcase files']) +
      a('M155 432 V382', {}) + a('M575 456 H620', { dashed: true }) + a('M510 432 C 540 400, 600 400, 660 340', { dashed: true }),
    'Architecture: the browser app with its interface and headless engine, the local Vite server with the icon plugin and bridge relay, the Factorio mod, and the Node tests'
  );
}

export function networks() {
  const w = 860, h = 300, a = arrowMaker(w, h);
  const entity = (x, y, name, value) => box(x, y, 150, 62, name, [value]);
  return svg(
    w, h,
    entity(20, 20, 'Constant', 'sends iron 5') + entity(20, 120, 'Chest', 'sends iron 40') + entity(20, 220, 'Constant', 'sends copper 7') +
      `<path class="line s-red thick" d="M170 51 C 250 51, 250 100, 330 100 M170 151 C 250 151, 250 100, 330 100"/>` +
      `<path class="line s-green thick" d="M170 251 C 250 251, 250 215, 330 215"/>` +
      `<circle cx="330" cy="100" r="6" class="f-red"/><circle cx="330" cy="215" r="6" class="f-green"/>` +
      box(350, 66, 190, 68, 'Red network', ['iron 45', '(5 + 40: summed)'], 'red') +
      box(350, 181, 190, 68, 'Green network', ['copper 7'], 'green') +
      a('M540 100 C 600 100, 590 140, 650 148', { color: 'red' }) + a('M540 215 C 600 215, 590 175, 650 166', { color: 'green' }) +
      box(652, 120, 190, 74, 'A combinator reads', ['red + green:', 'iron 45, copper 7']),
    'Wires of one colour that touch form a network that sums everything sent on it; red and green never mix, but an input can read both'
  );
}

export function tick() {
  const w = 900, h = 190, a = arrowMaker(w, h);
  const steps = [
    ['1  Sum', ['every network adds', "last tick's outputs", 'and injected signals']],
    ['2  Evaluate', ['combinators read', 'and compute their', 'next output']],
    ['3  React', ['lamps, displays,', 'enable conditions;', 'then trains move']],
    ['4  Commit', ['outputs change:', 'the one tick delay;', 'networks re-summed']],
    ['5  Record', ['snapshot into history;', 'analyzer sample;', 'breakpoints']]
  ];
  return svg(
    w, h,
    steps.map(([t, s], i) => box(10 + i * 180, 20, 160, 100, t, s, i === 3 ? 'accent' : '') + (i < 4 ? a(`M${170 + i * 180} 70 H${190 + i * 180}`) : '')).join('') +
      a('M810 120 V158 H90 V122', { dashed: true }) + text(450, 178, 'next tick', 'small'),
    'One tick: sum the networks, evaluate combinators, let sinks react and trains move, commit outputs, record a snapshot'
  );
}

export function history() {
  const w = 860, h = 150, a = arrowMaker(w, h);
  let body = '';
  for (let i = 0; i < 11; i++) {
    const t = ['…', 't−9', 't−8', 't−7', 't−6', 't−5', 't−4', 't−3', 't−2', 't−1', 't'][i];
    body += `<rect x="${20 + i * 74}" y="40" width="66" height="44" rx="6" class="box ${i === 10 ? 'accent' : ''}"/>` + text(53 + i * 74, 67, t, 'mono');
  }
  return svg(
    w, h,
    body + text(20, 24, 'history: the last 3600 snapshots (outputs, internal state, random seed, trains)', 'small', 'start') +
      a('M793 88 C 770 122, 590 122, 568 90', { color: 'accent' }) + text(680, 138, 'step back or click the plot: restore, nothing is recomputed', 'small'),
    'The simulator keeps a ring of snapshots and restores one to go back in time'
  );
}

export function liveSequence() {
  const w = 900, h = 560, a = arrowMaker(w, h);
  const cols = [[130, 'App (browser)'], [450, 'Relay (app server)'], [770, 'Mod (in the game)']];
  let body = cols.map(([x, n]) => box(x - 90, 10, 180, 40, n) + `<path class="line s-ink dashed faint" d="M${x} 50 V545"/>`).join('');
  const msg = (y, from, to, label, color = 'ink', note) => {
    const x0 = cols[from][0], x1 = cols[to][0];
    return a(`M${x0} ${y} H${x1}`, { color }) + text((x0 + x1) / 2, y - 7, label, 'mono small') + (note ? text((x0 + x1) / 2, y + 15, note, 'faint small') : '');
  };
  body +=
    msg(92, 1, 2, 'status request (heartbeat)') + msg(124, 2, 0, 'status: mod, game, tick, speed, paused') +
    msg(176, 0, 2, 'follow { blueprint, place }', 'accent', 'with place: the blueprint goes to the cursor, status says "waiting"') +
    msg(226, 2, 0, 'capture { follow, id, found 60 of 60 }', 'accent') +
    msg(272, 0, 2, 'watch { capture }') +
    msg(318, 2, 0, 'frame 1: full (about 61 kB)', 'green', 'every network and every entity') +
    msg(368, 2, 0, 'frame 2, 3, 4 …: changes only (about 2.4 kB)', 'green', 'one per game tick, numbered') +
    msg(420, 0, 2, 'refresh', 'red', 'only if a number is missing: the next frame is full again') +
    msg(468, 0, 2, 'pause / speed / resume') +
    msg(516, 0, 2, 'unwatch (Stop, or the app closes)');
  return svg(w, h, body, 'Messages between app, relay and mod when following a board: status, follow, capture, watch, frames, refresh, pause and unwatch');
}

export function systemMap() {
  const w = 900, h = 430, a = arrowMaker(w, h);
  return svg(
    w, h,
    box(20, 20, 230, 92, 'Providers A–D', ['chests with one item each', 'answer polls with their stock', 'load exactly what was ordered']) +
      box(650, 20, 230, 92, 'Requesters W–Z', ['say what they want to keep', 'answer polls with what is missing', 'lock while a train is coming']) +
      box(320, 150, 260, 112, 'Dispatcher', ['polls one station at a time', 'keeps the best offer and demand', 'picks an item, finds the pair', 'sends one order a cycle'], 'accent') +
      box(20, 300, 230, 92, 'Depots 1–3', ['answer "free" with their bit', 'take the order for that bit', "give the train the provider's letter"]) +
      box(650, 300, 230, 92, 'Trains', ['one shared schedule, no station named', 'drive to a provider to load,', 'then to a requester to unload']) +
      a('M320 168 C 250 150, 190 140, 160 114', { color: 'green' }) + a('M214 114 C 250 134, 290 150, 322 190', { color: 'red' }) +
      a('M580 168 C 650 150, 710 140, 740 114', { color: 'green' }) + a('M686 114 C 650 134, 610 150, 578 190', { color: 'red' }) +
      a('M320 232 C 250 250, 200 262, 168 298', { color: 'green' }) + a('M222 298 C 255 272, 285 258, 322 246', { color: 'red' }) +
      a('M250 346 H650', { color: 'ink' }) + text(450, 338, 'station letter on the stop → train', 'small') +
      text(450, 130, 'radar: green talks, red answers', 'strong small') + text(450, 420, 'Solid green: polls, questions and orders. Solid red: replies. Black: what a depot hands its train.', 'faint small'),
    'The system: the dispatcher talks to providers, requesters and depots over radar; depots hand trains a station letter and trains drive to providers and requesters'
  );
}

export function cycle() {
  const w = 900, h = 205, a = arrowMaker(w, h);
  const x = (t) => 20 + (t / 152) * 860;
  const letters = ['A', 'B', 'C', 'D', 'W', 'X', 'Y', 'Z'];
  let body = letters.map((l, i) => `<rect x="${x(i * 16) + 1}" y="56" width="${x(16) - x(0) - 2}" height="48" rx="4" class="box ${i < 4 ? 'red' : 'green'}"/>` + text(x(i * 16 + 8), 86, l, 'strong')).join('');
  body += `<rect x="${x(128) + 1}" y="56" width="${x(152) - x(128) - 2}" height="48" rx="4" class="box accent"/>` + text(x(140), 86, 'decide', 'strong');
  body += text(x(32), 42, 'providers: 4 turns of 16 ticks', 'small') + text(x(96), 42, 'requesters: 4 turns', 'small') + text(x(140), 42, '24 ticks', 'small');
  for (const t of [0, 16, 32, 48, 64, 80, 96, 112, 128, 152]) body += `<path class="line s-ink faint" d="M${x(t)} 104 V112"/>` + text(x(t), 126, t, 'mono small', t === 152 ? 'end' : t === 0 ? 'start' : 'middle');
  body += a(`M${x(138)} 160 V108`, { color: 'accent' }) + text(x(138), 175, '138: the depots are asked', 'small', 'end');
  body += a(`M${x(146)} 186 V108`, { color: 'accent' }) + text(x(146), 200, '146: the order is on the air', 'small', 'end');
  body += text(20, 16, 'One cycle: 152 ticks (2.5 seconds)', 'strong', 'start');
  return svg(w, h, body, 'The dispatcher cycle of 152 ticks: eight polling turns of 16 ticks, then 24 ticks to ask the depots and send the order at tick 146');
}

export function pollSlot() {
  const w = 940, h = 292;
  const x = (t) => 205 + t * 45;
  let body = '';
  for (let t = 0; t <= 15; t++) body += `<path class="line s-ink faint dashed" d="M${x(t)} 30 V270"/>` + text(x(t), 22, t, 'mono small');
  const rows = [
    ['dispatcher: radio, green', 7, 8, 'poll A', 'green'],
    ['station A: “polled?”', 8, 9, 'for me', ''],
    ['station A: radio, red', 9, 10, '240 iron', 'red'],
    ['offer: take the answer', 10, 11, 'taken', ''],
    ['offer: pack the entry', 12, 13, 'packed', ''],
    ['OFFER BOARD', 14, 15, 'stored', 'accent']
  ];
  rows.forEach(([label, from, to, name, cls], i) => {
    const y = 52 + i * 40;
    body += text(20, y + 4, label, 'small', 'start') + `<rect x="${x(from) - 18}" y="${y - 13}" width="${x(to) - x(from) + 36}" height="26" rx="6" class="box ${cls}"/>` + text((x(from) + x(to)) / 2, y + 4, name, 'small strong');
  });
  return svg(w, h, body + text(450, 287, 'Board ticks of the first turn, as the simulator computes them. Every later turn repeats the pattern 16 ticks on.', 'faint small'), 'One polling turn: poll on air at ticks 7 and 8, reply at 9 and 10, stored on the offer board at tick 14');
}

export function entryBits() {
  const w = 900, h = 230, a = arrowMaker(w, h);
  const part = (x, wd, title, bits, example, cls) => box(x, 40, wd, 62, title, [bits], cls) + text(x + wd / 2, 132, example, 'mono strong');
  return svg(
    w, h,
    text(20, 22, 'One 32 bit signal per item, for example iron plate on the demand board', 'strong', 'start') +
      part(20, 230, 'priority', 'bits 26 and up', '1', 'accent') + part(262, 440, 'amount', 'bits 6 to 25 (20 bits)', '120', 'green') + part(714, 166, 'station', 'bits 0 to 5', '1  (= W)', 'red') +
      text(450, 168, '1 × 67 108 864   +   120 × 64   +   1   =   67 116 545', 'mono big') +
      a('M135 182 V205', { dashed: true }) + a('M798 182 V205', { dashed: true }) +
      text(135, 222, '>> 26 gives the priority', 'small') + text(482, 222, '(entry AND 67108863) >> 6 gives the amount', 'small') + text(798, 222, 'AND 63 gives the station', 'small'),
    'The packed entry: priority in the high bits, amount in the middle, station number in the lowest six bits'
  );
}

export function depotBits() {
  const w = 900, h = 200, a = arrowMaker(w, h);
  const depot = (x, n, bit, free) => box(x, 20, 150, 62, `Depot ${n}`, [free ? `free: answers ${bit}` : 'busy: silent'], free ? 'green' : '');
  return svg(
    w, h,
    depot(40, 1, 1, false) + depot(210, 2, 2, true) + depot(380, 3, 4, true) +
      a('M285 82 C 285 110, 420 105, 560 112', { color: 'red' }) + a('M455 82 C 460 98, 500 100, 560 106', { color: 'red' }) +
      box(565, 80, 130, 62, 'radio (red)', ['2 + 4 = 6'], 'red') + a('M695 111 H735') +
      box(737, 80, 150, 62, '6 AND −6', ['= 2 → depot 2'], 'accent') +
      text(450, 175, 'A number AND its negative keeps only its lowest 1 bit: exactly one free depot, whatever the sum.', 'small'),
    'Free depots each answer with one bit; the bits add up on the radio and the dispatcher keeps the lowest one'
  );
}

export function stationStates() {
  const w = 900, h = 400, a = arrowMaker(w, h);
  const lane = (y, name, states, back) =>
    text(20, y - 12, name, 'strong', 'start') +
    states.map(([t, s], i) => box(20 + i * 222, y, 190, 80, t, s, i === 0 ? '' : 'accent') + (i < states.length - 1 ? a(`M${210 + i * 222} ${y + 40} H${242 + i * 222}`) : '')).join('') +
    a(`M${20 + (states.length - 1) * 222 + 95} ${y + 80} V${y + 108} H115 V${y + 82}`, { dashed: true }) + text(450, y + 124, back, 'small');
  return svg(
    w, h,
    lane(30, 'Provider', [['FREE', ['answers polls', 'with its stock']], ['JOB', ['order stored', 'train is coming']], ['LOADING', ['inserters work while', '"still to load" > 0']], ['FLAG UP', ["requester's letter", 'goes to the train']]], 'the train leaves: the job memory empties') +
      lane(230, 'Requester', [['FREE', ['answers polls with', 'what is missing']], ['LOCKED', ['order seen', 'stays silent']], ['ARRIVED', ['stop reads a train', 'inserters unload it']], ['FLAG UP', ['waiting for the', 'train to leave']]], 'the train leaves: the lock clears'),
    'Life of a station job: a provider goes from free to job, loading and flag up; a requester from free to locked, arrived and flag up; both return to free when the train leaves'
  );
}

export function schedule() {
  const w = 900, h = 330, a = arrowMaker(w, h);
  return svg(
    w, h,
    box(355, 20, 190, 74, 'Depot', ['wait for any signal', 'or for cargo'], 'accent') +
      box(30, 220, 220, 74, '[X] Load', ['X = the letter the', 'stop sent; wait for a signal']) +
      box(650, 220, 220, 74, '[Y] Drop', ['Y = the next letter;', 'wait until empty']) +
      box(355, 130, 190, 52, 'Dump', ['wait until empty']) +
      a('M355 62 C 220 75, 150 130, 140 218', {}) + text(122, 128, '2 fetch', 'strong', 'end') + lines(122, 146, ['at Depot and', 'a signal arrives'], 'small', 'end') +
      a('M250 258 H648') + text(449, 248, '3 deliver', 'strong') + lines(449, 276, ['cargo aboard and a signal arrives'], 'small') +
      a('M760 220 C 750 130, 680 75, 547 62') + text(780, 128, 'empty:', 'strong', 'start') + lines(780, 146, ['stop added by the', 'interrupt is done,', 'go home'], 'small', 'start') +
      a('M425 94 V128') + a('M475 130 V96', { dashed: true }) + text(414, 117, '1 dump: cargo at Depot', 'small', 'end') + text(488, 117, 'empty', 'small', 'start') +
      text(450, 320, 'The numbers are the order of the interrupts: only the first one that applies is used.', 'faint small'),
    'The shared train schedule: wait at the depot, fetch from the station named by the signal, deliver to the next, and dump leftover cargo first'
  );
}

export function placings() {
  const w = 880, h = 170;
  const shape = (x, y, m) => {
    const pts = [[-24, -30], [-6, -30], [-6, 12], [24, 12], [24, 30], [-24, 30]].map(([px, py]) => [x + m[0] * px + m[1] * py, y + m[2] * px + m[3] * py]);
    return `<polygon points="${pts.map((p) => p.join(',')).join(' ')}" class="box accent"/>`;
  };
  const M = [[1, 0, 0, 1], [0, -1, 1, 0], [-1, 0, 0, -1], [0, 1, -1, 0], [-1, 0, 0, 1], [1, 0, 0, -1], [0, 1, 1, 0], [0, -1, -1, 0]];
  return svg(w, h, M.map((m, i) => shape(60 + i * 108, 70, m) + text(60 + i * 108, 135, ['as sent', '90°', '180°', '270°', 'mirrored', 'flipped', 'diagonal', 'anti-diagonal'][i], 'small')).join('') + text(440, 162, 'The mod tries all eight and keeps the one where most of the telling entities stand (at least half).', 'faint small'), 'The eight turns and mirrorings the mod tries when it looks for the board in the game');
}

// ---------------------------------------------------------------- charts

const SERIES = ['c1', 'c2', 'c3', 'c4'];

/** Items in the chests of four stations over the run: step lines with a hover read-out. */
export function stockChart(run, ids, names, title) {
  const w = 900, h = 300, L = 46, R = 96, T = 34, B = 34;
  const end = run.series.at(-1).t;
  const max = Math.ceil(Math.max(...run.series.flatMap((s) => ids.map((i) => s.stock[i]))) / 40) * 40;
  const x = (t) => L + (t / end) * (w - L - R);
  const y = (v) => T + (1 - v / max) * (h - T - B);
  let body = '';
  for (let v = 0; v <= max; v += max / 4) body += `<path class="grid" d="M${L} ${y(v)} H${w - R}"/>` + text(L - 8, y(v) + 4, v, 'axis', 'end');
  for (let t = 0; t <= end; t += 1200) body += text(x(t), h - 12, `${t / 60} s`, 'axis');
  const ends = ids.map((id, i) => ({ id, i, v: run.series.at(-1).stock[id] })).sort((p, q) => q.v - p.v);
  let last = -99;
  ids.forEach((id, i) => {
    const d = run.series.map((s, k) => (k ? `H${x(s.t).toFixed(1)} V${y(s.stock[id]).toFixed(1)}` : `M${x(0)} ${y(s.stock[id])} H${x(s.t).toFixed(1)}`)).join(' ');
    body += `<path class="series s-${SERIES[i]}" d="${d}"/>`;
  });
  for (const e of ends) {
    const at = Math.max(y(e.v), last + 16);
    last = at;
    body += `<circle cx="${w - R + 10}" cy="${at}" r="4" class="f-${SERIES[e.i]}"/>` + text(w - R + 19, at + 4, `${names[e.i]} ${e.v}`, 'small', 'start');
  }
  const data = { L, R: w - R, T, B: h - B, end, names, t: run.series.map((s) => s.t), v: run.series.map((s) => ids.map((i) => s.stock[i])), max };
  return `<div class="viz" data-chart='${JSON.stringify(data)}'>${svg(w, h, text(L - 36, 18, title, 'strong', 'start') + body + `<path class="cross" d="M0 ${T} V${h - B}" visibility="hidden"/>`, title)}<div class="tip" hidden></div></div>`;
}

/** What each train is doing over the run, from the recorded events. */
export function trainChart(run, stationRole) {
  const w = 900, h = 220, L = 66, R = 12, T = 44;
  const end = run.series.at(-1).t;
  const x = (t) => L + (t / end) * (w - L - R);
  const KIND = {
    depot: ['waiting at a depot', 'idle'],
    empty: ['driving empty', 'c1'],
    provider: ['loading', 'c3'],
    loaded: ['driving loaded', 'c2'],
    requester: ['unloading', 'c4']
  };
  let body = '', lx = L;
  for (const [label, cls] of Object.values(KIND)) {
    body += `<rect x="${lx}" y="10" width="12" height="12" rx="3" class="f-${cls}"/>` + text(lx + 18, 20, label, 'small', 'start');
    lx += 40 + label.length * 7;
  }
  for (let train = 1; train <= 3; train++) {
    const y = T + (train - 1) * 46;
    body += text(L - 10, y + 20, `train ${train}`, 'small', 'end');
    const list = run.events.filter((e) => e.train === train);
    list.forEach((e, i) => {
      const to = list[i + 1]?.t ?? end;
      const kind = e.status === 'moving' ? (e.cargo > 0 ? 'loaded' : 'empty') : stationRole[e.at];
      const [label, cls] = KIND[kind];
      const wd = Math.max(1, x(to) - x(e.t) - 2);
      const place = e.status === 'moving' ? `to ${e.to}` : `at ${e.at}`;
      body += `<rect x="${x(e.t)}" y="${y}" width="${wd}" height="30" rx="4" class="f-${cls} seg"><title>train ${train}: ${label} ${place}, ticks ${e.t} to ${to}${e.cargo ? `, ${e.cargo} items` : ''}</title></rect>`;
      if (e.status !== 'moving' && wd > 16) body += text(x(e.t) + wd / 2, y + 20, e.at, `small strong ${kind === 'depot' ? '' : 'on-fill'}`);
    });
  }
  for (let t = 0; t <= end; t += 1200) body += text(x(t), h - 8, `${t / 60} s`, 'axis');
  return svg(w, h, body, 'Timeline of the three trains: where each waits, loads, drives and unloads during the run');
}

export function costChart() {
  const w = 760, h = 200, L = 250;
  const rows = [
    ['Game running, nothing watched', 0.17, 'idle'],
    ['Reading every entity (benchmark)', 6.1, 'idle'],
    ['Watcher, first version', 4.29, 'idle'],
    ['Watcher as shipped (0.6.0)', 1.82, 'c1']
  ];
  let body = text(20, 18, 'Milliseconds of one game tick, 2.0 demo, headless test machine (a tick has 16.7 ms)', 'strong', 'start');
  rows.forEach(([label, v, cls], i) => {
    const y = 36 + i * 38, wd = (v / 6.5) * (w - L - 80);
    body += text(L - 12, y + 16, label, 'small', 'end') + `<path class="f-${cls}" d="M${L} ${y} h${wd - 4} a4 4 0 0 1 4 4 v14 a4 4 0 0 1 -4 4 h${-(wd - 4)}z"/>` + text(L + wd + 8, y + 16, `${v} ms`, 'small strong', 'start');
  });
  body += `<path class="line s-ink faint" d="M${L} 32 V186"/>`;
  return svg(w, h, body, 'Cost of watching: 0.17 ms with nothing watched, 6.1 ms reading every entity, 4.29 ms first watcher, 1.82 ms shipped watcher');
}
