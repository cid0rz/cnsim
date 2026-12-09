/**
 * What a release is made of, and the checks that keep its parts in step: the mod's info.json and
 * changelog (in the format the Factorio mod portal reads), the app's version and its changelog.
 * Used by `npm run package` and by the tests.
 */
import fs from 'node:fs';
import path from 'node:path';
import { makeZip } from './zip.mjs';

export const ROOT = path.resolve(import.meta.dirname, '..', '..');
export const MOD = path.join(ROOT, 'factorio-mod', 'cnsim-bridge');
const SEPARATOR = '-'.repeat(99);
const CATEGORIES = new Set([
  'Major Features', 'Features', 'Minor Features', 'Graphics', 'Sounds', 'Optimizations', 'Balancing', 'Combat Balancing', 'Circuit Network',
  'Changes', 'Bugfixes', 'Modding', 'Scripting', 'Gui', 'Control', 'Translation', 'Debug', 'Ease of use', 'Info', 'Locale', 'Other'
]);
const VERSION = /^\d+\.\d+\.\d+$/;

export const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
export const appVersion = () => readJson(path.join(ROOT, 'package.json')).version;
export const modInfo = () => readJson(path.join(MOD, 'info.json'));

/** The mod portal's changelog format: [{ version, date, categories: { Features: [...] } }], and what is wrong with it. */
export function parseChangelog(text) {
  const problems = [];
  const versions = [];
  const blocks = text.split(SEPARATOR).map((b) => b.replace(/^\r?\n/, '')).filter((b) => b.trim());
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    const head = /^Version: (\S+)\s*$/.exec(lines[0] ?? '');
    if (!head) {
      problems.push(`changelog.txt: a block does not start with "Version: x.y.z" (${JSON.stringify((lines[0] ?? '').slice(0, 40))})`);
      continue;
    }
    const entry = { version: head[1], date: undefined, categories: {} };
    let category;
    for (const line of lines.slice(1)) {
      if (!line.trim()) continue;
      const date = /^Date: (.+)$/.exec(line);
      const cat = /^ {2}([A-Za-z][A-Za-z ]*):\s*$/.exec(line);
      const item = /^ {4}- (.+)$/.exec(line);
      const more = /^ {6}\S/.test(line);
      if (date) entry.date = date[1].trim();
      else if (cat) {
        category = cat[1];
        entry.categories[category] = [];
        if (!CATEGORIES.has(category)) problems.push(`changelog.txt ${entry.version}: "${category}" is not a category the mod portal knows`);
      } else if (item && category) entry.categories[category].push(item[1]);
      else if (more && category) entry.categories[category].push(line.trim());
      else problems.push(`changelog.txt ${entry.version}: cannot read the line ${JSON.stringify(line.slice(0, 60))}`);
    }
    if (!VERSION.test(entry.version)) problems.push(`changelog.txt: ${entry.version} is not a version like 1.2.3`);
    if (entry.date && !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) problems.push(`changelog.txt ${entry.version}: the date should be YYYY-MM-DD`);
    versions.push(entry);
  }
  return { versions, problems };
}

const newer = (a, b) => {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};

