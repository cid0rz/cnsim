import { describe, expect, it } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { createCase } from '../src/core/engine/test-bench.js';
import { WireConnectorId as W } from '../src/core/graph/connector.js';
import { buildStats, measureArea, measureBlueprint, mergeTiming, robustDelays, timingOf } from '../src/core/metrics.js';
import { buildChallenge, measureSolution, setupChallenge, shiftCase } from '../src/core/challenge.js';
import { PUZZLE_LEVELS, setupLevel, measureLevel } from '../src/minigame/puzzle-definitions.js';
import { SOLUTIONS } from '../src/minigame/solutions.js';
import { Builder, V } from '../src/minigame/builder.js';

const same = (n: number, v = 'a') => Array.from({ length: n }, () => v);

describe('timing of a run', () => {
  it('times the reaction and the settling, and counts one-tick values', () => {
    const inputs = ['a', 'a', 'a', 'b', 'b', 'b', 'b', 'b', 'b', 'b'];
    const outputs = ['0', '0', '0', '0', '1', '2', '2', '2', '2', '2'];
    const t = timingOf(inputs, outputs, [0, 0, 0, 2, 2, 2, 2, 2, 2, 2]);
    expect(t.changes).toBe(2);
    expect(t.reaction).toEqual({ worst: 1, best: 1 });
    // settled from the start, and 2 ticks after the change
    expect(t.settle).toEqual({ worst: 2, best: 0 });
    expect(t.flicker).toBe(1);
    expect(t.unsettled).toBe(0);
    expect(t.cost).toEqual({ average: 1.4, peak: 2 });
  });

  it('tells a repeating output from one that never settles', () => {
    const clock = Array.from({ length: 40 }, (_, i) => String(i % 4));
    expect(timingOf(same(40), clock, same(40).map(() => 1))).toMatchObject({ cycle: 4, unsettled: 0, settle: undefined });
    const counting = Array.from({ length: 40 }, (_, i) => String(i));
    expect(timingOf(same(40), counting, same(40).map(() => 1))).toMatchObject({ cycle: undefined, unsettled: 1 });
    // a constant output is settled, not a cycle of one
    expect(timingOf(same(40), same(40, 'x'), same(40).map(() => 0))).toMatchObject({ cycle: undefined, settle: { worst: 0, best: 0 } });
  });

  it('does not judge inputs that change faster than the outputs can show', () => {
    const inputs = ['a', 'b', 'a', 'b', 'a', 'b'];
    const outputs = ['0', '0', '1', '0', '1', '0'];
    expect(timingOf(inputs, outputs, same(6).map(() => 0)).unsettled).toBe(0);
  });

  it('puts runs together', () => {
    const a = timingOf(['a', 'a', 'b', 'b', 'b', 'b', 'b'], ['0', '0', '0', '1', '1', '1', '1'], [1, 1, 1, 1, 1, 1, 1]);
    const b = timingOf(['a', 'a', 'b', 'b', 'b', 'b', 'b', 'b'], ['0', '0', '0', '0', '0', '1', '1', '1'], [3, 3, 3, 3, 3, 3, 3, 3]);
    const both = mergeTiming([a, b])!;
    expect(both.reaction).toEqual({ worst: 3, best: 1 });
    expect(both.ticks).toBe(15);
    expect(both.cost.average).toBeCloseTo((7 * 1 + 8 * 3) / 15);
    expect(both.cost.peak).toBe(3);
    expect(mergeTiming([])).toBeUndefined();
  });
});

