/**
 * Figures about a circuit: what it is built of, how it behaves while it runs and what running it
 * costs. They are statistics to compare by eye: nothing here adds them up into a score or a rank.
 */
import { SimulationWorld } from './engine/simulation-world.js';
import { activeCase, caseLength, injectedAt } from './engine/test-bench.js';
import { bounds } from './geometry.js';
import type { BaseEntity } from './entities/base-entity.js';
import type { SignalMap } from './types/signal.js';

export interface BuildStats {
  entities: number;
  /** Arithmetic, decider, selector and constant combinators. */
  combinators: number;
  /** Wires with at least one end on the entities measured (all the board's, for a solution). */
  wires: number;
  /** The rectangle around them, in tiles. */
  width: number;
  height: number;
}

export interface TimingStats {
  /** Ticks watched. */
  ticks: number;
  /** Input changes watched, the start counted as one. */
  changes: number;
  /** Ticks from an input change to the first change of the outputs (the start does not count). */
  reaction?: { worst: number; best: number };
  /** Ticks from an input change, or the start, to the last change of the outputs, over the changes they settled after. */
  settle?: { worst: number; best: number };
  /** The outputs repeat with this period instead of settling (the longest seen). */
  cycle?: number;
  /** Changes after which the outputs neither settled nor repeated. */
  unsettled: number;
  /** Output values that lasted a single tick before the outputs settled: glitches, or pulses made on purpose. */
  flicker: number;
  /** Signals the combinators read in a tick, on average and at most: what running it costs. */
  cost: { average: number; peak: number };
}

export interface Measure {
  build: BuildStats;
  timing?: TimingStats;
  /** Why there is no timing, or what it was taken from. */
  note?: string;
}

/** Ticks without a change after which outputs count as settled. */
export const QUIET = 3;
/** Ticks a circuit runs by itself when nothing drives it. */
export const FREE_RUN = 600;
/** Ticks watched after a test ends, with its inputs as they were left. */
export const HOLD = 240;
/** Longest repeating pattern looked for. */
const MAX_CYCLE = 1200;
/** Bigger than this, a circuit is not run to be measured. */
export const MAX_RUN_ENTITIES = 3000;

// ------------------------------------------------------------------ build

const COMBINATOR = /^(arithmetic|decider|selector|constant)-combinator$/;

export function buildStats(world: SimulationWorld, ids: Iterable<number>, allWires = false): BuildStats {
  const set = new Set(ids);
  const ents = [...set].map((id) => world.getEntity(id)).filter((e): e is BaseEntity => !!e);
  const wires = world.getAllWires().filter((w) => allWires || set.has(w.fromEntityId) || set.has(w.toEntityId)).length;
  if (!ents.length) return { entities: 0, combinators: 0, wires, width: 0, height: 0 };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const e of ents) {
    const b = bounds(e);
    x0 = Math.min(x0, b.x0);
    y0 = Math.min(y0, b.y0);
    x1 = Math.max(x1, b.x1);
    y1 = Math.max(y1, b.y1);
  }
  return { entities: ents.length, combinators: ents.filter((e) => COMBINATOR.test(e.name)).length, wires, width: Math.round(x1 - x0), height: Math.round(y1 - y0) };
}

// ------------------------------------------------------------------ timing

/** The same text for the same signals, whatever order they were added in. */
export function printSignals(m: SignalMap): string {
  return Object.keys(m)
    .filter((k) => m[k])
    .sort()
    .map((k) => `${k}=${m[k]}`)
    .join(',');
}

/** What entities put out, each: their outputs on every connector, and whether a lamp is lit. */
export function outputsOf(world: SimulationWorld, ids: number[]): () => string[] {
  return () =>
    ids.map((id) => {
        const e: any = world.getEntity(id);
        if (!e) return '';
        const out = (e.getAllActiveOutputs() as { connectorId: number; signals: SignalMap }[]).map((o) => `${o.connectorId}:${printSignals(o.signals)}`).join(';');
        return e.kind === 'lamp' ? `${out}|${e.isActive ? 1 : 0}` : out;
      });
}

