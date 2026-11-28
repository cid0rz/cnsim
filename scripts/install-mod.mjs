#!/usr/bin/env node
/**
 * Copies the cnsim-bridge mod into your Factorio mods folder (run again after updating the app).
 *
 *   npm run install-mod                       # the default mods folder for this system
 *   npm run install-mod -- /path/to/mods      # or set FACTORIO_MODS
 *
 * Nothing else is changed: enable the mod in the game, which also adds it to the mod list.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const home = os.homedir();
const candidates = [
  process.argv[2],
  process.env.FACTORIO_MODS,
  `${home}/.factorio/mods`,
  `${home}/.var/app/com.valvesoftware.Steam/.factorio/mods`,
  `${home}/Library/Application Support/factorio/mods`,
  process.env.APPDATA && `${process.env.APPDATA}/Factorio/mods`
].filter(Boolean);

const mods = candidates.find((c) => fs.existsSync(c));
if (!mods) {
  console.error('Factorio mods folder not found. Pass it as an argument or set FACTORIO_MODS.\nTried:\n  ' + candidates.join('\n  '));
  process.exit(1);
}
const source = path.join(import.meta.dirname, '..', 'factorio-mod', 'cnsim-bridge');
const { version } = JSON.parse(fs.readFileSync(path.join(source, 'info.json'), 'utf8'));
// an older copy under either folder naming would shadow the new one
for (const name of fs.readdirSync(mods)) {
  if (name === 'cnsim-bridge' || /^cnsim-bridge_[\d.]+(\.zip)?$/.test(name)) fs.rmSync(path.join(mods, name), { recursive: true });
}
const target = path.join(mods, `cnsim-bridge_${version}`);
fs.cpSync(source, target, { recursive: true });
console.log(`Installed cnsim-bridge ${version} to ${target}
Next:
  1. In Steam, set Factorio's launch options to:  --enable-lua-udp 34200
  2. Start the game and check that "CNSim bridge" is enabled under Mods.`);
