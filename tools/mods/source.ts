/** A mod on disk, as a zip or as a folder: its files can be listed and read the same way. */
import fs from 'node:fs';
import path from 'node:path';
import { listZip, readEntry, ZipEntry } from './zip-lite.js';

export interface ModSource {
  /** Where the mod is, as the user knows it. */
  location: string;
  kind: 'zip' | 'folder';
  /** Paths of every file, relative to the mod's own folder, with forward slashes. */
  files(): string[];
  read(file: string): Buffer | undefined;
  /** Total size of the files, in bytes. */
  size(): number;
}

export function openSource(location: string): ModSource | undefined {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(location);
  } catch {
    return undefined;
  }
  if (stat.isDirectory()) {
    const all: string[] = [];
    const walk = (dir: string, prefix: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) walk(path.join(dir, e.name), `${prefix}${e.name}/`);
        else all.push(`${prefix}${e.name}`);
      }
    };
    walk(location, '');
    return {
      location,
      kind: 'folder',
      files: () => all,
      read: (file) => (all.includes(file) ? fs.readFileSync(path.join(location, file)) : undefined),
      size: () => all.reduce((n, f) => n + fs.statSync(path.join(location, f)).size, 0)
    };
  }
  let entries: ZipEntry[];
  try {
    entries = listZip(location);
  } catch {
    return undefined;
  }
  // a zip holds the mod in one folder, named like the mod and its version
  const roots = new Set(entries.map((e) => e.name.split('/')[0]));
  const root = roots.size === 1 ? `${[...roots][0]}/` : '';
  const files = new Map(entries.filter((e) => !e.name.endsWith('/') && e.name.startsWith(root)).map((e) => [e.name.slice(root.length), e]));
  return {
    location,
    kind: 'zip',
    files: () => [...files.keys()],
    read: (file) => {
      const entry = files.get(file);
      return entry ? readEntry(location, entry) : undefined;
    },
    size: () => [...files.values()].reduce((n, e) => n + e.size, 0)
  };
}
