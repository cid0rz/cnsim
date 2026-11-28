#!/usr/bin/env node
/**
 * Copies icons from YOUR OWN Factorio installation into public/factorio/ and writes a manifest.
 * The game's art is copyrighted, so public/factorio/ is git-ignored: nothing is redistributed.
 * The app works without it (it falls back to text badges) and picks the icons up when present.
 *
 *   npm run assets                       # auto-detect (Steam default locations)
 *   npm run assets -- /path/to/factorio  # or set FACTORIO_PATH
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const home = os.homedir();
const candidates = [
  process.argv[2],
  process.env.FACTORIO_PATH,
  `${home}/.steam/steam/steamapps/common/Factorio`,
  `${home}/.local/share/Steam/steamapps/common/Factorio`,
  `${home}/.factorio`,
  '/Applications/factorio.app/Contents',
  'C:/Program Files (x86)/Steam/steamapps/common/Factorio',
  'C:/Program Files/Factorio'
].filter(Boolean);

const root = candidates.find((c) => fs.existsSync(path.join(c, 'data', 'base', 'graphics', 'icons')));
if (!root) {
  console.error('Factorio installation not found. Pass its path or set FACTORIO_PATH.\nTried:\n  ' + candidates.join('\n  '));
  process.exit(1);
}
const out = path.resolve('public', 'factorio');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'icons'), { recursive: true });

const manifest = { signal: {}, item: {}, fluid: {} };
const copy = (src, rel) => {
  fs.mkdirSync(path.dirname(path.join(out, 'icons', rel)), { recursive: true });
  fs.copyFileSync(src, path.join(out, 'icons', rel));
  return `icons/${rel}`;
};

// the base game plus whichever expansion folders are installed
const mods = ['base', 'elevated-rails', 'quality', 'recycler', 'space-age'].filter((m) => fs.existsSync(path.join(root, 'data', m)));
for (const mod of mods) {
  const dir = path.join(root, 'data', mod);
  const icons = path.join(dir, 'graphics', 'icons');
  // items, entities, planets, asteroid chunks and qualities: every top-level icon, named after the file
  const pngs = (folder) => (fs.existsSync(folder) ? fs.readdirSync(folder).filter((f) => f.endsWith('.png')) : []);
  for (const f of pngs(icons)) manifest.item[f.slice(0, -4)] = copy(path.join(icons, f), `${mod}/${f}`);
  for (const f of pngs(path.join(icons, 'fluid'))) manifest.fluid[f.slice(0, -4)] = copy(path.join(icons, 'fluid', f), `${mod}/fluid/${f}`);
  // virtual signals: exact prototype name -> icon file, read from the game's own prototype definitions
  const definitions = path.join(dir, 'prototypes', 'signal.lua');
  if (!fs.existsSync(definitions)) continue;
  let lastName = null;
  for (const line of fs.readFileSync(definitions, 'utf8').split('\n')) {
    const n = line.match(/^\s*name = "([^"]+)"/);
    if (n) lastName = n[1];
    const i = line.match(/icon = "__([a-z-]+)__\/graphics\/icons\/(.+?\.png)"/);
    if (i && lastName) {
      const src = path.join(root, 'data', i[1], 'graphics', 'icons', i[2]);
      if (fs.existsSync(src)) manifest.signal[lastName] = copy(src, `${i[1]}/${i[2]}`);
      lastName = null;
    }
  }
}

fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest));
console.log(
  `Imported from ${root} (${mods.join(', ')})\n  ${Object.keys(manifest.signal).length} signals, ${Object.keys(manifest.item).length} items/entities, ${Object.keys(manifest.fluid).length} fluids -> public/factorio/`
);
