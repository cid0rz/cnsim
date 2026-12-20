/**
 * Builds the two showcase documents: one HTML file each (docs/cts-handbook.html and
 * docs/ctcs-handbook.html), with every picture, clip and listing inside, that opens without a
 * network. The look is the CNSim handbook's.
 *
 *   node docs/showcases/build.mjs          build both from the chapters
 *   node docs/showcases/build.mjs --data   first run the simulator again for the numbers they quote
 *
 * Pictures and clips of the game come from docs/showcases/media (taken by
 * tools/factorio/showcase/shoot.ts, see docs/showcases/README.md). They show Factorio's art, which
 * belongs to Wube Software and may be shown in documentation but is never shipped with the program.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const project = path.join(dir, '../..');
const handbook = path.join(dir, '../handbook');
if (process.argv.includes('--data')) execFileSync('npx', ['vitest', 'run', '--config', 'docs/showcases/capture/vitest.config.mjs'], { cwd: project, stdio: 'inherit' });

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const json = (n) => JSON.parse(fs.readFileSync(`${dir}/data/${n}`, 'utf8'));
const TYPES = { webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png', mp4: 'video/mp4' };
const dataUri = (file) => `data:${TYPES[file.split('.').pop()]};base64,${fs.readFileSync(file).toString('base64')}`;

const DOCS = [
  { id: 'cts', title: 'The Cidorz Train System', sub: 'A depot, providers and requesters written in fCPU assembly, explained program by program and tick by tick, and run in Factorio.', out: 'cts-handbook.html' },
  { id: 'ctcs', title: 'The Cidorz Train Concurrent System', sub: 'Requesters bid for channels at random, providers bid for requests, and the depot sends the trains: an asynchronous train system in fCPU assembly, explained and run in Factorio.', out: 'ctcs-handbook.html' }
];

// ---------------------------------------------------------------- the pieces the chapters ask for

let used;
let missing;
const figure = (body, caption, cls = '') => `<figure class="${cls}">${body}${caption ? `<figcaption>${caption}</figcaption>` : ''}</figure>`;

function picture(doc, name, caption, width) {
  const file = `${dir}/media/${doc}/${name}.webp`;
  if (!fs.existsSync(file)) {
    missing.push(`${doc}/${name}.webp`);
    return `<div class="note">Missing picture: ${name}</div>`;
  }
  used.add(`${doc}/${name}.webp`);
  return figure(`<img class="zoom" src="${dataUri(file)}" alt="${esc(caption)}" loading="lazy"${width ? ` style="max-width:min(100%, ${width}px)"` : ''}>`, caption);
}

function clip(doc, name, caption, width) {
  const file = `${dir}/media/${doc}/${name}.mp4`;
  if (!fs.existsSync(file)) {
    missing.push(`${doc}/${name}.mp4`);
    return `<div class="note">Missing clip: ${name}</div>`;
  }
  used.add(`${doc}/${name}.mp4`);
  return figure(`<video src="${dataUri(file)}" controls loop muted playsinline preload="metadata"${width ? ` style="max-width:min(100%, ${width}px)"` : ''}></video>`, caption);
}

/** An fCPU program as a listing: line numbers, comments, labels and instructions told apart. */
function listing(file, from, to, caption) {
  const text = fs.readFileSync(path.join(project, file), 'utf8').replace(/\n$/, '').split('\n');
  const first = from ?? 1;
  const last = to ?? text.length;
  const body = text
    .slice(first - 1, last)
    .map((raw, i) => {
      const at = raw.search(/[;#]/);
      const code = at >= 0 ? raw.slice(0, at) : raw;
      const comment = at >= 0 ? raw.slice(at) : '';
      let html = esc(code);
      if (/^\s*:/.test(code)) html = `<span class="lab">${html}</span>`;
      else html = html.replace(/^(\s*)([a-z0-9]+)/, '$1<span class="op">$2</span>').replace(/(\[[a-z-]+=[^\]]+\])/g, '<span class="sig">$1</span>');
      return `<span class="ln">${first + i}</span>${html}${comment ? `<span class="cm">${esc(comment)}</span>` : ''}`;
    })
    .join('\n');
  return figure(`<pre class="asm"><code>${body}</code></pre>`, caption ?? `${path.basename(file)}${from ? `, lines ${first} to ${last}` : ''}`, 'listing');
}

/** The signals of a stretch of ticks, one row each, as a chart that takes its colours from the page. */
function timeline(name, from, to, caption, groups) {
  const data = json(`${name}-timeline.json`);
  const rows = data.rows.filter((r) => !groups || groups.includes(r.group));
  const W = 920;
  const left = 250;
  const rowH = 22;
  const top = 26;
  const H = top + rows.length * rowH + 28;
  const x = (t) => left + ((t - from) / (to - from)) * (W - left - 12);
  const COLORS = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)'];
  const colour = new Map();
  rows.forEach((r) => !colour.has(r.group) && colour.set(r.group, COLORS[colour.size % COLORS.length]));
  const step = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000].find((s) => (to - from) / s <= 10) ?? 2000;
  let grid = '';
  for (let t = Math.ceil(from / step) * step; t <= to; t += step) grid += `<line x1="${x(t)}" y1="${top - 6}" x2="${x(t)}" y2="${H - 22}" stroke="var(--grid)"/><text x="${x(t)}" y="${H - 8}" text-anchor="middle" class="small">${t}</text>`;
  let marks = '';
  rows.forEach((r, i) => {
    const y = top + i * rowH;
    marks += `<text x="${left - 8}" y="${y + 14}" text-anchor="end" class="small">${esc(r.label)}</text><line x1="${left}" y1="${y + rowH - 2}" x2="${W - 12}" y2="${y + rowH - 2}" stroke="var(--grid)"/>`;
    for (const [a, b, v] of r.spans) {
      if (b < from || a > to) continue;
      const xa = x(Math.max(a, from));
      const wd = Math.max(2.5, x(Math.min(b, to) + 1) - xa);
      marks += `<rect x="${xa}" y="${y + 3}" width="${wd}" height="${rowH - 8}" rx="2" fill="${colour.get(r.group)}"><title>${esc(r.label)} = ${v}, ticks ${a} to ${b}</title></rect>`;
      if (wd > 20) marks += `<text x="${xa + 3}" y="${y + 15}" class="val">${v}</text>`;
    }
  });
  const body = `<svg class="dg" viewBox="0 0 ${W} ${H}" style="max-width:${W}px;min-width:640px" role="img" aria-label="${esc(caption)}">${grid}${marks}</svg>`;
  return figure(body, caption);
}

