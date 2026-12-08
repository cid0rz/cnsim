/**
 * Making, sharing and playing the challenges people make out of test bench cases.
 */
import { SimulationWorld } from './engine/simulation-world.js';
import { CaseResult, TestCase, caseLength, checkValue, createBench, injectedAt, newId, runCase } from './engine/test-bench.js';
import { HOLD, Recorder, SolutionStats, buildStats, costOf, mergeTiming, printSignals, robustDelays } from './metrics.js';
import { ChallengeDef, ChallengeInfo, readChallenge } from './challenge-format.js';
import { decodeShare, encodeShare } from './share.js';
import type { Store } from './board-store.js';

export * from './challenge-format.js';

export const CHALLENGE_PREFIX = '#c=';
export const CHALLENGES_KEY = 'cnsim.challenges.v1';

/** A challenge kept in this browser. `solution` is the board it was made on, and is never shared. */
export interface StoredChallenge {
  def: ChallengeDef;
  solution?: string;
  updatedAt: number;
}

/** The test cases as a challenge carries them: without what is switched off. */
function enabledOnly(cases: TestCase[]): TestCase[] {
  return cases.map((c) => ({ ...c, stimuli: c.stimuli.filter((s) => s.enabled), checks: c.checks.filter((k) => k.enabled) }));
}

/** The entities the cases inject into or check: all a challenge gives the player. */
export function fixtureIds(cases: TestCase[]): number[] {
  const ids = new Set(enabledOnly(cases).flatMap((c) => [...c.stimuli, ...c.checks].map((x) => x.target.entityId)));
  return Array.from(ids).sort((a, b) => a - b);
}

/** A challenge out of some of a board's test cases. Throws when they cannot make one. */
export function buildChallenge(world: SimulationWorld, info: ChallengeInfo, caseIds: string[], id: string = newId('c-')): ChallengeDef {
  const cases = enabledOnly(world.bench.cases.filter((c) => caseIds.includes(c.id)));
  if (!cases.length) throw new Error('Choose at least one test case.');
  const empty = cases.find((c) => !c.checks.length);
  if (empty) throw new Error(`“${empty.name}” has no check, so it cannot tell a solution from anything else.`);
  const ids = new Set(fixtureIds(cases));
  const gone = Array.from(ids).filter((i) => !world.getEntity(i));
  if (gone.length) throw new Error('A stimulus or check points at a deleted piece: pick another pin for it.');

  const board = JSON.parse(world.serialize());
  const fixtures = {
    item: 'blueprint',
    version: board.version,
    entities: board.entities.filter((e: any) => ids.has(e.entity_number)).map(({ wires, neighbours, ...e }: any) => e)
  };
  return readChallenge({ ...info, hints: info.hints.map((h) => h.trim()).filter(Boolean), format: 1, id, fixtures, cases });
}

/** Puts a challenge's fixtures on the board, ready to be solved. */
export function setupChallenge(world: SimulationWorld, def: ChallengeDef): void {
  world.deserialize(JSON.stringify(def.fixtures));
  world.challenge = def.id;
  world.challengeDef = def;
  world.touch();
  world.resetSimulation();
}

/** The fixtures and tests as an ordinary board, to change a challenge there is no solution of. */
export function editableBoard(def: ChallengeDef): string {
  const entities = def.fixtures.entities!.map((e: any) => ({ ...e, cnsim: { ...e.cnsim, locked: false } }));
  const bench = { ...createBench(), cases: def.cases, activeCaseId: def.cases[0]?.id ?? null };
  return JSON.stringify({ ...def.fixtures, entities, cnsim_bench: bench });
}

/**
 * The player's board with one of the challenge's tests on it, the fixtures set as the challenge has
 * them whatever was done to them since.
 */
export function challengeBoard(player: SimulationWorld, def: ChallengeDef, testCase: TestCase): SimulationWorld {
  const data = JSON.parse(player.serialize());
  const own = new Map(def.fixtures.entities!.map((e: any) => [e.entity_number, e]));
  data.entities = (data.entities ?? []).map((e: any) => {
    const fixture: any = own.get(e.entity_number);
    // what the player wired stays: only what the fixture is set to comes from the challenge
    return fixture ? { ...fixture, wires: e.wires } : e;
  });
  data.cnsim_bench = { cases: [testCase], activeCaseId: testCase.id, live: true };
  const world = new SimulationWorld();
  world.deserialize(JSON.stringify(data));
  return world;
}

/**
 * Sets the board's fixtures back to what the challenge has them, keeping the wires: its tests are
 * about those. Returns whether any had been changed.
 */
export function restoreFixtures(world: SimulationWorld, def: ChallengeDef): boolean {
  const now = JSON.parse(world.serialize());
  const own = new Map(def.fixtures.entities!.map((e: any) => [e.entity_number, e]));
  const settings = ({ wires, neighbours, ...e }: any) => JSON.stringify(e);
  const reference = new SimulationWorld();
  setupChallenge(reference, def);
  const wanted = new Map<number, string>(JSON.parse(reference.serialize()).entities.map((e: any) => [e.entity_number, settings(e)]));
  const changed = (now.entities ?? []).filter((e: any) => wanted.has(e.entity_number) && settings(e) !== wanted.get(e.entity_number));
  if (!changed.length) return false;
  now.entities = now.entities.map((e: any) => (changed.includes(e) ? { ...(own.get(e.entity_number) as object), wires: e.wires } : e));
  world.deserialize(JSON.stringify(now));
  return true;
}

