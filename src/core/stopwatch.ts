/**
 * The stopwatch: how long a change at one pin takes to change another.
 *
 * Two answers. Through the wiring, the fewest combinators a signal crosses from the input's network
 * to the output's, each a tick. And measured: the board runs on a copy, and for each change of the
 * input a second copy runs the same, except that the change is held back for one tick (the old
 * value is put back on the input's network for that tick). The first tick the output differs
 * between the two copies is when that change reached it. This finds the change's own effect even
 * when other signals keep changing too, as with clocks.
 */
import { SimulationWorld } from './engine/simulation-world.js';
import { PinRef, Stimulus, TestCase, activeCase, caseLength, createCase } from './engine/test-bench.js';
import { HOLD, FREE_RUN, MAX_RUN_ENTITIES, printSignals, runCopy } from './metrics.js';
import { SignalMap, addSignals, createSignalMap, parseSignalKey } from './types/signal.js';

export interface StopwatchResult {
  /** The shortest way through the wiring: its combinators, a tick each. Unset when there is none. */
  path?: { ticks: number; via: number[] };
  /** What drove the run: the active test case, the circuit itself, or the input taken away for a tick. */
  source: 'test' | 'run' | 'blank' | 'none';
  caseName?: string;
  /** Input changes timed. */
  timed: number;
  /** Ticks each change took to reach the output, of those that did. */
  times: number[];
  /** Changes that did not reach the output within the window. */
  missed: number;
  note?: string;
}

/** Ticks after a change that its effect is looked for. */
export const WINDOW = 600;
/** Changes timed at most. */
export const MAX_TIMED = 30;

const key = (world: SimulationWorld, p: PinRef) => {
  const n = world.wireGraph.getNetworkForNode(p.entityId, p.connectorId);
  return n ? `n${n.id}` : `p${p.entityId}:${p.connectorId}`;
};

/** The fewest combinators from one pin's network to another's. */
export function wiringPath(world: SimulationWorld, from: PinRef, to: PinRef): StopwatchResult['path'] {
  const start = key(world, from);
  const goal = key(world, to);
  if (start === goal) return { ticks: 0, via: [] };
  // each combinator leads from the networks at its input to those at its output
  const edges = new Map<string, { to: string; via: number }[]>();
  for (const e of world.entities.values()) {
    if (!e.isCombinator) continue;
    const conns = e.getConnectors();
    const ins = conns.filter((c) => c.terminal === 'input').map((c) => key(world, { entityId: e.id, connectorId: c.connectorId }));
    const outs = conns.filter((c) => c.terminal === 'output').map((c) => key(world, { entityId: e.id, connectorId: c.connectorId }));
    for (const a of ins) for (const b of outs) (edges.get(a) ?? edges.set(a, []).get(a)!).push({ to: b, via: e.id });
  }
  const came = new Map<string, { from: string; via: number } | null>([[start, null]]);
  let layer = [start];
  while (layer.length && !came.has(goal)) {
    const next: string[] = [];
    for (const at of layer)
      for (const step of edges.get(at) ?? [])
        if (!came.has(step.to)) {
          came.set(step.to, { from: at, via: step.via });
          next.push(step.to);
        }
    layer = next;
  }
  if (!came.has(goal)) return undefined;
  const via: number[] = [];
  for (let at = goal; came.get(at); at = came.get(at)!.from) via.unshift(came.get(at)!.via);
  return { ticks: via.length, via };
}

/** What is at a pin: its network, or what the entity puts out there when it is not wired; a lamp adds whether it is lit. */
export function readPin(world: SimulationWorld, p: PinRef): string {
  const e: any = world.getEntity(p.entityId);
  if (!e) return '';
  const n = world.wireGraph.getNetworkForNode(p.entityId, p.connectorId);
  const signals = n ? world.getNetworkSignals(p.entityId, p.connectorId) : e.getActiveOutputSignals(p.connectorId);
  return e.kind === 'lamp' ? `${printSignals(signals)}|${e.isActive ? 1 : 0}` : printSignals(signals);
}

const signalsOf = (m: SignalMap) =>
  Object.entries(m)
    .filter(([, v]) => v)
    .map(([k, count]) => ({ signal: parseSignalKey(k), count }));

