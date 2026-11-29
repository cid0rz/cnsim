import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { Check, TestCase, checkProgress, createCase, injectionsDiffer, runCase } from '../src/core/engine/test-bench.js';
import { Pacer, FRAME_BUDGET } from '../src/core/pacer.js';
import { Builder, V } from '../src/minigame/builder.js';
import { WireConnectorId as W } from '../src/core/graph/connector.js';
import { getSignal } from '../src/core/types/signal.js';

/** B = 2 × A, and a lamp on while B > 5. A comes from the test case. */
function setup() {
  const w = new SimulationWorld();
  const b = new Builder(w);
  const double = b.arithmetic(0, 0, { first_signal: V('A'), operation: '*', second_constant: 2, output_signal: V('B') });
  const lamp = b.lamp(4, 0, { first_signal: V('B'), comparator: '>', constant: 5 });
  b.wire('red', double, lamp);
  const tc = createCase('doubling');
  tc.duration = 20;
  tc.stimuli.push({ id: 's1', enabled: true, target: { entityId: double.id, connectorId: W.CombinatorInputRed }, signals: [{ signal: V('A'), count: 10 }], schedule: { from: 5, to: 9 } });
  w.bench.cases.push(tc);
  w.bench.activeCaseId = tc.id;
  w.resetSimulation();
  const check = (id: string, extra: Partial<Check>): Check => ({
    id,
    enabled: true,
    target: { entityId: double.id, connectorId: W.CombinatorOutputRed },
    mode: 'output',
    signal: V('B'),
    comparator: '=',
    value: 20,
    from: 6,
    to: 10,
    ...extra
  });
  const out = () => getSignal(w.getNetworkSignals(double.id, W.CombinatorOutputRed), V('B'));
  const lampCheck = (id: string, extra: Partial<Check>) => check(id, { target: { entityId: lamp.id, connectorId: 1 }, mode: 'lamp', signal: undefined, value: 1, ...extra });
  const wireCheck = (id: string, extra: Partial<Check>) => check(id, { mode: 'network', ...extra });
  const live = () => w.liveCase() as TestCase;
  return { w, tc, double, lamp, check, lampCheck, wireCheck, out, live };
}

