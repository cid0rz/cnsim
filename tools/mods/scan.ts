/**
 * Finds the game and its mods folder on this computer, and lists what is installed. Reading is all
 * it does: mods are never changed, moved or installed from here.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Installed, OFFICIAL } from './deps.js';
import { installCandidates } from '../factorio/assets.js';
import { openSource } from './source.js';

export interface GameInstall {
  root: string;
  binary: string;
  /** The game's own data folder (base, space-age...). */
  data: string;
  version: string;
  /** Official mods present in the data folder, which a game loads on its own. */
  official: string[];
}

/** The mods folders to look in, after `FACTORIO_MODS` and the configured one. */
export function modsFolderCandidates(env: NodeJS.ProcessEnv = process.env, home = os.homedir(), configured?: string): string[] {
  return [
    env.FACTORIO_MODS,
    configured,
    `${home}/.factorio/mods`,
    `${home}/.var/app/com.valvesoftware.Steam/.factorio/mods`,
    `${home}/Library/Application Support/factorio/mods`,
    env.APPDATA && `${env.APPDATA}/Factorio/mods`
  ].filter((p): p is string => !!p);
}

export function findModsFolder(env: NodeJS.ProcessEnv = process.env, home = os.homedir(), configured?: string): string | undefined {
  return modsFolderCandidates(env, home, configured).find((p) => fs.existsSync(p));
}

/** The installed game: where it is, which version, and which official expansions it has. */
export function findGame(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): GameInstall | undefined {
  const binaries = ['bin/x64/factorio', 'bin/x64/factorio.exe', 'MacOS/factorio'];
  for (const root of installCandidates(env, home)) {
    const binary = binaries.map((b) => path.join(root, b)).find((b) => fs.existsSync(b));
    if (!binary) continue;
    const data = fs.existsSync(path.join(root, 'data')) ? path.join(root, 'data') : path.join(root, 'Resources', 'data');
    try {
      const info = JSON.parse(fs.readFileSync(path.join(data, 'base', 'info.json'), 'utf8'));
      return { root, binary, data, version: String(info.version), official: OFFICIAL.filter((m) => m !== 'core' && fs.existsSync(path.join(data, m, 'info.json'))) };
    } catch {
      /* not a usable install: look further */
    }
  }
  return undefined;
}

export interface ModListing extends Installed {
  title: string;
  author: string;
  description: string;
  /** Where its zip or folder is. */
  location: string;
  /** Switched on in the game's own mod list. */
  enabled: boolean;
  hasData: boolean;
  /** It has a control script: it does things while the game runs, which a data dump cannot show. */
  hasControl: boolean;
  /** Bytes on disk, the files together. */
  size: number;
}

/** Every mod in the folder, the newest version of each first. */
export function listInstalled(folder: string): ModListing[] {
  let enabled = new Map<string, boolean>();
  try {
    const list = JSON.parse(fs.readFileSync(path.join(folder, 'mod-list.json'), 'utf8'));
    enabled = new Map((list.mods as { name: string; enabled: boolean }[]).map((m) => [m.name, m.enabled]));
  } catch {
    /* no list: nothing is known to be enabled */
  }
  const out: ModListing[] = [];
  for (const entry of fs.readdirSync(folder)) {
    if (entry === 'mod-list.json' || entry.startsWith('.')) continue;
    const location = path.join(folder, entry);
    const source = openSource(location);
    const info = source && readInfo(source.read('info.json'));
    if (!source || !info) continue;
    const files = source.files();
    out.push({
      name: info.name,
      version: info.version,
      factorioVersion: info.factorio_version,
      dependencies: Array.isArray(info.dependencies) ? info.dependencies.map(String) : ['base'],
      title: String(info.title ?? info.name),
      author: String(info.author ?? ''),
      description: String(info.description ?? '').slice(0, 600),
      location,
      enabled: enabled.get(info.name) ?? false,
      hasData: files.some((f) => /^data(-updates|-final-fixes)?\.lua$/.test(f)),
      hasControl: files.includes('control.lua'),
      size: source.size()
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || b.version.localeCompare(a.version, undefined, { numeric: true }));
}

function readInfo(bytes: Buffer | undefined): Record<string, any> | undefined {
  if (!bytes) return undefined;
  try {
    const info = JSON.parse(bytes.toString('utf8').replace(/^﻿/, ''));
    return typeof info?.name === 'string' && typeof info?.version === 'string' ? info : undefined;
  } catch {
    return undefined;
  }
}

/** The installed mods as the planner wants them: all the versions of each name. */
export function byName(list: ModListing[]): Map<string, ModListing[]> {
  const map = new Map<string, ModListing[]>();
  for (const m of list) map.set(m.name, [...(map.get(m.name) ?? []), m]);
  return map;
}
