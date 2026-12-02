import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { createCase, runCase, isActiveAt, newId } from '../src/core/engine/test-bench.js';
import { Builder, V } from '../src/minigame/builder.js';
import { WireConnectorId as W } from '../src/core/graph/connector.js';
import { getSignal } from '../src/core/types/signal.js';

function setup() {
  const w = new SimulationWorld();
  const b = new Builder(w);
  const ac = b.arithmetic(0, 0, { first_signal: V('A'), operation: '*', second_constant: 2, output_signal: V('B') });
  const lamp = b.lamp(4, 0, { first_signal: V('B'), comparator: '>', constant: 5 });
  b.wire('red', ac, lamp);
  return { w, ac, lamp };
}

describe('test bench', () => {
  it('schedules: window and periodic pulses', () => {
    expect(isActiveAt({ from: 5, to: 7 }, 4)).toBe(false);
    expect(isActiveAt({ from: 5, to: 7 }, 7)).toBe(true);
    expect(isActiveAt({ from: 5, to: 7 }, 8)).toBe(false);
    const p = { from: 0, period: 10, width: 2 };
    expect([0, 1, 2, 9, 10, 11, 12].map((t) => isActiveAt(p, t))).toEqual([true, true, false, false, true, true, false]);
  });

  it('injects into an unwired input pin and is visible to the combinator', () => {
    const { w, ac } = setup();
    const tc = createCase();
    tc.stimuli.push({ id: newId('s'), enabled: true, target: { entityId: ac.id, connectorId: W.CombinatorInputGreen }, signals: [{ signal: V('A'), count: 4 }], schedule: { from: 3 } });
    w.bench.cases.push(tc);
    w.bench.activeCaseId = tc.id;
    w.resetSimulation();
    w.run(3);
    expect(getSignal(w.getNetworkSignals(ac.id, W.CombinatorInputGreen), V('A'))).toBe(4);
    expect(getSignal((ac as any).currentOutput(), V('B'))).toBe(0);
    w.step();
    expect(getSignal((ac as any).currentOutput(), V('B'))).toBe(8);
  });

  it('runs a case on a clone and reports first failing tick', () => {
    const { w, ac, lamp } = setup();
    const tc = createCase('lamp follows A');
    tc.duration = 20;
    tc.stimuli.push({ id: 's1', enabled: true, target: { entityId: ac.id, connectorId: W.CombinatorInputRed }, signals: [{ signal: V('A'), count: 10 }], schedule: { from: 5, to: 9 } });
    tc.checks.push({ id: 'c1', enabled: true, target: { entityId: lamp.id, connectorId: 1 }, mode: 'lamp', comparator: '=', value: 1, from: 7, to: 11 });
    tc.checks.push({ id: 'c2', enabled: true, target: { entityId: lamp.id, connectorId: 1 }, mode: 'lamp', comparator: '=', value: 0, from: 12, to: 20 });
    tc.checks.push({ id: 'c3', enabled: true, target: { entityId: ac.id, connectorId: W.CombinatorOutputRed }, mode: 'output', signal: V('B'), comparator: '=', value: 20, from: 5 });
    w.bench.cases.push(tc);
    const r = runCase(w, tc.id);
    expect(r.results.find((x) => x.checkId === 'c1')!.passed).toBe(true);
    expect(r.results.find((x) => x.checkId === 'c2')!.passed).toBe(true);
    const c3 = r.results.find((x) => x.checkId === 'c3')!;
    expect(c3.passed).toBe(false);
    expect(c3.failTick).toBe(5);
    expect(c3.actual).toBe(0);
    expect(w.currentTick).toBe(0); // original untouched
  });

  it('is saved with the board and survives undo-style restore', () => {
    const { w, ac } = setup();
    const tc = createCase('x');
    tc.stimuli.push({ id: 's', enabled: true, target: { entityId: ac.id, connectorId: 1 }, signals: [{ signal: V('A'), count: 1 }], schedule: { from: 0 } });
    w.bench.cases.push(tc);
    w.bench.activeCaseId = tc.id;
    const w2 = new SimulationWorld();
    w2.deserialize(w.serialize());
    expect(w2.bench.cases[0].stimuli).toHaveLength(1);
    expect(getSignal(w2.getNetworkSignals(ac.id, 1), V('A'))).toBe(1);
    // not part of the exported game blueprint
    expect(w.exportBlueprint()).toBeTruthy();
    expect(JSON.stringify(w.toBlueprintData())).not.toContain('cnsim_bench');
  });

  it('removing an entity removes its stimuli and checks', () => {
    const { w, ac } = setup();
    const tc = createCase();
    tc.stimuli.push({ id: 's', enabled: true, target: { entityId: ac.id, connectorId: 1 }, signals: [], schedule: { from: 0 } });
    w.bench.cases.push(tc);
    w.removeEntity(ac.id);
    expect(tc.stimuli).toHaveLength(0);
  });
});

describe('picking a pin on the board for the test bench', () => {
  const board = () => {
    const w = new SimulationWorld();
    const b = new Builder(w);
    const source = b.constant(0, 0, [[V('A'), 1]]);
    const lamp = b.lamp(6, 0, { first_signal: V('A'), comparator: '>', constant: 0 });
    b.wire('red', source, lamp);
    return { w, source, lamp };
  };

  it('makes a stimulus at the pin that was clicked, from the tick given', async () => {
    const { applyPick } = await import('../src/ui/components/TestBenchPanel.js');
    const { w, source } = board();
    expect(applyPick(w, { kind: 'stimulus' }, source.id, W.CircuitRed, 7)).toBeUndefined();
    const tc = w.bench.cases[0];
    expect(tc.stimuli).toHaveLength(1);
    expect(tc.stimuli[0]).toMatchObject({ target: { entityId: source.id, connectorId: W.CircuitRed }, schedule: { from: 7 } });
  });

  it('makes a check on the wire at a pin, and on the state of a lamp', async () => {
    const { applyPick } = await import('../src/ui/components/TestBenchPanel.js');
    const { w, source, lamp } = board();
    applyPick(w, { kind: 'check' }, source.id, W.CircuitRed);
    applyPick(w, { kind: 'check' }, lamp.id, W.CircuitGreen);
    const [wire, state] = w.bench.cases[0].checks;
    expect(wire).toMatchObject({ mode: 'network', target: { entityId: source.id, connectorId: W.CircuitRed } });
    expect(state).toMatchObject({ mode: 'lamp', target: { entityId: lamp.id, connectorId: 1 }, value: 1 });
  });

  it('moves an existing one to another pin, and only to a lamp when it must be one', async () => {
    const { applyPick } = await import('../src/ui/components/TestBenchPanel.js');
    const { w, source, lamp } = board();
    applyPick(w, { kind: 'check' }, lamp.id, 1);
    const check = w.bench.cases[0].checks[0];
    expect(applyPick(w, { kind: 'check', id: check.id, lampOnly: true }, source.id, W.CircuitRed)).toBe('Pick a lamp');
    expect(check.target.entityId).toBe(lamp.id);
    applyPick(w, { kind: 'stimulus' }, source.id, W.CircuitRed);
    const stimulus = w.bench.cases[0].stimuli[0];
    applyPick(w, { kind: 'stimulus', id: stimulus.id }, lamp.id, W.CircuitGreen);
    expect(stimulus.target).toEqual({ entityId: lamp.id, connectorId: W.CircuitGreen });
    expect(applyPick(w, { kind: 'stimulus' }, 9999, 1)).toMatch(/not on the board/);
  });
});