/** What stops the mod being uploaded to the mod portal as it is. Empty when it is ready. */
export function modProblems() {
  const problems = [];
  const info = modInfo();
  if (info.name !== 'cnsim-bridge') problems.push('info.json: the name must stay cnsim-bridge (it is the folder and the name on the portal)');
  if (!VERSION.test(info.version ?? '')) problems.push('info.json: version must look like 1.2.3');
  for (const field of ['title', 'author', 'description']) if (!info[field]) problems.push(`info.json: ${field} is missing`);
  if (!/^\d+\.\d+$/.test(info.factorio_version ?? '')) problems.push('info.json: factorio_version must look like 2.1');
  if (!(info.dependencies ?? []).includes('base')) problems.push('info.json: dependencies must include base');

  const { versions, problems: format } = parseChangelog(fs.readFileSync(path.join(MOD, 'changelog.txt'), 'utf8'));
  problems.push(...format);
  if (!versions.length) problems.push('changelog.txt: no versions');
  else {
    if (versions[0].version !== info.version) problems.push(`changelog.txt starts with ${versions[0].version}, but info.json says ${info.version}`);
    for (let i = 1; i < versions.length; i++) {
      if (VERSION.test(versions[i].version) && VERSION.test(versions[i - 1].version) && newer(versions[i - 1].version, versions[i].version) <= 0) {
        problems.push(`changelog.txt: ${versions[i - 1].version} must come after ${versions[i].version}, newest first`);
      }
    }
    if (!versions[0].date) problems.push(`changelog.txt: ${versions[0].version} has no date`);
  }

  // the portal shows a 144 x 144 picture
  try {
    const png = fs.readFileSync(path.join(MOD, 'thumbnail.png'));
    const size = png.readUInt32BE(16) + 'x' + png.readUInt32BE(20);
    if (png.toString('latin1', 1, 4) !== 'PNG' || size !== '144x144') problems.push(`thumbnail.png must be a 144 x 144 PNG (it is ${size})`);
  } catch {
    problems.push('thumbnail.png is missing');
  }
  for (const file of ['LICENSE', 'control.lua', 'data.lua', 'locale/en/cnsim-bridge.cfg']) {
    if (!fs.existsSync(path.join(MOD, file))) problems.push(`${file} is missing`);
  }
  for (const file of modFiles()) {
    if (!/\.(lua|json|txt|cfg|png)$|(^|\/)LICENSE$/.test(file)) problems.push(`${file} does not belong in a mod`);
  }
  return problems;
}

/** The app version and its changelog (CHANGELOG.md, newest first: "## 1.2.3 - 31/01/2026", dates as dd/mm/yyyy). */
export function appProblems() {
  const problems = [];
  const version = appVersion();
  if (!VERSION.test(version)) problems.push('package.json: version must look like 1.2.3');
  const file = path.join(ROOT, 'CHANGELOG.md');
  if (!fs.existsSync(file)) return [...problems, 'CHANGELOG.md is missing'];
  const headings = [...fs.readFileSync(file, 'utf8').matchAll(/^## (\d+\.\d+\.\d+)(?: - (\d{2}\/\d{2}\/\d{4}))?\s*$/gm)];
  if (!headings.length) problems.push('CHANGELOG.md has no "## x.y.z - date" heading');
  else if (headings[0][1] !== version) problems.push(`CHANGELOG.md starts with ${headings[0][1]}, but package.json says ${version}`);
  else if (!headings[0][2]) problems.push(`CHANGELOG.md: ${version} has no date`);
  // one number for both, released together
  if (modInfo().version !== version) problems.push(`the mod is ${modInfo().version} and the app ${version}: they share one version number`);
  return problems;
}

/** The libraries built into the app, whose licences ask to travel with it. */
export const BUNDLED = ['react', 'react-dom', 'scheduler', 'lucide-react', 'pako'];

/** Their licence texts, one after the other, for THIRD-PARTY-LICENSES.txt. Throws if one cannot be found. */
export function thirdPartyLicences() {
  const parts = ['CNSim is built with these libraries. Each keeps its own licence, given here.\n'];
  for (const name of BUNDLED) {
    const folder = path.join(ROOT, 'node_modules', name);
    const { version, license } = readJson(path.join(folder, 'package.json'));
    const file = fs.readdirSync(folder).find((f) => /^licen[cs]e(\.\w+)?$/i.test(f));
    if (!file) throw new Error(`${name} has no licence file`);
    parts.push(`${'='.repeat(80)}\n${name} ${version} (${license})\n${'='.repeat(80)}\n${fs.readFileSync(path.join(folder, file), 'utf8').trim()}\n`);
  }
  return parts.join('\n');
}

/** The mod's files, as paths below its folder. */
export function modFiles() {
  const out = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (name.name.startsWith('.')) continue;
      const full = path.join(dir, name.name);
      if (name.isDirectory()) walk(full);
      else out.push(path.relative(MOD, full).split(path.sep).join('/'));
    }
  };
  walk(MOD);
  return out;
}

/** The mod as the portal and the game want it: cnsim-bridge_1.2.3.zip holding the folder cnsim-bridge_1.2.3. */
export function modZip() {
  const { name, version } = modInfo();
  const folder = `${name}_${version}`;
  const files = modFiles();
  return {
    name: `${folder}.zip`,
    files,
    data: makeZip(files.map((file) => ({ name: `${folder}/${file}`, data: fs.readFileSync(path.join(MOD, file)) })))
  };
}
