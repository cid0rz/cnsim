/**
 * What the browser keeps between visits: the autosaved board and the named saves. Written so that
 * nothing the user made is overwritten without a copy being kept first.
 */
import { SimulationWorld } from './engine/simulation-world.js';
import { Board, hasContent, openBoard } from './board.js';
import { shareFromHash, SHARE_PREFIX } from './share.js';

export const BOARD_KEY = 'cnsim.board.v2';
export const SAVES_KEY = 'cnsim.saves.v1';
/** Where a list of saves that cannot be read is put aside. */
export const DAMAGED_SAVES_KEY = 'cnsim.saves.damaged';
/** Boards replaced by share links that are kept; older ones make room. */
export const KEPT_LIMIT = 5;

/** The part of `localStorage` used here. */
export type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface SavedBoard {
  name: string;
  savedAt: number;
  data: string;
  /** Why the app kept it by itself; unset for the user's own saves. */
  kept?: 'replaced' | 'unreadable' | 'set-aside';
}

/** The browser's storage, or nothing when it is blocked. */
export function browserStore(): Store {
  try {
    if (window.localStorage) return window.localStorage;
  } catch {
    /* blocked */
  }
  return {
    getItem: () => null,
    setItem: () => {
      throw new Error('Browser storage is blocked.');
    },
    removeItem: () => {}
  };
}

const read = (store: Store, key: string): string | null => {
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
};

const isSave = (s: any): s is SavedBoard => !!s && typeof s.name === 'string' && typeof s.savedAt === 'number' && typeof s.data === 'string';

function parseSaves(raw: string | null): { saves: SavedBoard[]; damaged: boolean } {
  if (raw === null) return { saves: [], damaged: false };
  try {
    const list = JSON.parse(raw);
    if (Array.isArray(list)) {
      const saves = list.filter(isSave);
      return { saves, damaged: saves.length !== list.length };
    }
  } catch {
    /* damaged */
  }
  return { saves: [], damaged: true };
}

/** Newest first. */
export function listSaves(store: Store): SavedBoard[] {
  return parseSaves(read(store, SAVES_KEY)).saves.sort((a, b) => b.savedAt - a.savedAt);
}

/** Throws when the browser will not store it (full or blocked). */
function writeSaves(store: Store, saves: SavedBoard[]): void {
  const raw = read(store, SAVES_KEY);
  if (parseSaves(raw).damaged) store.setItem(DAMAGED_SAVES_KEY, raw!);
  store.setItem(SAVES_KEY, JSON.stringify(saves));
}

/** Saves under a name, replacing a save of the same name. */
export function putSave(store: Store, save: SavedBoard): void {
  writeSaves(store, [save, ...listSaves(store).filter((s) => s.name !== save.name)]);
}

export function deleteSave(store: Store, name: string): void {
  writeSaves(
    store,
    listSaves(store).filter((s) => s.name !== name)
  );
}

const stamp = (at: number) => {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
};

/**
 * Puts a copy of a board among the saves, unless one of them already holds exactly this. Returns the
 * name it can be found under; throws when the browser will not store it.
 */
export function keepCopy(store: Store, data: string, kept: NonNullable<SavedBoard['kept']>, now: number): string {
  const saves = listSaves(store);
  const same = saves.find((s) => s.data === data);
  if (same) return same.name;
  const title = { replaced: 'Replaced board', unreadable: 'Unreadable board', 'set-aside': 'Set-aside board' }[kept];
  const base = `${title} (${stamp(now)})`;
  let name = base;
  for (let i = 2; saves.some((s) => s.name === name); i++) name = `${base} ${i}`;
  // only copies made for share links make room for newer ones
  const older = saves.filter((s) => s.kept === 'replaced');
  const dropped = new Set(kept === 'replaced' ? older.slice(KEPT_LIMIT - 1).map((s) => s.name) : []);
  writeSaves(store, [{ name, savedAt: now, data, kept }, ...saves.filter((s) => !dropped.has(s.name))]);
  return name;
}

export interface Startup {
  board: Board;
  /** The board that was autosaved before a share link took its place, for undo. */
  replaced?: string;
  /** Things the user should be told. */
  notices: string[];
  /** False when saving automatically would destroy something that could not be copied. */
  autosave: boolean;
}

/**
 * Fills the world the app starts with: the board of a share link, else the autosaved one, else
 * whatever `fallback` builds. Safe to call twice with the same storage.
 */
export function startBoard(world: SimulationWorld, store: Store, hash: string, now: number, fallback: (world: SimulationWorld) => void): Startup {
  const notices: string[] = [];
  let autosave = true;
  const saved = read(store, BOARD_KEY);

  let own: Board | undefined;
  if (saved !== null) {
    try {
      own = openBoard(world, saved);
    } catch {
      try {
        const name = keepCopy(store, saved, 'unreadable', now);
        notices.push(`The autosaved board could not be read. A copy is kept in Boards as “${name}”.`);
      } catch {
        autosave = false;
        notices.push('The autosaved board could not be read and there is no room to copy it, so autosave is off to leave it untouched.');
      }
    }
  }

  if (hash.startsWith(SHARE_PREFIX)) {
    const shared = shareFromHash(hash);
    const mine = own && saved !== null && hasContent(saved) ? saved : undefined;
    try {
      if (shared === null) throw new Error('unreadable link');
      // the sender's name for it must not make saving write over a board of the same name here
      const board: Board = { probes: openBoard(world, shared).probes };
      if (mine !== undefined && mine !== shared) {
        try {
          const name = keepCopy(store, mine, 'replaced', now);
          notices.push(`Opened a shared board. Yours is kept in Boards as “${name}” (Ctrl+Z also brings it back).`);
        } catch {
          autosave = false;
          notices.push('Opened a shared board. There is no room to keep a copy of yours, so autosave is off to leave it untouched.');
        }
        return { board, replaced: mine, notices, autosave };
      }
      return { board, notices, autosave };
    } catch {
      notices.push('The share link is damaged or incomplete, so it was not opened.');
    }
  }

  if (own) return { board: own, notices, autosave };
  fallback(world);
  return { board: { probes: [] }, notices, autosave };
}