export interface ChallengeReport {
  passed: boolean;
  cases: CaseResult[];
}

export function runChallenge(player: SimulationWorld, def: ChallengeDef): ChallengeReport {
  const cases = def.cases.map((c) => (player.entities.size ? runCase(challengeBoard(player, def, c), c.id) : { caseId: c.id, passed: false, results: [] }));
  return { passed: cases.every((c) => c.passed), cases };
}

/** A test case started `delay` ticks later: nothing comes in before. */
export function shiftCase(c: TestCase, delay: number): TestCase {
  const later = (t: number | undefined) => (t === undefined ? undefined : t + delay);
  return {
    ...c,
    id: `${c.id}+${delay}`,
    duration: c.duration + delay,
    stimuli: c.stimuli.map((s) => ({ ...s, schedule: { ...s.schedule, from: s.schedule.from + delay, to: later(s.schedule.to) } })),
    checks: c.checks.map((k) => ({ ...k, from: k.from + delay, to: later(k.to) }))
  };
}

/**
 * The figures about a solution: whether it passes the tests, still does when they start later, and
 * settles; what it is built of; how fast it answers and what it costs to run, over the tests.
 */
export function measureSolution(player: SimulationWorld, def: ChallengeDef, report: ChallengeReport = runChallenge(player, def)): SolutionStats {
  const built = Array.from(player.entities.values()).filter((e) => !e.locked).map((e) => e.id);
  const build = buildStats(player, built, true);
  if (!player.entities.size) return { correct: false, build };
  const timing = mergeTiming(
    def.cases.map((c) => {
      const board = challengeBoard(player, def, c);
      board.maxHistoryLength = 2;
      board.resetSimulation();
      const checks = c.checks.filter((k) => k.enabled);
      const rec = new Recorder(
        () => [...injectedAt(c, board.currentTick)].map(([pin, m]) => `${pin}:${printSignals(m)}`).sort().join(';'),
        () => checks.map((k) => String(checkValue(board, k))),
        costOf(board, built)
      );
      rec.sample(0);
      const length = caseLength(c) + HOLD;
      for (let i = 1; i <= length; i++) {
        board.step();
        rec.sample(i);
      }
      return rec.stats();
    })
  );
  let robust: SolutionStats['robust'];
  if (report.passed) {
    const delays = robustDelays(def.id);
    robust = { passed: true, delays };
    out: for (const delay of delays) {
      for (const c of def.cases) {
        const later = shiftCase(c, delay);
        if (!runCase(challengeBoard(player, def, later), later.id).passed) {
          robust = { passed: false, delays, failed: { delay, test: c.name } };
          break out;
        }
      }
    }
  }
  return { correct: report.passed, robust, build, timing };
}

/** Whether the fixtures alone already pass: a puzzle with nothing to solve. */
export function solvedAlready(def: ChallengeDef): boolean {
  const world = new SimulationWorld();
  setupChallenge(world, def);
  return runChallenge(world, def).passed;
}

export const challengeLink = (base: string, def: ChallengeDef) => `${base}${CHALLENGE_PREFIX}${encodeShare(JSON.stringify(def))}`;

/** A challenge from whatever was pasted or opened: a link, the code of one, or the text of its file. */
export function parseChallenge(input: string): ChallengeDef {
  const trimmed = input.trim();
  let data: unknown;
  try {
    if (trimmed.startsWith('{')) data = JSON.parse(trimmed);
    else data = JSON.parse(decodeShare(trimmed.includes(CHALLENGE_PREFIX) ? trimmed.slice(trimmed.indexOf(CHALLENGE_PREFIX) + CHALLENGE_PREFIX.length) : trimmed));
  } catch (e) {
    if ((e as Error).name === 'TooLargeError') throw e;
    throw new Error('This is not a challenge link, code or file, or it is incomplete.');
  }
  const def = readChallenge(data);
  // a trial run, so that a damaged one is refused before it touches the board
  setupChallenge(new SimulationWorld(), def);
  return def;
}

// ------------------------------------------------------------------ kept in this browser

export function listChallenges(store: Store): StoredChallenge[] {
  try {
    const raw = JSON.parse(store.getItem(CHALLENGES_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((c: any) => {
      try {
        return [{ def: readChallenge(c.def), solution: typeof c.solution === 'string' ? c.solution : undefined, updatedAt: Number(c.updatedAt) || 0 }];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

/** Keeps a challenge, in the place of the one with its id. Throws when the browser will not store it. */
export function putChallenge(store: Store, challenge: StoredChallenge): void {
  const all = listChallenges(store);
  const at = all.findIndex((c) => c.def.id === challenge.def.id);
  if (at < 0) all.push(challenge);
  else all[at] = challenge;
  store.setItem(CHALLENGES_KEY, JSON.stringify(all));
}

export function deleteChallenge(store: Store, id: string): void {
  store.setItem(CHALLENGES_KEY, JSON.stringify(listChallenges(store).filter((c) => c.def.id !== id)));
}

/**
 * Keeps a challenge received from someone. One of mine with the same id but different content is
 * left as it is, and the new one is kept beside it. Returns the one to play.
 */
export function receiveChallenge(store: Store, def: ChallengeDef, now: number): ChallengeDef {
  const same = listChallenges(store).find((c) => c.def.id === def.id);
  if (same && JSON.stringify(same.def) === JSON.stringify(def)) return same.def;
  const kept = same?.solution ? { ...def, id: newId('c-') } : def;
  putChallenge(store, { def: kept, updatedAt: now });
  return kept;
}
