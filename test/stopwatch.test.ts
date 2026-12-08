import { describe, expect, it } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { createCase } from '../src/core/engine/test-bench.js';
import { WireConnectorId as W } from '../src/core/graph/connector.js';
import { stopwatch, wiringPath } from '../src/core/stopwatch.js';
import { Builder, V } from '../src/minigame/builder.js';

/** A pole, two arithmetic combinators one after the other, and a pole; with a test case pulsing A into the first pole. */
function chain(withCase = true) {
  const w = new SimulationWorld();
  const b = new Builder(w);
  const input = b.pole(0, 0);
  const a1 = b.arithmetic(2, 0, { first_signal: V('A'), operation: '*', second_constant: 2, output_signal: V('B') });
  const a2 = b.arithmetic(5, 0, { first_signal: V('B'), operation: '+', second_constant: 1, output_signal: V('C') });
  const output = b.pole(8, 0);
  b.wire('red', input, a1, 'io', 'input').wire('red', a1, a2, 'output', 'input').wire('red', a2, output, 'output', 'io');
  if (withCase) {
    const tc = createCase('pulse');
    tc.duration = 60;
    tc.stimuli.push({ id: 's', enabled: true, target: { entityId: input.id, connectorId: W.CircuitRed }, signals: [{ signal: V('A'), count: 5 }], schedule: { from: 10, to: 20 } });
    w.bench.cases.push(tc);
    w.bench.activeCaseId = tc.id;
  }
  w.touch();
  const pin = (e: { id: number }, connectorId: number) => ({ entityId: e.id, connectorId });
  return { w, input: pin(input, W.CircuitRed), output: pin(output, W.CircuitRed), a1, a2, a2out: pin(a2, W.CombinatorOutputRed) };
}

describe('the stopwatch', () => {
  it('finds the shortest way through the wiring', () => {
    const { w, input, output, a1, a2 } = chain();
    expect(wiringPath(w, input, output)).toEqual({ ticks: 2, via: [a1.id, a2.id] });
    expect(wiringPath(w, input, input)).toEqual({ ticks: 0, via: [] });
    // against the flow there is no way
    expect(wiringPath(w, output, input)).toBeUndefined();
  });

  it('times every change of the input driven by the test case', () => {
    const { w, input, output } = chain();
    const r = stopwatch(w, input, output);
    expect(r.source).toBe('test');
    expect(r.caseName).toBe('pulse');
    // A comes at 10 and goes at 21: both reach the output two ticks later
    expect(r).toMatchObject({ timed: 2, times: [2, 2], missed: 0 });
    // the board has not moved
    expect(w.currentTick).toBe(0);
  });

  it('takes the input away for a tick when nothing else changes it', () => {
    const { w, output } = chain(false);
    const b = new Builder(w);
    const c = b.constant(0, 3, [[V('A'), 4]]);
    b.wire('green', c, w.getEntity(w.getAllWires()[0].toEntityId)!, 'io', 'input');
    w.touch();
    const r = stopwatch(w, { entityId: c.id, connectorId: W.CircuitGreen }, output);
    expect(r.source).toBe('blank');
    expect(r).toMatchObject({ timed: 1, times: [2], missed: 0 });
  });

  it('tells when a change never reaches the output', () => {
    const { w, input, output } = chain();
    const r = stopwatch(w, output, input);
    expect(r.path).toBeUndefined();
    expect(r.times).toEqual([]);
    expect(r.missed).toBe(r.timed);
    expect(r.timed).toBeGreaterThan(0);
  });

  it('says so when nothing comes in at the input', () => {
    const { w, input, output } = chain(false);
    const r = stopwatch(w, input, output);
    expect(r).toMatchObject({ source: 'none', timed: 0 });
    expect(r.note).toMatch(/stimulus/);
  });

  it('finds the effect of a change among a clock that keeps changing', () => {
    const w = new SimulationWorld();
    const b = new Builder(w);
    const input = b.pole(0, 0);
    // a clock T on the same wire as the input; the decider passes A on only while T is even
    const one = b.constant(0, 3, [[V('T'), 1]]);
    const clock = b.decider(2, 3, { conditions: [{ first_signal: V('T'), comparator: '<', constant: 1000 }], outputs: [{ signal: V('T'), copy_count_from_input: true }] });
    b.wire('green', one, clock, 'io', 'input').wire('red', clock, clock, 'output', 'input');
    const pass = b.arithmetic(4, 0, { first_signal: V('A'), operation: '+', second_constant: 0, output_signal: V('A') });
    const output = b.pole(7, 0);
    b.wire('red', input, pass, 'io', 'input').wire('red', clock, pass, 'output', 'input').wire('red', pass, output, 'output', 'io');
    const tc = createCase('A');
    tc.duration = 40;
    tc.stimuli.push({ id: 's', enabled: true, target: { entityId: input.id, connectorId: W.CircuitRed }, signals: [{ signal: V('A'), count: 3 }], schedule: { from: 15 } });
    w.bench.cases.push(tc);
    w.bench.activeCaseId = tc.id;
    w.touch();
    // the input's network carries T too, so it changes every tick; only A's arrival changes the output
    const r = stopwatch(w, { entityId: input.id, connectorId: W.CircuitRed }, { entityId: output.id, connectorId: W.CircuitRed });
    expect(r.timed).toBe(30);
    expect(r.times.every((t) => t === 1)).toBe(true);
    expect(r.times.length).toBeGreaterThan(0);
  });
});
