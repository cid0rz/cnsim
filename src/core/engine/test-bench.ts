/**
 * Test bench: programmable stimuli (signals injected into a pin's network on a schedule)
 * and checks (assertions on a pin's network, an entity's output or a lamp's state at given ticks).
 *
 * Stimulus timing: a stimulus active at tick t is present on the network during tick t,
 * exactly like a constant combinator switched on at that tick. Combinators therefore see it
 * immediately and their reaction appears at t+1. Lamp states are one tick behind the wire.
 *
 * A case can be run all at once (`runCase`, on a copy of the board) or stepped on the board itself,
 * where `checkProgress` tells how its checks stand at the tick on screen.
 */
import { SignalID, SignalMap, createSignalMap, addKey, signalKey, getSignal, signalMapsEqual } from '../types/signal.js';
import { Comparator, evaluateComparator } from '../math/conditions.js';
import type { SimulationWorld, WorldSnapshot } from './simulation-world.js';

export interface PinRef {
  entityId: number;
  connectorId: number;
}

export interface Schedule {
  /** First active tick (inclusive). */
  from: number;
  /** Last active tick (inclusive); undefined = forever. */
  to?: number;
  /** Repeat: active for `width` ticks every `period` ticks, starting at `from`. */
  period?: number;
  width?: number;
}

export interface Stimulus {
  id: string;
  enabled: boolean;
  target: PinRef;
  signals: { signal: SignalID; count: number }[];
  schedule: Schedule;
  note?: string;
}

export type CheckMode = 'network' | 'output' | 'lamp';

export interface Check {
  id: string;
  enabled: boolean;
  target: PinRef;
  /** network: value on the pin's wire network; output: entity's own output on that connector; lamp: 1 if the lamp is on, else 0. */
  mode: CheckMode;
  signal?: SignalID;
  comparator: Comparator;
  value: number;
  /** Checked at every tick in [from, to] (to defaults to from). */
  from: number;
  to?: number;
  note?: string;
}

export interface TestCase {
  id: string;
  name: string;
  /** Ticks to simulate when running the case. */
  duration: number;
  stimuli: Stimulus[];
  checks: Check[];
}

export interface TestBench {
  cases: TestCase[];
  activeCaseId: string | null;
  /** Apply the active case's stimuli to the live simulation. */
  live: boolean;
}

export interface CheckResult {
  checkId: string;
  passed: boolean;
  /** First failing tick. */
  failTick?: number;
  actual?: number;
  /** Number of ticks evaluated. */
  evaluated: number;
}

export interface CaseResult {
  caseId: string;
  passed: boolean;
  results: CheckResult[];
  error?: string;
}

let idCounter = 0;
export function newId(prefix: string): string {
  idCounter++;
  return `${prefix}${Date.now().toString(36)}${idCounter.toString(36)}`;
}

export function createBench(): TestBench {
  return { cases: [], activeCaseId: null, live: true };
}

export function createCase(name = 'Test case'): TestCase {
  return { id: newId('tc'), name, duration: 120, stimuli: [], checks: [] };
}

export function isActiveAt(s: Schedule, tick: number): boolean {
  if (tick < s.from) return false;
  if (s.to !== undefined && tick > s.to) return false;
  if (s.period && s.period > 0) {
    const width = Math.max(1, s.width ?? 1);
    return (tick - s.from) % s.period < width;
  }
  return true;
}

export function activeCase(bench: TestBench): TestCase | undefined {
  return bench.cases.find((c) => c.id === bench.activeCaseId);
}

/** Signals injected at a given pin at a given tick by a case. */
export function injectedAt(tc: TestCase | undefined, tick: number): Map<string, SignalMap> {
  const out = new Map<string, SignalMap>();
  if (!tc) return out;
  for (const st of tc.stimuli) {
    if (!st.enabled || !isActiveAt(st.schedule, tick)) continue;
    const key = `${st.target.entityId}:${st.target.connectorId}`;
    let m = out.get(key);
    if (!m) out.set(key, (m = createSignalMap()));
    for (const s of st.signals) if (s.signal) addKey(m, signalKey(s.signal), s.count);
  }
  return out;
}

export function checkValue(world: SimulationWorld, c: Check): number {
  if (c.mode === 'lamp') {
    const e: any = world.getEntity(c.target.entityId);
    return e && e.kind === 'lamp' ? (e.isActive ? 1 : 0) : 0;
  }
  if (!c.signal) return 0;
  const src =
    c.mode === 'output'
      ? world.getEntity(c.target.entityId)?.getActiveOutputSignals(c.target.connectorId) ?? {}
      : world.getNetworkSignals(c.target.entityId, c.target.connectorId);
  return getSignal(src, c.signal);
}

