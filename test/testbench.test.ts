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
    tc.checks.push({ id: 'c1', enabled: true, target: { entityId: lamp.id, connectorId: 1 }, mode: 'lamp', comparator: '=', value: 1, from: 6, to: 10 });
    tc.checks.push({ id: 'c2', enabled: true, target: { entityId: lamp.id, connectorId: 1 }, mode: 'lamp', comparator: '=', value: 0, from: 11, to: 20 });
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