describe('stepping through a test case', () => {
  it('follows each check from pending to its result, as a full run reports it', () => {
    const { w, tc, check, lampCheck, wireCheck } = setup();
    tc.checks.push(check('output', {}), lampCheck('lamp', { from: 7, to: 11 }), wireCheck('late', { value: 20, from: 8, to: 15 }), check('off', { enabled: false }));
    const state = (id: string) => checkProgress(w, tc).find((p) => p.checkId === id)!;
    expect(checkProgress(w, tc).map((p) => p.checkId)).toEqual(['output', 'lamp', 'late']);
    expect(state('output')).toMatchObject({ state: 'pending', evaluated: 0, now: 0 });
    w.run(6);
    expect(state('output')).toMatchObject({ state: 'running', evaluated: 1, now: 20 });
    w.run(4);
    expect(state('output')).toMatchObject({ state: 'passed', evaluated: 5 });
    expect(state('late')).toMatchObject({ state: 'running' });
    w.run(1);
    expect(state('late')).toMatchObject({ state: 'failed', failTick: 11, actual: 0 });
    w.run(9);
    const full = runCase(w, tc.id);
    for (const r of full.results) {
      expect(state(r.checkId).state, r.checkId).toBe(r.passed ? 'passed' : 'failed');
      expect(state(r.checkId).failTick, r.checkId).toBe(r.failTick);
    }
    expect(w.currentTick).toBe(20);
  });

  it('goes back with the simulation', () => {
    const { w, tc, check } = setup();
    tc.checks.push(check('output', { value: 21 }));
    w.run(8);
    expect(checkProgress(w, tc)[0].state).toBe('failed');
    for (let i = 0; i < 3; i++) w.stepBackward();
    expect(checkProgress(w, tc)[0].state).toBe('pending');
  });

  it('judges a check added afterwards against what was recorded', () => {
    const { w, tc, check, lampCheck, wireCheck } = setup();
    w.run(14);
    tc.checks.push(check('output', {}), lampCheck('lamp', { from: 7, to: 11 }), wireCheck('wire', { from: 6, to: 10 }), check('early', { from: 2, to: 3 }));
    expect(checkProgress(w, tc).map((p) => p.state)).toEqual(['passed', 'passed', 'passed', 'failed']);
  });

  it('says when ticks have left the history', () => {
    const { w, tc, check } = setup();
    w.maxHistoryLength = 8;
    w.run(14);
    tc.checks.push(check('output', {}));
    expect(checkProgress(w, tc)[0]).toMatchObject({ state: 'unchecked', evaluated: 4 });
  });

  it('keeps the run when a stimulus is added from the current tick on', () => {
    const { w, double, out, live } = setup();
    w.run(12);
    const history = w.getHistory().length;
    const replayed = w.editTest(() =>
      live().stimuli.push({ id: 's2', enabled: true, target: { entityId: double.id, connectorId: W.CombinatorInputRed }, signals: [{ signal: V('A'), count: 3 }], schedule: { from: 12 } })
    );
    expect(replayed).toBe(false);
    expect(w.currentTick).toBe(12);
    expect(w.getHistory().length).toBe(history);
    expect(getSignal(w.getNetworkSignals(double.id, W.CombinatorInputRed), V('A'))).toBe(3);
    w.step();
    expect(out()).toBe(6);
  });

  it('runs the case again when what was injected before changes', () => {
    const { w, tc, out, live, check } = setup();
    w.run(8);
    expect(out()).toBe(20);
    expect(w.editTest(() => (live().stimuli[0].signals[0].count = 7))).toBe(true);
    expect(w.currentTick).toBe(8);
    expect(out()).toBe(14);
    live().checks.push(check('output', { value: 14, from: 6, to: 8 }));
    expect(checkProgress(w, tc)[0].state).toBe('passed');
    // adding a check, or switching to another case, runs nothing again
    expect(w.editTest(() => live().checks.pop())).toBe(false);
    expect(
      w.editTest(() => {
        const other = createCase('other');
        w.bench.cases.push(other);
        w.bench.activeCaseId = other.id;
      })
    ).toBe(false);
    expect(w.currentTick).toBe(8);
  });

  it('compares what two versions of a case inject', () => {
    const { tc } = setup();
    const later = structuredClone(tc);
    later.stimuli[0].schedule.to = 12;
    expect(injectionsDiffer(tc, later, 10)).toBe(false);
    expect(injectionsDiffer(tc, later, 11)).toBe(true);
    const split = structuredClone(tc);
    split.stimuli = [3, 7].map((count, i) => ({ ...structuredClone(tc.stimuli[0]), id: `p${i}`, signals: [{ signal: V('A'), count }] }));
    expect(injectionsDiffer(tc, split, 20)).toBe(false);
  });
});

describe('pacing the simulation', () => {
  /** A world whose every tick takes `cost` milliseconds. */
  function slow(cost: number) {
    const { w } = setup();
    let now = 0;
    const step = w.step.bind(w);
    w.step = () => {
      now += cost;
      return step();
    };
    return { w, pacer: new Pacer(() => now) };
  }

  it('runs the ticks the elapsed time asks for, keeping the fractions', () => {
    const { w, pacer } = slow(0);
    for (let i = 0; i < 100; i++) pacer.frame(w, 10, 15);
    expect(w.currentTick).toBe(15);
    expect(pacer.reached).toBeUndefined();
  });

  it('stops a frame at its budget, drops the rest and says what speed it reaches', () => {
    const { w, pacer } = slow(2);
    for (let i = 0; i < 25; i++) expect(pacer.frame(w, 40, 3000).ran).toBe(FRAME_BUDGET / 2);
    expect(pacer.reached).toBe(500);
    // back at a speed it can hold, the warning goes
    for (let i = 0; i < 100; i++) pacer.frame(w, 40, 60);
    expect(pacer.reached).toBeUndefined();
  });

  it('stops at a given tick and at a breakpoint', () => {
    const { w, pacer } = slow(0);
    pacer.frame(w, 1000, 600, 25);
    expect(w.currentTick).toBe(25);
    expect(pacer.frame(w, 1000, 600, 25).ran).toBe(0);
    w.resetSimulation();
    w.breakpoints = [{ id: 'b', entityId: 1, connectorId: W.CombinatorOutputRed, signal: V('B'), comparator: '>', value: 0, enabled: true }];
    const r = new Pacer(() => 0).frame(w, 1000, 600);
    expect(r.breakpoint?.id).toBe('b');
    expect(w.currentTick).toBe(6);
  });
});
