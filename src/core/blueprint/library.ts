/**
 * The app's own blueprint library: blueprints, books and planners kept in the browser, the way the
 * game keeps its library. Factorio's library file cannot be read (its format is private), so things
 * get here from the game (a held blueprint or book sent with Ctrl+Alt+V), from a pasted string, from
 * the board or from the workbench.
 */
import type { Store } from '../board-store.js';
import { listNodes, NodeKind, openDocument } from './workbench/document.js';

export const LIBRARY_KEY = 'cnsim.library.v1';
/** Where a library that cannot be read is put aside, so that it is not written over. */
export const DAMAGED_LIBRARY_KEY = 'cnsim.library.damaged';

export type LibrarySource = 'game' | 'paste' | 'board' | 'workbench';

export interface LibraryEntry {
  id: string;
  label: string;
  kind: NodeKind;
  /** The blueprint string, exactly as it was given. */
  text: string;
  /** Blueprints inside, books counted through. */
  blueprints: number;
  addedAt: number;
  from: LibrarySource;
}

export class LibraryFullError extends Error {
  constructor() {
    super('The browser will not store more: remove something from the library first.');
  }
}

const isEntry = (e: any): e is LibraryEntry =>
  !!e && typeof e.id === 'string' && typeof e.text === 'string' && typeof e.label === 'string' && typeof e.kind === 'string' && typeof e.addedAt === 'number';

function parse(raw: string | null): { entries: LibraryEntry[]; damaged: boolean } {
  if (raw === null) return { entries: [], damaged: false };
  try {
    const list = JSON.parse(raw);
    if (Array.isArray(list)) {
      const entries = list.filter(isEntry);
      return { entries, damaged: entries.length !== list.length };
    }
  } catch {
    /* damaged */
  }
  return { entries: [], damaged: true };
}

const read = (store: Store): string | null => {
  try {
    return store.getItem(LIBRARY_KEY);
  } catch {
    return null;
  }
};

/** In the order they are shown: the newest first. */
export function listLibrary(store: Store): LibraryEntry[] {
  return parse(read(store)).entries;
}

function write(store: Store, entries: LibraryEntry[]): void {
  const raw = read(store);
  try {
    if (parse(raw).damaged) store.setItem(DAMAGED_LIBRARY_KEY, raw!);
    store.setItem(LIBRARY_KEY, JSON.stringify(entries));
  } catch {
    throw new LibraryFullError();
  }
}

/** What the library shows for a blueprint string; throws when it is not a blueprint, a book or a planner. */
export function describe(text: string): Pick<LibraryEntry, 'label' | 'kind' | 'blueprints'> {
  const nodes = listNodes(openDocument(text));
  const top = nodes[0];
  return { label: top.label, kind: top.kind, blueprints: nodes.filter((n) => n.kind === 'blueprint').length };
}

let counter = 0;
const newId = (now: number) => `${now.toString(36)}-${(counter++).toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/**
 * Adds a blueprint string at the top. The same string a second time is not added again: the entry
 * already there moves to the top. Throws on a string that is not a blueprint, or when the browser
 * will not store it.
 */
export function addToLibrary(store: Store, text: string, from: LibrarySource, now: number): { entry: LibraryEntry; existed: boolean } {
  const clean = text.trim();
  const entries = listLibrary(store);
  const same = entries.find((e) => e.text === clean);
  if (same) {
    write(store, [same, ...entries.filter((e) => e !== same)]);
    return { entry: same, existed: true };
  }
  const entry: LibraryEntry = { id: newId(now), ...describe(clean), text: clean, addedAt: now, from };
  write(store, [entry, ...entries]);
  return { entry, existed: false };
}

/** Puts a changed version in the place of an entry; throws when it is gone or the text is not a blueprint. */
export function replaceInLibrary(store: Store, id: string, text: string): LibraryEntry {
  const clean = text.trim();
  const entries = listLibrary(store);
  const at = entries.findIndex((e) => e.id === id);
  if (at < 0) throw new Error('It is no longer in the library.');
  const entry: LibraryEntry = { ...entries[at], ...describe(clean), text: clean };
  write(store, entries.map((e, i) => (i === at ? entry : e)));
  return entry;
}

export function removeFromLibrary(store: Store, id: string): void {
  write(
    store,
    listLibrary(store).filter((e) => e.id !== id)
  );
}

/** Moves an entry one place up (-1) or down (1). */
export function moveInLibrary(store: Store, id: string, delta: -1 | 1): void {
  const entries = listLibrary(store);
  const at = entries.findIndex((e) => e.id === id);
  const to = at + delta;
  if (at < 0 || to < 0 || to >= entries.length) return;
  [entries[at], entries[to]] = [entries[to], entries[at]];
  write(store, entries);
}

/** Characters the library takes in the browser's storage, which holds about five million in all. */
export function librarySize(store: Store): number {
  return read(store)?.length ?? 0;
}