/** The lessons of a board, with the checks each makes (and where). */
function lessons(name) {
  return (
    '<ol class="lessons">' +
    json(`${name}-lessons.json`)
      .map((l) => `<li><b>${esc(l.name.replace(/^\d+\.\s*/, ''))}</b><ul>${l.checks.map((c) => `<li><span class="quiet">tick ${c.from === c.to ? c.from : `${c.from} to ${c.to}`}:</span> ${esc(c.note ?? '')}</li>`).join('')}</ul></li>`)
      .join('') +
    '</ol>'
  );
}

function expand(doc, html) {
  return html
    .replace(/\{\{code ([^}|]+?)(?:\s*\|\s*(\d+)-(\d+))?(?:\s*\|\s*([^}]*))?\}\}/g, (_, f, a, b, c) => listing(f.trim(), a && Number(a), b && Number(b), c))
    .replace(/\{\{pic ([^}|]+?)\s*\|\s*([^}]*)\}\}/g, (_, n, c) => picture(doc, n.trim(), c))
    .replace(/\{\{clip ([^}|]+?)\s*\|\s*([^}]*)\}\}/g, (_, n, c) => clip(doc, n.trim(), c))
    .replace(/\{\{timeline ([^}|]+?)\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s*([^}|]*)(?:\|\s*([^}]*))?\}\}/g, (_, n, a, b, c, g) => timeline(n.trim(), Number(a), Number(b), c.trim(), g ? g.split(',').map((s) => s.trim()) : undefined))
    .replace(/\{\{lessons ([^}]+?)\}\}/g, (_, n) => lessons(n.trim()));
}

// ---------------------------------------------------------------- one document