/** The board's own inputs, with one more stimulus at the input pin. */
function withProbe(base: TestCase | undefined, at: PinRef, tick: number, delta: SignalMap): TestCase {
  const tc = base ? structuredClone(base) : { ...createCase('Stopwatch'), duration: FREE_RUN };
  const probe: Stimulus = { id: 'stopwatch', enabled: true, target: at, signals: signalsOf(delta), schedule: { from: tick, to: tick } };
  tc.id = 'stopwatch';
  tc.stimuli = [...tc.stimuli.filter((s) => s.enabled), probe];
  return tc;
}

function copyWith(world: SimulationWorld, tc: TestCase): SimulationWorld {
  const sim = runCopy(world);
  sim.bench = { cases: [tc], activeCaseId: tc.id, live: true };
  sim.touch();
  sim.resetSimulation();
  return sim;
}

/** Times how long changes at `from` take to change `to`; the board itself does not move. */
export function stopwatch(world: SimulationWorld, from: PinRef, to: PinRef): StopwatchResult {
  const path = wiringPath(world, from, to);
  if (world.entities.size > MAX_RUN_ENTITIES) return { path, source: 'none', timed: 0, times: [], missed: 0, note: `Boards of more than ${MAX_RUN_ENTITIES} entities are not run to be timed.` };
  const tc = world.bench.live ? activeCase(world.bench) : undefined;
  const length = tc ? caseLength(tc) + HOLD : FREE_RUN;

  // the run as it is, with an empty probe so that both copies are wired alike
  const plain = copyWith(world, withProbe(tc, from, -1, {}));
  const ins: SignalMap[] = [];
  const outs: string[] = [];
  const sample = () => {
    const raw = plain.wireGraph.getNetworkForNode(from.entityId, from.connectorId) ? plain.getNetworkSignals(from.entityId, from.connectorId) : {};
    const copy = createSignalMap();
    addSignals(copy, raw);
    ins.push(copy);
    outs.push(readPin(plain, to));
  };
  sample();
  for (let t = 1; t <= length; t++) {
    plain.step();
    sample();
  }

  // each change of the input, held back for a tick; with none, the input taken away for a tick
  let source: StopwatchResult['source'] = tc ? 'test' : 'run';
  let changes: { tick: number; delta: SignalMap }[] = [];
  for (let t = 1; t < ins.length - 1; t++) {
    if (printSignals(ins[t]) === printSignals(ins[t - 1])) continue;
    const delta = createSignalMap();
    addSignals(delta, ins[t - 1]);
    for (const [k, v] of Object.entries(ins[t])) delta[k] = (delta[k] ?? 0) - v;
    changes.push({ tick: t, delta });
  }
  if (!changes.length) {
    const t = Math.min(60, length - 1);
    if (!signalsOf(ins[t]).length) {
      return { path, source: 'none', caseName: tc?.name, timed: 0, times: [], missed: 0, note: 'Nothing ever comes in at the input in the run. Put a stimulus on it in the test bench, or pick a pin that carries signals.' };
    }
    const delta = createSignalMap();
    for (const [k, v] of Object.entries(ins[t])) delta[k] = -v;
    changes = [{ tick: t, delta }];
    source = 'blank';
  }
  const timedChanges = changes.slice(0, MAX_TIMED);

  const times: number[] = [];
  let missed = 0;
  for (const change of timedChanges) {
    const held = copyWith(world, withProbe(tc, from, change.tick, change.delta));
    while (held.currentTick < change.tick) held.step();
    const end = Math.min(outs.length - 1, change.tick + WINDOW);
    let found: number | undefined;
    for (let t = change.tick; t <= end; t++) {
      if (t > change.tick) held.step();
      if (readPin(held, to) !== outs[t]) {
        found = t - change.tick;
        break;
      }
    }
    if (found === undefined) missed++;
    else times.push(found);
  }
  const more = changes.length - timedChanges.length;
  return {
    path,
    source,
    caseName: tc?.name,
    timed: timedChanges.length,
    times,
    missed,
    note: more > 0 ? `The first ${MAX_TIMED} changes were timed; ${more} more were not.` : undefined
  };
}