/** Signals read by some combinators at the tick on the board. */
export function costOf(world: SimulationWorld, ids: number[]): () => number {
  const combinators = ids.filter((id) => world.getEntity(id)?.isCombinator);
  return () => combinators.reduce((n, id) => n + Object.values(world.getEntityInput(id)).filter((v) => v).length, 0);
}

/** Notes, tick by tick, what goes into a circuit, what comes out and what it costs. */
export class Recorder {
  private inputs: string[] = [];
  private outputs: string[][] = [];
  private costs: number[] = [];
  constructor(
    private readIn: () => string,
    /** Each output watched, as text. */
    private readOut: () => string[],
    private readCost: () => number
  ) {}

  /** The state at a tick, counted from the start; a tick sampled again is replaced. */
  sample(i: number): void {
    this.inputs[i] = this.readIn();
    this.outputs[i] = this.readOut();
    this.costs[i] = this.readCost();
  }

  stats(): TimingStats {
    return timingOf(this.inputs, this.outputs, this.costs);
  }
}

/** The smallest period the end of a run repeats with, at least twice over; undefined when it does not. */
function cycleOf(out: string[], from: number, end: number): number | undefined {
  const most = Math.min(MAX_CYCLE, Math.floor((end - from) / 2));
  for (let p = 1; p <= most; p++) {
    let same = true;
    for (let t = end - p; t < end && same; t++) same = out[t] === out[t - p];
    // a pattern made of one value is a settled output, not a cycle
    if (same && out.slice(end - p, end).some((v) => v !== out[end - 1])) return p;
  }
  return undefined;
}

/** `each` holds every output watched at each tick; a single text is one output. */
export function timingOf(inputs: string[], each: (string | string[])[], costs: number[]): TimingStats {
  const per = each.map((o) => (typeof o === 'string' ? [o] : o));
  const outputs = per.map((o) => o.join('\u0000'));
  const n = outputs.length;
  const events = [0];
  for (let t = 1; t < n; t++) if (inputs[t] !== inputs[t - 1]) events.push(t);
  const reactions: number[] = [];
  const settles: number[] = [];
  let cycle: number | undefined;
  let unsettled = 0;
  let flicker = 0;
  events.forEach((e, k) => {
    const end = events[k + 1] ?? n;
    const changed: number[] = [];
    for (let t = Math.max(e, 1); t < end; t++) if (outputs[t] !== outputs[t - 1]) changed.push(t);
    if (e > 0 && changed.length) reactions.push(changed[0] - e);
    const last = changed[changed.length - 1];
    if (last === undefined) {
      if (e === 0) settles.push(0);
      return;
    }
    // a pattern that repeats is a clock, not a circuit still settling
    const p = cycleOf(outputs, e, end);
    if (p !== undefined) {
      cycle = Math.max(cycle ?? 0, p);
      return;
    }
    if (end - 1 - last >= QUIET) {
      settles.push(last - e);
      // values of an output replaced the tick after they came, before its final one
      const width = per[e]?.length ?? 0;
      for (let o = 0; o < width; o++) {
        const own = changed.filter((t) => per[t][o] !== per[t - 1][o]);
        flicker += own.filter((t, i) => i < own.length - 1 && own[i + 1] === t + 1).length;
      }
      return;
    }
    // too short to tell: the inputs changed again before the outputs could show what they do
    if (end - e > 4 * QUIET) unsettled++;
  });
  const range = (v: number[]) => (v.length ? { worst: Math.max(...v), best: Math.min(...v) } : undefined);
  const total = costs.reduce((a, b) => a + b, 0);
  return {
    ticks: n,
    changes: events.length,
    reaction: range(reactions),
    settle: range(settles),
    cycle,
    unsettled,
    flicker,
    cost: { average: n ? total / n : 0, peak: costs.length ? Math.max(...costs) : 0 }
  };
}