describe('measuring part of a board', () => {
  it('counts what is built and the rectangle around it', () => {
    const w = new SimulationWorld();
    const b = new Builder(w);
    const a = b.arithmetic(0, 0, { first_signal: V('A'), operation: '*', second_constant: 2, output_signal: V('B') });
    const d = b.decider(0, 3, { conditions: [{ first_signal: V('B'), comparator: '>', constant: 0 }], outputs: [{ signal: V('C'), copy_count_from_input: false, constant: 1 }] });
    const l = b.lamp(5, 3);
    b.wire('red', a, d, 'output', 'input').wire('green', d, l, 'output', 'io');
    expect(buildStats(w, [a.id, d.id, l.id])).toEqual({ entities: 3, combinators: 2, wires: 2, width: 6, height: 4 });
    expect(buildStats(w, [a.id])).toEqual({ entities: 1, combinators: 1, wires: 1, width: 2, height: 1 });
    expect(buildStats(w, [])).toMatchObject({ entities: 0, width: 0 });
  });

  it('runs it with the active test case, whose stimuli are its inputs', () => {
    const w = new SimulationWorld();
    const b = new Builder(w);
    const a = b.arithmetic(0, 0, { first_signal: V('A'), operation: '*', second_constant: 2, output_signal: V('B') });
    const d = b.decider(3, 0, { conditions: [{ first_signal: V('B'), comparator: '>', constant: 4 }], outputs: [{ signal: V('C'), copy_count_from_input: false, constant: 1 }] });
    b.wire('red', a, d, 'output', 'input');
    const tc = createCase('pulse');
    tc.duration = 40;
    tc.stimuli.push({ id: 's', enabled: true, target: { entityId: a.id, connectorId: W.CombinatorInputRed }, signals: [{ signal: V('A'), count: 5 }], schedule: { from: 10, to: 20 } });
    w.bench.cases.push(tc);
    w.bench.activeCaseId = tc.id;
    w.touch();
    const m = measureArea(w, [a.id, d.id]);
    expect(m.note).toMatch(/pulse/);
    // the arithmetic answers in a tick, the decider a tick later; both settle by then
    expect(m.timing).toMatchObject({ changes: 3, reaction: { worst: 1, best: 1 }, settle: { worst: 2 }, unsettled: 0, flicker: 0 });
    expect(m.timing!.cost.peak).toBe(2);
    // the board itself has not moved
    expect(w.currentTick).toBe(0);
  });

  it('runs by itself when no test drives it, and finds clocks', () => {
    const level = PUZZLE_LEVELS.find((l) => l.id === 'clock-60')!;
    const w = new SimulationWorld();
    setupLevel(w, level);
    SOLUTIONS[level.id](new Builder(w));
    w.resetSimulation();
    const m = measureArea(w, Array.from(w.entities.keys()));
    expect(m.note).toMatch(/by itself/);
    expect(m.timing).toMatchObject({ cycle: 60, unsettled: 0 });
  });

  it('measures a blueprint', () => {
    const w = new SimulationWorld();
    const b = new Builder(w);
    const a = b.arithmetic(0, 0, { first_signal: V('A'), operation: '*', second_constant: 2, output_signal: V('B') });
    const c = b.constant(-2, 0, [[V('A'), 3]]);
    b.wire('red', c, a, 'io', 'input');
    const m = measureBlueprint(w.toBlueprintData());
    expect(m.build).toMatchObject({ entities: 2, combinators: 2, wires: 1, width: 4, height: 1 });
    expect(m.timing).toMatchObject({ unsettled: 0, cost: { peak: 1 } });
    expect(() => measureBlueprint({ entities: [] })).toThrow();
  });
});