const slug = (s) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const scrolling = (html) => html.replace(/(?<!<div class="wide">)<table/g, '<div class="wide"><table').replace(/<\/table>(?!<\/div>)/g, '</table></div>');
const css = fs.readFileSync(`${handbook}/page.css`, 'utf8') + fs.readFileSync(`${dir}/extra.css`, 'utf8');
const js = fs.readFileSync(`${handbook}/page.js`, 'utf8');
const two = (n) => String(n).padStart(2, '0');
const now = new Date();
const today = `${two(now.getDate())}/${two(now.getMonth() + 1)}/${now.getFullYear()}`;

for (const doc of DOCS) {
  used = new Set();
  missing = [];
  const toc = [];
  const ids = new Set();
  let chapter = 0;
  const raw = fs
    .readdirSync(`${dir}/chapters/${doc.id}`)
    .filter((f) => f.endsWith('.html'))
    .sort()
    .map((f) => expand(doc.id, fs.readFileSync(`${dir}/chapters/${doc.id}/${f}`, 'utf8')))
    .join('\n');
  const body = scrolling(raw).replace(/<(h2|h3)>([\s\S]*?)<\/\1>/g, (all, tag, title) => {
    let id = slug(title);
    while (ids.has(id)) id += '-2';
    ids.add(id);
    if (tag === 'h2') {
      chapter++;
      toc.push({ level: 2, id, title: `${chapter}. ${title}` });
      return `<h2 id="${id}"><span class="n">${chapter}</span>${title}</h2>`;
    }
    return `<h3 id="${id}">${title}</h3>`;
  });
  for (const [, own] of body.matchAll(/ id="([^"]+)"/g)) ids.add(own);
  for (const [, target] of body.matchAll(/href="#([^"]+)"/g)) if (!ids.has(target)) throw new Error(`${doc.id}: no section #${target}`);
  const nav = toc.map((t) => `<a class="l${t.level}" href="#${t.id}">${t.title}</a>`).join('');
  const hero = fs.existsSync(`${dir}/media/${doc.id}/overview.webp`) ? (used.add(`${doc.id}/overview.webp`), figure(`<img class="zoom" src="${dataUri(`${dir}/media/${doc.id}/overview.webp`)}" alt="The ${doc.id.toUpperCase()} demo in Factorio" style="max-width:min(100%, 560px)">`, `The ${doc.id.toUpperCase()} demo in Factorio: the loop of track, with every station on it.`)) : '';
  const version = JSON.parse(fs.readFileSync(`${project}/factorio-mod/cnsim-bridge/info.json`, 'utf8')).version;
  const page = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(doc.title)}</title><style>
${css}</style></head>
<body>
<button id="menu" type="button" aria-label="Contents">☰ Contents</button>
<nav id="toc"><a class="home" href="#top">${esc(doc.title)}</a>${nav}<button id="theme" type="button">Light / dark</button></nav>
<main id="top">
<header class="cover"><p class="eyebrow">An fCPU showcase for Factorio 2.x, by cid0rz, in CNSim</p><h1>${esc(doc.title)}</h1>
<p class="lead">${esc(doc.sub)}</p>
<p class="meta">version 2 · ${today} · checked in Factorio 2.1.24 with the fCPU mod 0.5.1 · CNSim ${version}</p>${hero}</header>
${body}
<footer>CNSim is an unofficial fan project, not affiliated with Wube Software. The programs are cid0rz's (MIT licence) and are shown with his permission and credit; CNSim's own work is under the MIT licence too. Factorio, its names, art and data belong to Wube Software Ltd.; the pictures and clips here that show the game contain that art. The fCPU mod is by KonStg and Krul and is not part of this repository.</footer>
</main>
<div id="light" hidden><img alt=""><button type="button" aria-label="Close">✕</button></div>
<script>
${js}</script>
</body></html>
`;
  const out = `${project}/docs/${doc.out}`;
  fs.writeFileSync(out, page);
  console.log(`${path.relative(project, out)}: ${(page.length / 1048576).toFixed(1)} MB, ${toc.length} sections, ${used.size} pictures and clips`);
  if (missing.length) console.log('  missing:', missing.join(', '));
}
