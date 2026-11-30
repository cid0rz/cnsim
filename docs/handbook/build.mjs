/**
 * Builds the handbook: one HTML file with every picture and clip inside, that opens without a
 * network.
 *
 *   node docs/handbook/build.mjs          build docs/cnsim-handbook.html from the chapters
 *   node docs/handbook/build.mjs --data   first run the simulator again for the numbers it quotes
 *   node docs/handbook/build.mjs --game-pictures
 *                                         build a private copy that includes pictures of your game
 *
 * Pictures come from docs/handbook/img (see capture/): the app, without the game's art, so that they
 * can be published. Pictures of a real game show Factorio's art, which belongs to Wube Software.
 * They go into the private copy only (all of it under docs/private/, which git ignores), taken from Factorio's
 * script-output once capture-in-game-2.txt has been run there.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as dg from './diagrams.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const project = path.join(dir, '../..');
const PRIVATE = process.argv.includes('--game-pictures');
const OUT = path.join(project, PRIVATE ? 'docs/private/cnsim-handbook.html' : 'docs/cnsim-handbook.html');

if (process.argv.includes('--data')) execFileSync('npx', ['vitest', 'run', '--config', 'docs/handbook/capture/vitest.config.mjs'], { cwd: project, stdio: 'inherit' });

const json = (n) => JSON.parse(fs.readFileSync(`${dir}/data/${n}`, 'utf8'));
const parts = json('parts.json');
const run = json('run.json');
const ticks = json('first-cycles.json');
const lessons = json('lessons.json');
const catalog = json('catalog.json');

// the command to paste into the game, as one line
const command = '/sc ' + fs.readFileSync(`${dir}/capture/ingame.lua`, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean).join(' ');
fs.writeFileSync(`${dir}/capture-in-game-2.txt`, command + '\n');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const used = new Set();
const missing = [];

// ---------------------------------------------------------------- pictures

const TYPES = { webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png', mp4: 'video/mp4' };
const dataUri = (file) => `data:${TYPES[file.split('.').pop()]};base64,${fs.readFileSync(file).toString('base64')}`;

/** Width and height of a WebP (the forms Chromium writes). */
function size(file) {
  const b = fs.readFileSync(file);
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (kind === 'VP8L') {
    const n = b.readUInt32LE(21);
    return [(n & 0x3fff) + 1, ((n >> 14) & 0x3fff) + 1];
  }
  if (kind === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  return [0, 0];
}

function picture(name, alt, width) {
  const file = `${dir}/img/${name}.webp`;
  if (!fs.existsSync(file)) {
    missing.push(name);
    return `<div class="note">Missing picture: ${name}</div>`;
  }
  used.add(`${name}.webp`);
  const [w, h] = size(file);
  return `<img class="zoom" src="${dataUri(file)}" alt="${esc(alt)}" width="${w}" height="${h}"${width ? ` style="max-width:min(100%, ${width}px)"` : ''} loading="lazy">`;
}

const figure = (body, caption, cls = '') => `<figure class="${cls}">${body}${caption ? `<figcaption>${caption}</figcaption>` : ''}</figure>`;

function video(file, caption, width) {
  if (!fs.existsSync(file)) {
    missing.push(path.basename(file));
    return `<div class="note">Missing clip: ${path.basename(file)}</div>`;
  }
  used.add(path.basename(file));
  return figure(`<video src="${dataUri(file)}" controls loop muted playsinline preload="metadata"${width ? ` style="max-width:min(100%, ${width}px)"` : ''}></video>`, caption);
}

/** A picture with numbered marks; `list` is "label: text" lines, in the order of the numbers. */
function marked(name, caption, list) {
  const boxes = JSON.parse(fs.readFileSync(`${dir}/img/${name}.json`, 'utf8'));
  const items = list.map((line) => {
    const at = line.indexOf(':');
    return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
  });
  const pins = items
    .map(([label], i) => {
      const m = boxes.find((b) => b.label === label);
      if (!m) throw new Error(`${name}: no mark "${label}"`);
      const pct = (v) => `${(Math.max(0, Math.min(1, v)) * 100).toFixed(2)}%`;
      return `<span class="area" style="left:${pct(m.x)};top:${pct(m.y)};width:${pct(Math.min(m.w, 1 - m.x))};height:${pct(Math.min(m.h, 1 - m.y))}"><b>${i + 1}</b></span>`;
    })
    .join('');
  return figure(`<div class="marked">${picture(name, caption)}${pins}</div>`, caption) + `<ol class="legend">${items.map(([, t]) => `<li>${t}</li>`).join('')}</ol>`;
}

// ---------------------------------------------------------------- tables from the simulator

const SIGNAL = { hourglass: 'hourglass', 'left-parenthesis': 'left parenthesis', 'right-parenthesis': 'right parenthesis' };
const signalName = (s) => (/^[A-Z0-9]$/.test(s) ? `<b>${s}</b>` : (SIGNAL[s] ?? s.replace(/-/g, ' ')));
const num = (n) => n.toLocaleString('en-US').replace(/,/g, ' ');

function values(map) {
  const list = Object.entries(map ?? {});
  if (!list.length) return '<span class="quiet">nothing</span>';
  const shown = list.slice(0, 6).map(([k, v]) => `<span class="sig">${signalName(k)} ${num(v)}</span>`);
  if (list.length > 6) shown.push(`<span class="quiet">+${list.length - 6} more</span>`);
  return shown.join(' ');
}

const ROW_TICK = { tables: 10, clock: 70, poll: 69, 'offer board': 69, 'demand board': 133, 'choose the item': 141, 'find the stations': 143, amount: 144, order: 146 };
/** What an entity puts out at a tick; if nothing just then, the first thing it ever puts out. */
function output(id, tick) {
  if (ticks[tick].out[id]) return values(ticks[tick].out[id]);
  const first = ticks.find((t) => t.out[id]);
  return first ? `${values(first.out[id])} <span class="quiet">at tick ${first.t}</span>` : '<span class="quiet">nothing in the first two cycles</span>';
}

function row(stage) {
  const tick = ROW_TICK[stage];
  const slug = stage.replaceAll(' ', '-');
  const pieces = fs.readdirSync(`${dir}/img`).filter((f) => new RegExp(`^row-${slug}-\\d+\\.webp$`).test(f)).sort();
  const pictures = pieces.map((f) => picture(f.replace('.webp', ''), `Row "${stage}" at tick ${tick}`)).join('');
  const body = parts.stages[stage].entities
    .map((e) => `<tr><th scope="row">${esc(e.title)}</th><td>${esc(e.text)}<code class="rule">${esc(e.summary)}</code></td><td>${output(e.id, tick)}</td></tr>`)
    .join('');
  return (
    figure(`<div class="strip">${pictures}</div>`, `The row on the board at tick ${tick}, left to right. Click a piece to enlarge it.`) +
    `<div class="wide"><table class="parts"><thead><tr><th>Combinator</th><th>What it does, and its settings</th><th>Output at tick ${tick}, or as noted</th></tr></thead><tbody>${body}</tbody></table></div>`
  );
}

/** A station's combinators with what they put out at the given tick of the first cycles. */
function station(id, tick) {
  const body = parts.stations[id].entities
    .filter((e) => e.kind !== 'radar' && e.name !== 'radar')
    .map((e) => `<tr><th scope="row">${esc(e.title.replace(/^(Depot )?\w: /, ''))}</th><td>${esc(e.text)}<code class="rule">${esc(e.summary)}</code></td>${tick === undefined ? '' : `<td>${output(e.id, tick)}</td>`}</tr>`)
    .join('');
  return `<details><summary>Every part of this station, with its settings</summary><div class="wide"><table class="parts"><thead><tr><th>Part</th><th>What it does, and its settings</th>${tick === undefined ? '' : `<th>Output at tick ${tick}, or as noted</th>`}</tr></thead><tbody>${body}</tbody></table></div></details>`;
}

const table = (head, rows) => `<div class="wide"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

const tables = {
  examples: () => table(['Example', 'What it shows', 'Entities'], catalog.examples.map((e) => [`<b>${esc(e.title)}</b>`, esc(e.description), e.entities])),
  levels: () => table(['#', 'Level', 'Difficulty', 'Goal'], catalog.levels.map((l, i) => [i + 1, `<b>${esc(l.title)}</b>`, l.difficulty, esc(l.objective)])),
  entities: () => table(['Group in the catalogue', 'Entities', 'Have wire pins', 'Simulated beyond their wires'], catalog.entities.filter((g) => g.total).map((g) => [g.label, g.total, g.wired, g.simulated])),
  palette: () => table(['Toolbar', 'Key'], catalog.palette.map((p) => [p.label, p.hotkey ? `<kbd>${p.hotkey}</kbd>` : ''])),
  orders: () => table(['Tick', 'Time', 'Provider', 'Requester', 'Amount', 'Depot bit'], run.orders.map((o) => [num(o.t), `${(o.t / 60).toFixed(0)} s`, o.from, o.to, o.amount, o.depot])),
  trips: () => {
    const rows = run.events.filter((e) => e.train && e.t > 1).map((e) => [num(e.t), `train ${e.train}`, e.status === 'moving' ? `leaves ${e.from} for ${e.to}` : `arrives at ${e.at}`, e.cargo || '']);
    return `<details><summary>Every departure and arrival of the run (${rows.length})</summary>${table(['Tick', 'Train', 'Event', 'Items aboard'], rows)}</details>`;
  },
  counts: () => {
    const names = { 'decider-combinator': 'Decider combinators', 'arithmetic-combinator': 'Arithmetic combinators', 'selector-combinator': 'Selector combinators', 'constant-combinator': 'Constant combinators', 'small-lamp': 'Lamps', 'display-panel': 'Signs (display panels)', radar: 'Radars', 'train-stop': 'Train stops', 'fast-inserter': 'Inserters', 'steel-chest': 'Chests', locomotive: 'Locomotives', 'cargo-wagon': 'Cargo wagons', substation: 'Substations', 'medium-electric-pole': 'Wire poles' };
    return table(['Part', 'Count'], Object.entries(names).map(([k, v]) => [v, parts.counts[k] ?? 0]));
  }
};

/** A lesson: what it injects, what it checks, and how the checks came out. */
function lesson(n) {
  const l = lessons[n - 1];
  const item = (s) => signalName(s.name.replace(/^signal-/, ''));
  const stimuli = l.stimuli.map((s) => `<li>⚡ ${s.signals.map((x) => `${item(x.signal)} ${x.count}`).join(', ')} from tick ${s.schedule.from}${s.schedule.to !== undefined ? ` to ${s.schedule.to}` : ' on'}: ${esc(s.note)}</li>`).join('');
  const checks = l.checks
    .map((c) => {
      const ok = l.result.results.find((r) => r.checkId === c.id)?.passed;
      return `<tr><td>${c.from}${c.to !== undefined && c.to !== c.from ? `–${c.to}` : ''}</td><td>${item(c.signal)} ${esc(c.comparator)} ${c.value}</td><td>${esc(c.note)}</td><td class="${ok ? 'ok' : 'bad'}">${ok ? '✓ passes' : '✗ fails'}</td></tr>`;
    })
    .join('');
  return `${stimuli ? `<ul class="stimuli">${stimuli}</ul>` : ''}<div class="wide"><table><thead><tr><th>Ticks</th><th>Check</th><th>Why</th><th>In this build</th></tr></thead><tbody>${checks}</tbody></table></div>`;
}

// ---------------------------------------------------------------- pictures from the game

/** Where the private copy keeps what it took from your game: nothing here is ever committed. */
const GAME = path.join(project, 'docs/private/ingame');

function fromGame() {
  const from = process.env.CNSIM_CAPTURE ?? path.join(os.homedir(), '.factorio/script-output/cnsim-dispatcher2');
  const kept = GAME;
  if (fs.existsSync(`${from}/overview.jpg`)) {
    fs.mkdirSync(kept, { recursive: true });
    for (const n of ['overview', 'dispatcher', 'provider', 'requester', 'depots']) {
      if (fs.existsSync(`${from}/${n}.jpg`)) execFileSync('magick', [`${from}/${n}.jpg`, '-resize', '1800x1800>', '-quality', '82', `${kept}/${n}.webp`]);
    }
    // the frames of the loading clip are taken while a train stands at provider A
    // delivery: a frame a second of play, shown ten a second; the visit: a frame every ten ticks, so
    // six a second is the speed of the game
    for (const [n, frames, fps] of [['delivery', 'delivery', 10], ['loading', 'visit', 6]]) {
      if (!fs.existsSync(`${from}/${frames}-0000.jpg`)) continue;
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(fps), '-i', `${from}/${frames}-%04d.jpg`, '-vf', "scale='min(960,iw)':-2", '-c:v', 'libx264', '-preset', 'slow', '-crf', '31', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', `${kept}/${n}.mp4`]);
    }
  }
  return fs.existsSync(`${kept}/overview.webp`) ? kept : undefined;
}

function ingame(what) {
  if (!PRIVATE) return '';
  // a screen recording made by hand goes into the same folder
  const kept = fromGame() ?? GAME;
  const CAPTIONS = {
    overview: 'The demo in Factorio, 20 seconds after the capture started: trains are at the providers',
    dispatcher: 'The dispatcher in Factorio',
    provider: 'Provider A in Factorio while a train loads',
    requester: 'Requester W in Factorio while a train unloads',
    depots: 'The depots and the dump in Factorio',
    delivery: 'Clip from the game: a whole delivery with real trains, one second of play in each tenth of a second',
    loading: 'Clip from the game, at normal speed: a train arrives at provider A, loads and leaves',
    follow: 'Screen recording: sending the board from CNSim, placing it in Factorio and watching it follow'
  };
  const file = `${kept}/${what}.${['delivery', 'loading', 'follow'].includes(what) ? 'mp4' : 'webp'}`;
  if (!fs.existsSync(file)) {
    if (what !== 'overview') return '';
    return `<div class="note pending"><b>Pictures from a real game are not in this copy yet.</b> They are taken by one console command, described in <a href="#capture-the-game-pictures">Capture the game pictures</a>; building the handbook again then places them in this chapter. Everything else on these pages comes from CNSim, and the live view from a headless Factorio.</div>`;
  }
  if (file.endsWith('.mp4')) return video(file, CAPTIONS[what], what === 'delivery' ? 600 : undefined);
  return figure(`<img class="zoom" src="${dataUri(file)}" alt="${CAPTIONS[what]}"${what === 'overview' ? ' style="max-width:min(100%, 620px)"' : ''} loading="lazy">`, CAPTIONS[what]);
}

// ---------------------------------------------------------------- chapters

const DRAWINGS = ['architecture', 'networks', 'tick', 'history', 'liveSequence', 'systemMap', 'cycle', 'pollSlot', 'entryBits', 'depotBits', 'stationStates', 'schedule', 'placings', 'costChart'];

/** {{kind argument | caption}} and the lines after it, up to the closing braces. */
function expand(html) {
  return html.replace(/\{\{([a-z]+)\s*([\s\S]*?)\}\}/g, (all, kind, rest) => {
    const [head, ...list] = rest.split('\n').map((l) => l.trim());
    const bar = head.indexOf('|');
    const arg = (bar < 0 ? head : head.slice(0, bar)).trim();
    const caption = bar < 0 ? '' : head.slice(bar + 1).trim();
    const [name, width] = arg.split(/\s+(?=\d+$)/);
    switch (kind) {
      case 'shot':
        return figure(picture(name, caption, width), caption);
      case 'marked':
        return marked(name, caption, list.filter(Boolean));
      case 'video':
        return video(`${dir}/img/${name}.mp4`, caption, width);
      case 'diagram':
        if (!DRAWINGS.includes(name)) throw new Error(`no drawing ${name}`);
        return figure(`<div class="wide">${dg[name]()}</div>`, caption, 'drawing');
      case 'chart': {
        const roles = Object.fromEntries(Object.entries(parts.stations).map(([k, v]) => [k, v.role]));
        const body =
          name === 'requesters'
            ? dg.stockChart(run, ['W', 'X', 'Y', 'Z'], ['W iron', 'X copper', 'Y steel', 'Z gears'], 'Items in the requesters’ chests')
            : name === 'providers'
              ? dg.stockChart(run, ['A', 'B', 'C', 'D'], ['A iron', 'B copper', 'C steel', 'D gears'], 'Items left in the providers’ chests')
              : dg.trainChart(run, roles);
        return figure(`<div class="wide">${body}</div>`, caption, 'drawing');
      }
      case 'row':
        return row(arg);
      case 'station': {
        const [id, tick] = arg.split(/\s+/);
        return station(id, tick === undefined ? undefined : Number(tick));
      }
      case 'table':
        return tables[arg]();
      case 'lesson':
        return lesson(Number(arg));
      case 'ingame':
        return ingame(arg);
      case 'command':
        return `<div class="command"><button type="button" data-copy="capture">Copy</button><pre id="capture">${esc(command)}</pre></div>`;
      default:
        throw new Error(`unknown block {{${kind}}}`);
    }
  });
}

const slug = (s) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** Every table scrolls by itself where the page is too narrow for it. */
const scrolling = (html) => html.replace(/(?<!<div class="wide">)<table/g, '<div class="wide"><table').replace(/<\/table>(?!<\/div>)/g, '</table></div>');
const toc = [];
const ids = new Set();
let part = 0;
let chapter = 0;
const body = scrolling(
  fs
    .readdirSync(`${dir}/chapters`)
    .filter((f) => f.endsWith('.html'))
    .sort()
    .map((f) => expand(fs.readFileSync(`${dir}/chapters/${f}`, 'utf8')))
    .join('\n')
)
  .replace(/<(h1|h2|h3)( class="part")?>([\s\S]*?)<\/\1>/g, (all, tag, isPart, title) => {
    if (tag === 'h1' && !isPart) return all;
    let id = slug(title);
    while (ids.has(id)) id += '-2';
    ids.add(id);
    if (isPart) {
      part++;
      toc.push({ level: 1, id, title });
      return `<h1 class="part" id="${id}"><small>Part ${['I', 'II', 'III'][part - 1]}</small>${title}</h1>`;
    }
    if (tag === 'h2') {
      chapter++;
      toc.push({ level: 2, id, title: `${chapter}. ${title}` });
      return `<h2 id="${id}"><span class="n">${chapter}</span>${title}</h2>`;
    }
    return `<h3 id="${id}">${title}</h3>`;
  });

// every link inside the page must lead somewhere
for (const [, target] of body.matchAll(/href="#([^"]+)"/g)) if (!ids.has(target)) throw new Error(`no section #${target}`);

const nav = toc.map((t) => `<a class="l${t.level}" href="#${t.id}">${t.title}</a>`).join('');
const css = fs.readFileSync(`${dir}/page.css`, 'utf8');
const js = fs.readFileSync(`${dir}/page.js`, 'utf8');
const hero = picture('hero', 'CNSim running the rail dispatcher demo');
const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const version = JSON.parse(fs.readFileSync(`${project}/factorio-mod/cnsim-bridge/info.json`, 'utf8')).version;

const page = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>CNSim handbook</title><style>
${css}</style></head>
<body>
<button id="menu" type="button" aria-label="Contents">☰ Contents</button>
<nav id="toc"><a class="home" href="#top">CNSim handbook</a>${nav}<button id="theme" type="button">Light / dark</button></nav>
<main id="top">
<header class="cover"><p class="eyebrow">Factorio 2.x circuit network simulator</p><h1>CNSim handbook</h1>
<p class="lead">What the simulator does, how it is built, and a train logistics system explained tick by tick.</p>
<p class="meta">${today} · checked against Factorio 2.1.24 with Space Age · bridge mod ${version}</p>${figure(hero, 'CNSim with the rail dispatcher 2.0 demo: three trains on their way, probes plotting below')}</header>
${body}
<footer>CNSim is an unofficial fan project, not affiliated with Wube Software. MIT licence for CNSim's own work. Factorio, its names, art and data belong to Wube Software Ltd.; ${
  PRIVATE ? '<b>this private copy has pictures with their art in it: do not publish it.</b>' : 'the pictures here show CNSim with text badges in place of the game’s icons.'
}</footer>
</main>
<div id="light" hidden><img alt=""><button type="button" aria-label="Close">✕</button></div>
<script>
${js}</script>
</body></html>
`;
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, page);
console.log(`${path.relative(project, OUT)}: ${(page.length / 1048576).toFixed(1)} MB, ${toc.length} sections, ${used.size} pictures and clips`);
if (missing.length) console.log('missing:', missing.join(', '));
const unused = fs.readdirSync(`${dir}/img`).filter((f) => /\.(webp|mp4)$/.test(f) && !used.has(f));
if (unused.length) console.log('not used:', unused.join(', '));