describe('the figures of a challenge solution', () => {
  for (const level of PUZZLE_LEVELS) {
    it(`${level.title}: the reference solution passes, starts later and settles`, () => {
      const w = new SimulationWorld();
      setupLevel(w, level);
      SOLUTIONS[level.id](new Builder(w));
      w.resetSimulation();
      const s = measureLevel(w, level);
      expect(s.correct).toBe(true);
      expect(s.robust).toMatchObject({ passed: true });
      expect(s.timing!.unsettled).toBe(0);
      // fixtures are not counted as built
      expect(s.build.entities).toBe(Array.from(w.entities.values()).filter((e) => !e.locked).length);
      if (level.id === 'clock-60' || level.id === 'blinker') expect(s.timing!.cycle).toBe(60);
    });
  }

  it('starts the tests at the same few later ticks for a challenge', () => {
    expect(robustDelays('x')).toEqual(robustDelays('x'));
    expect(robustDelays('x').slice(0, 4)).toEqual([1, 2, 7, 60]);
    const late = shiftCase({ id: 't', name: 't', duration: 10, stimuli: [{ id: 's', enabled: true, target: { entityId: 1, connectorId: 1 }, signals: [], schedule: { from: 0, to: 5 } }], checks: [{ id: 'k', enabled: true, target: { entityId: 1, connectorId: 1 }, mode: 'lamp', comparator: '=', value: 1, from: 3 }] }, 7);
    expect(late).toMatchObject({ duration: 17, stimuli: [{ schedule: { from: 7, to: 12 } }], checks: [{ from: 10, to: undefined }] });
  });

  /** A lamp that has to stay off until S comes, then light: a solution may only cheat it with a clock. */
  function lampChallenge() {
    const w = new SimulationWorld();
    const b = new Builder(w);
    const input = b.pole(0, 0, { name: 'Input' });
    const lamp = b.lamp(6, 0, { first_signal: V('S'), comparator: '>', constant: 0 });
    b.wire('red', input, lamp);
    const tc = createCase('lights on S');
    tc.duration = 70;
    tc.stimuli.push({ id: 's', enabled: true, target: { entityId: input.id, connectorId: W.CircuitRed }, signals: [{ signal: V('S'), count: 1 }], schedule: { from: 40 } });
    tc.checks.push({ id: 'off', enabled: true, target: { entityId: lamp.id, connectorId: W.CircuitRed }, mode: 'lamp', comparator: '=', value: 0, from: 2, to: 39 });
    tc.checks.push({ id: 'on', enabled: true, target: { entityId: lamp.id, connectorId: W.CircuitRed }, mode: 'lamp', comparator: '=', value: 1, from: 45, to: 70 });
    w.bench.cases.push(tc);
    w.touch();
    const def = buildChallenge(w, { title: 'Lamp', difficulty: 'Beginner', description: '', objective: '', hints: [] }, [tc.id]);
    const player = new SimulationWorld();
    setupChallenge(player, def);
    return { def, player, input: player.getEntity(input.id)!, lamp: player.getEntity(lamp.id)! };
  }

  it('passes a fair solution at every start', () => {
    const { def, player, input, lamp } = lampChallenge();
    new Builder(player).wire('red', input, lamp);
    player.touch();
    const s = measureSolution(player, def);
    expect(s.correct).toBe(true);
    expect(s.robust).toMatchObject({ passed: true });
    expect(s.build).toMatchObject({ entities: 0, combinators: 0, wires: 1 });
    // only the lamp's own tick: it lights the tick after its wire changes
    expect(s.timing).toMatchObject({ reaction: { worst: 1, best: 1 }, unsettled: 0 });
  });

  it('finds a solution that only works on time', () => {
    const { def, player, lamp } = lampChallenge();
    // a counter that lights the lamp at tick 42 whatever comes in
    const b = new Builder(player);
    const one = b.constant(0, 3, [[V('T'), 1]]);
    const count = b.decider(2, 3, { conditions: [{ first_signal: V('T'), comparator: '<', constant: 1000000 }], outputs: [{ signal: V('T'), copy_count_from_input: true }] });
    const when = b.decider(5, 3, { conditions: [{ first_signal: V('T'), comparator: '≥', constant: 41 }], outputs: [{ signal: V('S'), copy_count_from_input: false, constant: 1 }] });
    b.wire('green', one, count, 'io', 'input').wire('red', count, count, 'output', 'input').wire('red', count, when, 'output', 'input').wire('green', when, lamp, 'output', 'io');
    player.touch();
    const s = measureSolution(player, def);
    expect(s.correct).toBe(true);
    expect(s.robust).toMatchObject({ passed: false, failed: { delay: 7, test: 'lights on S' } });
    expect(s.build).toMatchObject({ entities: 3, combinators: 3, wires: 4 });
  });

  it('does not try later starts of a solution that fails', () => {
    const { def, player } = lampChallenge();
    const s = measureSolution(player, def);
    expect(s.correct).toBe(false);
    expect(s.robust).toBeUndefined();
  });
});
