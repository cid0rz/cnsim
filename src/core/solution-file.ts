/**
 * A challenge's solution as a file, to be played in someone else's CNSim, and the solutions kept in
 * this browser: three places for each challenge.
 */
import { ChallengeDef, readChallenge } from './challenge-format.js';
import type { SimulationWorld } from './engine/simulation-world.js';
import type { SolutionStats } from './metrics.js';
import type { Store } from './board-store.js';
import { checkParts } from './unpack.js';
import { APP_VERSION } from './version.js';

export const SOLUTION_FORMAT = 'cnsim-solution';
/** The name of the file inside a downloaded solution's zip. */
export const SOLUTION_ENTRY = 'solution.cnsim.json';

export interface SolutionFile {
  format: typeof SOLUTION_FORMAT;
  version: 1;
  /** The CNSim it was made with. */
  app: string;
  savedAt: number;
  /** A built-in level, by its id, or a challenge someone made, whole. */
  challenge: { builtin: string; title: string } | { def: ChallengeDef };
  /** The player's board, as a saved board: the fixtures, what was built and the wires. */
  board: string;
  /** What the solution's figures were when it was made. */
  stats?: SolutionStats;
}

const MAX_BOARD = 4 * 1048576;

export function makeSolution(player: SimulationWorld, challenge: SolutionFile['challenge'], stats: SolutionStats | undefined, now: number): SolutionFile {
  return { format: SOLUTION_FORMAT, version: 1, app: APP_VERSION, savedAt: now, challenge, board: player.serialize(), stats };
}

/** Whether a text looks like a solution file, before it is read in full. */
export const isSolutionText = (text: string) => /^\s*\{[\s\S]{0,200}"format"\s*:\s*"cnsim-solution"/.test(text);

/** A board a solution carries; throws when it cannot be one. */
function readBoard(v: unknown): string {
  if (typeof v !== 'string' || !v || v.length > MAX_BOARD) throw new Error('This solution has no board, or one too large.');
  let data: any;
  try {
    data = JSON.parse(v);
  } catch {
    throw new Error('The board in this solution cannot be read.');
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.entities)) throw new Error('The board in this solution cannot be read.');
  checkParts(data, 'solution');
  return v;
}

/** The solution in a file's text; throws when it is not one. */
export function readSolution(text: string): SolutionFile {
  let v: any;
  try {
    v = JSON.parse(text);
  } catch {
    throw new Error('This is not a CNSim solution file.');
  }
  if (!v || v.format !== SOLUTION_FORMAT) throw new Error('This is not a CNSim solution file.');
  if (v.version !== 1) throw new Error('This solution was made by a newer CNSim.');
  const c = v.challenge;
  let challenge: SolutionFile['challenge'];
  if (c && typeof c.builtin === 'string') challenge = { builtin: c.builtin.slice(0, 80), title: typeof c.title === 'string' ? c.title.slice(0, 120) : c.builtin };
  else if (c && c.def) challenge = { def: readChallenge(c.def) };
  else throw new Error('This solution does not say which challenge it solves.');
  return {
    format: SOLUTION_FORMAT,
    version: 1,
    app: typeof v.app === 'string' ? v.app.slice(0, 40) : '?',
    savedAt: Number(v.savedAt) || 0,
    challenge,
    board: readBoard(v.board),
    // only shown, never trusted: the figures are measured again when the tests run
    stats: undefined
  };
}

// ------------------------------------------------------------------ kept in this browser

export const SOLUTIONS_KEY = 'cnsim.solutions.v1';
export const SLOTS = 3;

/** A solution kept in one of a challenge's places. */
export interface SolutionSlot {
  board: string;
  savedAt: number;
  /** A few figures to tell the places apart. */
  summary: { combinators: number; entities: number; width: number; height: number; reaction?: number };
}

function readAll(store: Store): Record<string, (SolutionSlot | null)[]> {
  try {
    const v = JSON.parse(store.getItem(SOLUTIONS_KEY) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

/** The places of a challenge, always three, empty ones null. */
export function listSlots(store: Store, challengeId: string): (SolutionSlot | null)[] {
  const kept = readAll(store)[challengeId];
  return Array.from({ length: SLOTS }, (_, i) => {
    const s = Array.isArray(kept) ? kept[i] : null;
    return s && typeof s.board === 'string' && s.summary ? s : null;
  });
}

/** Keeps a solution in a place, over what was there. Throws when the browser will not store it. */
export function saveSlot(store: Store, challengeId: string, index: number, slot: SolutionSlot | null): void {
  if (index < 0 || index >= SLOTS) throw new Error('There are three places for each challenge.');
  const all = readAll(store);
  const slots = listSlots(store, challengeId);
  slots[index] = slot;
  if (slots.every((s) => !s)) delete all[challengeId];
  else all[challengeId] = slots;
  store.setItem(SOLUTIONS_KEY, JSON.stringify(all));
}

export function slotOf(player: SimulationWorld, stats: SolutionStats, now: number): SolutionSlot {
  const { combinators, entities, width, height } = stats.build;
  return { board: player.serialize(), savedAt: now, summary: { combinators, entities, width, height, reaction: stats.timing?.reaction?.worst } };
}
