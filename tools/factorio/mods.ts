import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The player's mods folder, where the tests find the fCPU mod to copy (the originals stay as they are). */
export const MODS_FOLDER = path.join(os.homedir(), '.factorio', 'mods');

/** The newest installed copy of a mod, by file name. */
export function newestMod(name: string): string | undefined {
  return (fs.existsSync(MODS_FOLDER) ? fs.readdirSync(MODS_FOLDER) : [])
    .filter((f) => new RegExp(`^${name}_\\d+\\.\\d+\\.\\d+\\.zip$`).test(f))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .pop();
}

/** The fCPU mod and the library it needs, if both are installed. */
export function fcpuMods(): string[] | undefined {
  const found = [newestMod('fcpu'), newestMod('flib')];
  return found.every(Boolean) ? (found as string[]) : undefined;
}
