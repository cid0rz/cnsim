/**
 * Asks Factorio itself what a set of mods defines: `factorio --dump-data` runs the data stages of
 * the mods it is given and writes the whole prototype table. It runs in a folder of its own, with
 * its own configuration, so the player's game, saves, mods and settings are not touched, and it does
 * not matter whether the game is running.
 */
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fitsGame } from './deps.js';
import { GameInstall, ModListing } from './scan.js';
import { openSource } from './source.js';

/** The prototypes the game gave: category (type) → name → prototype. */
export type DataRaw = Record<string, Record<string, any>>;

export class DumpError extends Error {
  constructor(message: string, readonly log: string) {
    super(message);
  }
}

/** Files a data stage can use; pictures and sounds cannot matter to it, and are not copied. */
const TEXT = /\.(lua|json|cfg|txt|csv|md|ini)$/i;

/** Puts one mod in the mods folder of a dump: copied as it is, or as a private copy made for this game. */
function place(mod: ModListing, into: string, game: string, relax: boolean): void {
  const needsCopy = relax && !fitsGame(mod.factorioVersion, game);
  if (!needsCopy && mod.location.endsWith('.zip')) return void fs.copyFileSync(mod.location, path.join(into, path.basename(mod.location)));
  const source = openSource(mod.location);
  if (!source) throw new DumpError(`${mod.name} could not be read.`, '');
  const folder = path.join(into, `${mod.name}_${mod.version}`);
  for (const file of source.files()) {
    if (!TEXT.test(file)) continue;
    const bytes = source.read(file);
    if (!bytes) continue;
    const target = path.join(folder, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (file === 'info.json' && needsCopy) {
      const info = JSON.parse(bytes.toString('utf8').replace(/^﻿/, ''));
      // a private copy that says it is for this game: what the data stage then does is the mod's own business
      info.factorio_version = game.split('.').slice(0, 2).join('.');
      fs.writeFileSync(target, JSON.stringify(info));
    } else fs.writeFileSync(target, bytes);
  }
}

/** The part of a game's own output that says what went wrong. */
export function explain(log: string): string {
  const lines = log.split('\n').map((l) => l.trimEnd());
  const at = lines.findIndex((l) => /^-+ Error -+$/.test(l.trim()) || /\bError\b/.test(l));
  const part = (at >= 0 ? lines.slice(at, at + 14) : lines.slice(-10)).filter((l) => l.trim() && !/^-+$/.test(l.trim()) && !/Goodbye/.test(l));
  // the game says most things twice: once as it happens and once in its summary
  return [...new Set(part.map((l) => l.replace(/^\s*[\d.]+\s+Error [\w.:]+\s+/, '')))].join('\n');
}

export function runDump(game: GameInstall, mods: ModListing[], options: { relax: boolean; timeoutMs?: number } = { relax: false }): Promise<DataRaw> {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cnsim-dump-'));
  const modsDir = path.join(work, 'mods');
  const writeDir = path.join(work, 'write');
  fs.mkdirSync(modsDir);
  fs.mkdirSync(writeDir);
  const cleanUp = () => fs.rmSync(work, { recursive: true, force: true });
  return new Promise<DataRaw>((resolve, reject) => {
    try {
      for (const mod of mods) place(mod, modsDir, game.version, options.relax);
      fs.writeFileSync(path.join(modsDir, 'mod-list.json'), JSON.stringify({ mods: [...game.official.map((name) => ({ name, enabled: true })), ...mods.map((m) => ({ name: m.name, enabled: true }))] }));
      const config = path.join(work, 'config.ini');
      fs.writeFileSync(config, `[path]\nread-data=${game.data}\nwrite-data=${writeDir}\n`);
      execFile(game.binary, ['--config', config, '--mod-directory', modsDir, '--dump-data', '--disable-audio'], { cwd: work, timeout: options.timeoutMs ?? 180000, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
        try {
          const file = path.join(writeDir, 'script-output', 'data-raw-dump.json');
          if (error || !fs.existsSync(file)) throw new DumpError(explain(`${stdout}\n${stderr}`) || 'The game did not write its data.', `${stdout}\n${stderr}`);
          resolve(JSON.parse(fs.readFileSync(file, 'utf8')) as DataRaw);
        } catch (e) {
          reject(e);
        } finally {
          cleanUp();
        }
      });
    } catch (e) {
      cleanUp();
      reject(e);
    }
  });
}

/** A short fingerprint of every prototype, to tell later what a mod added or changed. */
export function fingerprints(data: DataRaw): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const [category, list] of Object.entries(data)) {
    const row: Record<string, string> = (out[category] = {});
    for (const [name, proto] of Object.entries(list)) row[name] = crypto.createHash('sha1').update(JSON.stringify(proto)).digest('base64').slice(0, 12);
  }
  return out;
}