/** Timings of several runs as one: the worst and best of them all, costs averaged over every tick. */
export function mergeTiming(list: TimingStats[]): TimingStats | undefined {
  if (!list.length) return undefined;
  const range = (pick: (t: TimingStats) => { worst: number; best: number } | undefined) => {
    const r = list.map(pick).filter((x): x is { worst: number; best: number } => !!x);
    return r.length ? { worst: Math.max(...r.map((x) => x.worst)), best: Math.min(...r.map((x) => x.best)) } : undefined;
  };
  const ticks = list.reduce((a, t) => a + t.ticks, 0);
  const cycles = list.map((t) => t.cycle).filter((c): c is number => c !== undefined);
  return {
    ticks,
    changes: list.reduce((a, t) => a + t.changes, 0),
    reaction: range((t) => t.reaction),
    settle: range((t) => t.settle),
    cycle: cycles.length ? Math.max(...cycles) : undefined,
    unsettled: list.reduce((a, t) => a + t.unsettled, 0),
    flicker: list.reduce((a, t) => a + t.flicker, 0),
    cost: { average: ticks ? list.reduce((a, t) => a + t.cost.average * t.ticks, 0) / ticks : 0, peak: Math.max(...list.map((t) => t.cost.peak)) }
  };
}

/** A copy of a board to run, without the time-travel history it does not need. */
export function runCopy(world: SimulationWorld): SimulationWorld {
  const sim = world.clone();
  sim.maxHistoryLength = 2;
  return sim;
}

/**
 * Measures some entities of a board. The board runs on a copy from the start: with its active test
 * case when its stimuli are on, whose changes are the inputs, else by itself for ten seconds.
 */
export function measureArea(world: SimulationWorld, ids: number[]): Measure {
  const build = buildStats(world, ids);
  if (!build.entities) return { build, note: 'Nothing to measure here.' };
  if (world.entities.size > MAX_RUN_ENTITIES) return { build, note: `Boards of more than ${MAX_RUN_ENTITIES} entities are not run to be measured.` };
  const sim = runCopy(world);
  const tc = sim.bench.live ? activeCase(sim.bench) : undefined;
  sim.resetSimulation();
  const length = tc ? caseLength(tc) + HOLD : FREE_RUN;
  const rec = new Recorder(
    () => (tc ? [...injectedAt(tc, sim.currentTick)].map(([pin, m]) => `${pin}:${printSignals(m)}`).sort().join(';') : ''),
    outputsOf(sim, ids),
    costOf(sim, ids)
  );
  rec.sample(0);
  for (let i = 1; i <= length; i++) {
    sim.step();
    rec.sample(i);
  }
  return {
    build,
    timing: rec.stats(),
    note: tc ? `Run with the test case “${tc.name}”, ${length} ticks.` : `Run by itself from the start for ${length} ticks: no test case drives it.`
  };
}

/** Measures a whole blueprint, as it runs by itself. Throws when it holds no entity. */
export function measureBlueprint(bp: any): Measure {
  const world = new SimulationWorld();
  world.loadBlueprintData(bp);
  return measureArea(world, Array.from(world.entities.keys()));
}

// ------------------------------------------------------------------ challenge solutions

/** What a challenge's solution does with its tests, and the figures about it. */
export interface SolutionStats {
  /** It passes the tests. */
  correct: boolean;
  /** It still passes them when they start later; only tried when it passes them at once. */
  robust?: { passed: boolean; delays: number[]; failed?: { delay: number; test?: string } };
  /** What the player built: the fixtures are left out. */
  build: BuildStats;
  /** Over the tests, watching what they check. */
  timing?: TimingStats;
}

/**
 * How many ticks later the tests are started to see whether a solution still passes them: a few
 * short ones, a second, and one more that comes from the challenge's name, the same every time.
 */
export function robustDelays(seed: string): number[] {
  let h = 7;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return [1, 2, 7, 60, 100 + (h % 900)];
}

/** Whether a solution's outputs settle, or repeat, after every input change. */
export const isStable = (t: TimingStats) => t.unsettled === 0;