export function caseLength(tc: TestCase): number {
  let n = tc.duration;
  for (const c of tc.checks) if (c.enabled) n = Math.max(n, c.to ?? c.from);
  return n;
}

/** Runs a test case on a clone of the world; the original is untouched. */
export function runCase(world: SimulationWorld, caseId: string): CaseResult {
  const sim = world.clone();
  sim.bench.activeCaseId = caseId;
  sim.bench.live = true;
  const tc = activeCase(sim.bench);
  if (!tc) return { caseId, passed: false, results: [], error: 'Test case not found' };
  sim.resetSimulation();
  const checks = tc.checks.filter((c) => c.enabled);
  const results = new Map<string, CheckResult>(checks.map((c) => [c.id, { checkId: c.id, passed: true, evaluated: 0 }]));
  const missing = checks.filter((c) => !sim.getEntity(c.target.entityId));
  for (const c of missing) results.set(c.id, { checkId: c.id, passed: false, evaluated: 0, actual: undefined });

  const end = caseLength(tc);
  for (let t = 0; t <= end; t++) {
    if (t > 0) sim.step();
    for (const c of checks) {
      if (missing.includes(c)) continue;
      const to = c.to ?? c.from;
      if (t < c.from || t > to) continue;
      const r = results.get(c.id)!;
      r.evaluated++;
      if (!r.passed) continue;
      const v = checkValue(sim, c);
      if (!evaluateComparator(v, c.comparator, c.value)) {
        r.passed = false;
        r.failTick = t;
        r.actual = v;
      }
    }
  }
  const list = checks.map((c) => results.get(c.id)!);
  return { caseId, passed: list.length > 0 && list.every((r) => r.passed), results: list };
}

/** Whether two versions of a case inject something different at any tick before `tick`. */
export function injectionsDiffer(before: TestCase | undefined, after: TestCase | undefined, tick: number): boolean {
  for (let t = 0; t < tick; t++) {
    const a = injectedAt(before, t);
    const b = injectedAt(after, t);
    for (const key of new Set([...a.keys(), ...b.keys()])) if (!signalMapsEqual(a.get(key) ?? {}, b.get(key) ?? {})) return true;
  }
  return false;
}

/** What a check compares, as it was at a recorded tick. */
function recordedValue(world: SimulationWorld, c: Check, snapshot: WorldSnapshot): number {
  if (c.mode === 'lamp') return world.sampleStatus(snapshot, c.target.entityId, 'lit')?.value ? 1 : 0;
  if (!c.signal) return 0;
  const src =
    c.mode === 'output'
      ? snapshot.outputs.get(c.target.entityId)?.get(c.target.connectorId) ?? {}
      : world.recordedNetwork(snapshot, c.target.entityId, c.target.connectorId);
  return getSignal(src, c.signal);
}

/**
 * pending: its first tick is still to come. running: holding so far. unchecked: holding, but some of
 * its ticks are older than the history the simulator keeps.
 */
export type CheckState = 'pending' | 'running' | 'passed' | 'failed' | 'unchecked';

export interface CheckProgress {
  checkId: string;
  state: CheckState;
  /** Ticks compared so far. */
  evaluated: number;
  /** First failing tick; unset when the checked entity is gone. */
  failTick?: number;
  actual?: number;
  /** The checked value at the tick on screen. */
  now?: number;
}

/** How the enabled checks of a case stand on a board that has run it up to the current tick. */
export function checkProgress(world: SimulationWorld, tc: TestCase): CheckProgress[] {
  const tick = world.currentTick;
  const recorded = new Map(world.getHistory().map((s) => [s.tick, s]));
  return tc.checks
    .filter((c) => c.enabled)
    .map((c): CheckProgress => {
      if (!world.getEntity(c.target.entityId)) return { checkId: c.id, state: 'failed', evaluated: 0 };
      const now = checkValue(world, c);
      const to = c.to ?? c.from;
      let evaluated = 0;
      let skipped = false;
      for (let t = c.from; t <= Math.min(to, tick); t++) {
        const snapshot = recorded.get(t);
        // the current tick is read from the board: it shows edits made since it was recorded
        if (t !== tick && !snapshot) {
          skipped = true;
          continue;
        }
        const actual = t === tick ? now : recordedValue(world, c, snapshot!);
        evaluated++;
        if (!evaluateComparator(actual, c.comparator, c.value)) return { checkId: c.id, state: 'failed', evaluated, failTick: t, actual, now };
      }
      const state = tick < c.from ? 'pending' : tick < to ? 'running' : skipped ? 'unchecked' : 'passed';
      return { checkId: c.id, state, evaluated, now };
    });
}

export function cloneBench(b: TestBench): TestBench {
  return JSON.parse(JSON.stringify(b));
}
