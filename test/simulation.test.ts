import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { ConstantCombinator } from '../src/core/entities/constant-combinator.js';
import { ArithmeticCombinator } from '../src/core/entities/arithmetic-combinator.js';
import { DeciderCombinator } from '../src/core/entities/decider-combinator.js';
import { SelectorCombinator } from '../src/core/entities/selector-combinator.js';
import { SmallLamp } from '../src/core/entities/small-lamp.js';
import { Radar } from '../src/core/entities/passive.js';
import { WireConnectorId as W } from '../src/core/graph/connector.js';
import { INT32_MAX, INT32_MIN, addInt32, divInt32, modInt32, mulInt32 } from '../src/core/math/int32.js';
import { SignalID, SIGNAL_EACH, SIGNAL_EVERYTHING, SIGNAL_ANYTHING, getSignal } from '../src/core/types/signal.js';
import { decodeBlueprintString, encodeBlueprintString } from '../src/core/blueprint/decoder.js';

const V = (n: string): SignalID => ({ type: 'virtual', name: `signal-${n}` });
const I = (n: string): SignalID => ({ type: 'item', name: n });

function constant(world: SimulationWorld, id: number, filters: [SignalID, number][]) {
  const c = new ConstantCombinator(id, { x: id * 2, y: 0 }, 0, [
    { enabled: true, filters: filters.map(([signal, count]) => ({ signal, count })) }
  ]);
  world.addEntity(c);
  return c;
}

function out(world: SimulationWorld, id: number): Record<string, number> {
  return (world.getEntity(id) as any).currentOutput();
}

describe('int32 math', () => {
  it('wraps and handles division edge cases like Factorio', () => {
    expect(addInt32(INT32_MAX, 1)).toBe(INT32_MIN);
    expect(mulInt32(65536, 65536)).toBe(0);
    expect(divInt32(100, 0)).toBe(0);
    expect(divInt32(-21, 10)).toBe(-2);
    expect(divInt32(INT32_MIN, -1)).toBe(INT32_MIN);
    expect(modInt32(-13, 3)).toBe(-1);
    expect(modInt32(13, -3)).toBe(1);
  });
});

describe('wire networks', () => {
  it('sums all transmitters on the same network', () => {
    const w = new SimulationWorld();
    constant(w, 1, [[I('iron-plate'), 50]]);
    constant(w, 2, [[I('iron-plate'), 35]]);
    w.addWire(1, W.CircuitRed, 2, W.CircuitRed);
    expect(getSignal(w.getNetworkSignals(1, W.CircuitRed), I('iron-plate'))).toBe(85);
  });

  it('keeps red and green networks isolated', () => {
    const w = new SimulationWorld();
    constant(w, 1, [[V('A'), 1]]);
    constant(w, 2, [[V('A'), 2]]);
    w.addWire(1, W.CircuitRed, 2, W.CircuitRed);
    constant(w, 3, [[V('A'), 10]]);
    w.addWire(3, W.CircuitGreen, 2, W.CircuitGreen);
    expect(getSignal(w.getNetworkSignals(2, W.CircuitRed), V('A'))).toBe(3);
    expect(getSignal(w.getNetworkSignals(2, W.CircuitGreen), V('A'))).toBe(12);
  });

  it('rejects wires between different colours', () => {
    const w = new SimulationWorld();
    constant(w, 1, []);
    constant(w, 2, []);
    expect(w.addWire(1, W.CircuitRed, 2, W.CircuitGreen)).toBeUndefined();
  });

  it('links all radars into one wireless channel per colour', () => {
    const w = new SimulationWorld();
    constant(w, 1, [[V('R'), 7]]);
    w.addEntity(new Radar(2, { x: 0, y: 5 }));
    w.addEntity(new Radar(3, { x: 40, y: 5 }));
    w.addWire(1, W.CircuitRed, 2, W.CircuitRed);
    expect(getSignal(w.getNetworkSignals(3, W.CircuitRed), V('R'))).toBe(7);
    expect(getSignal(w.getNetworkSignals(3, W.CircuitGreen), V('R'))).toBe(0);
  });
});

describe('arithmetic combinator', () => {
  it('has exactly one tick of latency', () => {
    const w = new SimulationWorld();
    constant(w, 1, [[V('A'), 5]]);
    w.addEntity(new ArithmeticCombinator(2, { x: 4, y: 0 }, 0, { first_signal: V('A'), operation: '*', second_constant: 3, output_signal: V('B') }));
    w.addWire(1, W.CircuitRed, 2, W.CombinatorInputRed);
    expect(out(w, 2)).toEqual({});
    w.step();
    expect(out(w, 2)).toEqual({ 'virtual:signal-B': 15 });
  });

  it('builds a clock with a feedback loop (A = A + 1) and supports time travel', () => {
    const w = new SimulationWorld();
    constant(w, 1, [[V('dot'), 1]]);
    w.addEntity(new ArithmeticCombinator(2, { x: 4, y: 0 }, 0, { first_signal: V('A'), operation: '+', second_signal: V('dot'), output_signal: V('A') }));
    w.addWire(1, W.CircuitGreen, 2, W.CombinatorInputGreen);
    w.addWire(2, W.CombinatorOutputRed, 2, W.CombinatorInputRed);
    const a = () => getSignal(w.getNetworkSignals(2, W.CombinatorOutputRed), V('A'));
    w.step();
    expect(a()).toBe(1);
    w.step();
    w.step();
    expect(a()).toBe(3);
    w.stepBackward();
    expect(a()).toBe(2);
    expect(w.currentTick).toBe(2);
    w.step();
    expect(a()).toBe(3);
  });

  it('EACH input with EACH output applies per signal; specific output sums', () => {
    const w = new SimulationWorld();
    constant(w, 1, [[I('iron-plate'), 10], [I('copper-plate'), 4]]);
    w.addEntity(new ArithmeticCombinator(2, { x: 4, y: 0 }, 0, { first_signal: SIGNAL_EACH, operation: '*', second_constant: 2, output_signal: SIGNAL_EACH }));
    w.addEntity(new ArithmeticCombinator(3, { x: 6, y: 0 }, 0, { first_signal: SIGNAL_EACH, operation: '+', second_constant: 1, output_signal: V('S') }));
    w.addWire(1, W.CircuitRed, 2, W.CombinatorInputRed);
    w.addWire(1, W.CircuitRed, 3, W.CombinatorInputRed);
    w.step();
    expect(out(w, 2)).toEqual({ 'item:iron-plate': 20, 'item:copper-plate': 8 });
    expect(out(w, 3)).toEqual({ 'virtual:signal-S': 16 });
  });

  it('EACH on the right-hand side', () => {
    const w = new SimulationWorld();
    constant(w, 1, [[V('A'), 4], [V('B'), 5]]);
    w.addEntity(new ArithmeticCombinator(2, { x: 4, y: 0 }, 0, { first_constant: 100, operation: '-', second_signal: SIGNAL_EACH, output_signal: SIGNAL_EACH }));
    w.addWire(1, W.CircuitRed, 2, W.CombinatorInputRed);
    w.step();
    expect(out(w, 2)).toEqual({ 'virtual:signal-A': 96, 'virtual:signal-B': 95 });
  });

  it('respects per-operand network selection (2.0)', () => {
    const w = new SimulationWorld();
    constant(w, 1, [[V('A'), 10]]); // red
    constant(w, 3, [[V('A'), 3]]); // green
    w.addEntity(new ArithmeticCombinator(2, { x: 4, y: 0 }, 0, {
      first_signal: V('A'), first_signal_networks: { red: true, green: false },
      operation: '-',
      second_signal: V('A'), second_signal_networks: { red: false, green: true },
      output_signal: V('D')
    }));
    w.addWire(1, W.CircuitRed, 2, W.CombinatorInputRed);
    w.addWire(3, W.CircuitGreen, 2, W.CombinatorInputGreen);
    w.step();
    expect(out(w, 2)).toEqual({ 'virtual:signal-D': 7 });
  });
});

describe('decider combinator', () => {
  function decider(w: SimulationWorld, id: number, params: any) {
    w.addEntity(new DeciderCombinator(id, { x: 4, y: 0 }, 0, params));
    w.addWire(1, W.CircuitRed, id, W.CombinatorInputRed);
    w.step();
    return out(w, id);
  }

  it('Everything / Anything wildcards', () => {
    const w = new SimulationWorld();
    constant(w, 1, [[I('iron-plate'), 100], [I('copper-plate'), 200]]);
    expect(decider(w, 2, { conditions: [{ first_signal: SIGNAL_EVERYTHING, comparator: '>', constant: 50 }], outputs: [{ signal: V('check'), copy_count_from_input: false, constant: 1 }] }))
      .toEqual({ 'virtual:signal-check': 1 });
    expect(decider(w, 3, { conditions: [{ first_signal: SIGNAL_EVERYTHING, comparator: '>', constant: 150 }], outputs: [{ signal: V('check'), copy_count_from_input: false }] }))
      .toEqual({});
    expect(decider(w, 4, { conditions: [{ first_signal: SIGNAL_ANYTHING, comparator: '>', constant: 150 }], outputs: [{ signal: V('check'), copy_count_from_input: false }] }))
      .toEqual({ 'virtual:signal-check': 1 });
  });

  it('Everything is vacuously true on an empty network, Anything is false', () => {
    const w = new SimulationWorld();
    constant(w, 1, []);
    expect(decider(w, 2, { conditions: [{ first_signal: SIGNAL_EVERYTHING, comparator: '=', constant: 5 }], outputs: [{ signal: V('A'), copy_count_from_input: false }] })).toEqual({ 'virtual:signal-A': 1 });
    expect(decider(w, 3, { conditions: [{ first_signal: SIGNAL_ANYTHING, comparator: '=', constant: 5 }], outputs: [{ signal: V('A'), copy_count_from_input: false }] })).toEqual({});
  });

  it('AND binds tighter than OR (OR of AND-groups)', () => {
    // A=1, B=0, C=1 : (A>0 AND B>0) OR C>0  => true
    //                 A>0 AND (B>0 OR C>0) would also be true, so use a distinguishing case:
    // A=0, B=0, C=1 : A>0 AND B>0 OR C>0 => (false) OR true => true ; left-to-right ((A AND B) OR C) also true
    // A=0, B=1, C=1 : A>0 OR B>0 AND C>0 => false OR (true AND true) => true;
    // A=1, B=0, C=0 : A>0 OR B>0 AND C>0 => true OR (false) => true ; left-to-right (A OR B) AND C => false
    const w = new SimulationWorld();
    constant(w, 1, [[V('A'), 1]]);
    const res = decider(w, 2, {
      conditions: [
        { first_signal: V('A'), comparator: '>', constant: 0 },
        { first_signal: V('B'), comparator: '>', constant: 0, compare_type: 'or' },
        { first_signal: V('C'), comparator: '>', constant: 0, compare_type: 'and' }
      ],
      outputs: [{ signal: V('X'), copy_count_from_input: false, constant: 1 }]
    });
    expect(res).toEqual({ 'virtual:signal-X': 1 });
  });

  it('compare_type defaults to OR', () => {
    const w = new SimulationWorld();
    constant(w, 1, [[V('B'), 1]]);
    expect(decider(w, 2, {
      conditions: [
        { first_signal: V('A'), comparator: '>', constant: 0 },
        { first_signal: V('B'), comparator: '>', constant: 0 }
      ],
      outputs: [{ signal: V('X'), copy_count_from_input: false }]
    })).toEqual({ 'virtual:signal-X': 1 });
  });

  it('copies input counts, with networks selecting the source wire', () => {
    const w = new SimulationWorld();
    constant(w, 1, [[V('A'), 5]]);
    constant(w, 5, [[V('A'), 100]]);
    w.addEntity(new DeciderCombinator(2, { x: 4, y: 0 }, 0, {
      conditions: [{ first_signal: V('A'), comparator: '>', constant: 0 }],
      outputs: [
        { signal: V('A'), copy_count_from_input: true },
        { signal: V('G'), copy_count_from_input: false, constant: 7 }
      ]
    }));
    w.addEntity(new DeciderCombinator(3, { x: 6, y: 0 }, 0, {
      conditions: [{ first_signal: V('A'), comparator: '>', constant: 0 }],
      outputs: [{ signal: V('A'), copy_count_from_input: true, networks: { red: false, green: true } }]
    }));
    for (const id of [2, 3]) {
      w.addWire(1, W.CircuitRed, id, W.CombinatorInputRed);
      w.addWire(5, W.CircuitGreen, id, W.CombinatorInputGreen);
    }
    w.step();
    expect(out(w, 2)).toEqual({ 'virtual:signal-A': 105, 'virtual:signal-G': 7 });
    expect(out(w, 3)).toEqual({ 'virtual:signal-A': 100 });
  });

  it('EACH filters signals; EACH output passes values, specific output sums', () => {
    const w = new SimulationWorld();
    constant(w, 1, [[I('iron-plate'), 10], [I('copper-plate'), 60], [I('coal'), 80]]);
    expect(decider(w, 2, { conditions: [{ first_signal: SIGNAL_EACH, comparator: '>', constant: 50 }], outputs: [{ signal: SIGNAL_EACH, copy_count_from_input: true }] }))
      .toEqual({ 'item:copper-plate': 60, 'item:coal': 80 });
    expect(decider(w, 3, { conditions: [{ first_signal: SIGNAL_EACH, comparator: '>', constant: 50 }], outputs: [{ signal: V('N'), copy_count_from_input: false }] }))
      .toEqual({ 'virtual:signal-N': 2 });
    expect(decider(w, 4, { conditions: [{ first_signal: SIGNAL_EACH, comparator: '>', constant: 50 }], outputs: [{ signal: V('N'), copy_count_from_input: true }] }))
      .toEqual({ 'virtual:signal-N': 140 });
  });

  it('Everything output copies all inputs', () => {
    const w = new SimulationWorld();
    constant(w, 1, [[V('A'), 3], [V('B'), -2]]);
    expect(decider(w, 2, { conditions: [{ first_signal: V('A'), comparator: '=', constant: 3 }], outputs: [{ signal: SIGNAL_EVERYTHING, copy_count_from_input: true }] }))
      .toEqual({ 'virtual:signal-A': 3, 'virtual:signal-B': -2 });
  });

  it('SR latch holds state', () => {
    // Decider: S > R -> S (input count) with output looped to input.
    const w = new SimulationWorld();
    const set = constant(w, 1, []);
    w.addEntity(new DeciderCombinator(2, { x: 4, y: 0 }, 0, {
      conditions: [{ first_signal: V('S'), comparator: '>', second_signal: V('R') }],
      outputs: [{ signal: V('S'), copy_count_from_input: false, constant: 1 }]
    }));
    w.addWire(1, W.CircuitGreen, 2, W.CombinatorInputGreen);
    w.addWire(2, W.CombinatorOutputRed, 2, W.CombinatorInputRed);
    const s = () => getSignal(out(w, 2), V('S'));
    w.run(3);
    expect(s()).toBe(0);
    set.sections[0].filters = [{ signal: V('S'), count: 1 }];
    w.touch();
    w.run(2);
    set.sections[0].filters = [];
    w.touch();
    w.run(5);
    expect(s()).toBe(1);
    set.sections[0].filters = [{ signal: V('R'), count: 5 }];
    w.touch();
    w.run(2);
    set.sections[0].filters = [];
    w.touch();
    w.run(5);
    expect(s()).toBe(0);
  });
});

describe('selector combinator', () => {
  function sel(params: any, filters: [SignalID, number][] = [[I('iron-plate'), 300], [I('copper-plate'), 900], [I('steel-plate'), 150]]) {
    const w = new SimulationWorld();
    constant(w, 1, filters);
    w.addEntity(new SelectorCombinator(2, { x: 4, y: 0 }, 0, params));
    w.addWire(1, W.CircuitRed, 2, W.CombinatorInputRed);
    w.step();
    return { w, o: out(w, 2) };
  }

  it('select uses a 0-based index, descending by default', () => {
    expect(sel({ operation: 'select', select_max: true, index_constant: 0 }).o).toEqual({ 'item:copper-plate': 900 });
    expect(sel({ operation: 'select', select_max: true, index_constant: 1 }).o).toEqual({ 'item:iron-plate': 300 });
    expect(sel({ operation: 'select', select_max: false, index_constant: 0 }).o).toEqual({ 'item:steel-plate': 150 });
    expect(sel({ operation: 'select', index_constant: 5 }).o).toEqual({});
  });

  it('count outputs number of distinct inputs', () => {
    expect(sel({ operation: 'count', count_signal: V('C') }).o).toEqual({ 'virtual:signal-C': 3 });
  });

  it('stack-size outputs stack sizes for items only', () => {
    expect(sel({ operation: 'stack-size' }, [[I('iron-plate'), 1], [I('electronic-circuit'), 5], [V('A'), 3]]).o)
      .toEqual({ 'item:iron-plate': 100, 'item:electronic-circuit': 200 });
  });

  it('random is deterministic across resets', () => {
    const run = () => {
      const { w } = sel({ operation: 'random', random_update_interval: 1 });
      const seq: string[] = [];
      for (let i = 0; i < 10; i++) {
        w.step();
        seq.push(Object.keys(out(w, 2))[0]);
      }
      return seq.join(',');
    };
    expect(run()).toBe(run());
  });
});

describe('lamp', () => {
  it('switches one tick after the network changes and colours at once', () => {
    const w = new SimulationWorld();
    const c = constant(w, 1, [[V('A'), 5]]);
    const lamp = new SmallLamp(2, { x: 4, y: 0 }, 0, { first_signal: V('A'), comparator: '>', constant: 3 });
    lamp.useColors = true;
    w.addEntity(lamp);
    w.addWire(1, W.CircuitRed, 2, W.CircuitRed);
    // before the first tick the lamp has seen nothing
    expect(lamp.isActive).toBe(false);
    w.step();
    expect(lamp.isActive).toBe(true);
    c.sections[0].filters = [{ signal: V('A'), count: 1 }];
    w.touch();
    expect(lamp.isActive).toBe(true);
    w.step();
    expect(lamp.isActive).toBe(false);
    c.sections[0].filters = [{ signal: V('A'), count: 9 }, { signal: V('blue'), count: 1 }];
    w.run(2);
    expect(lamp.isActive).toBe(true);
    expect(lamp.activeColor).toBe('#3b82f6');
    c.sections[0].filters.push({ signal: V('green'), count: 1 });
    w.touch();
    expect(lamp.activeColor).toBe('#34d399'); // green has priority over blue
  });

  it('unwired lamp is on', () => {
    const w = new SimulationWorld();
    const lamp = new SmallLamp(1, { x: 0, y: 0 }, 0, { first_signal: V('A'), comparator: '>', constant: 3 });
    w.addEntity(lamp);
    expect(lamp.isActive).toBe(true);
  });

  it('stepping back restores the delayed state', () => {
    const w = new SimulationWorld();
    const c = constant(w, 1, [[V('A'), 5]]);
    const lamp = new SmallLamp(2, { x: 4, y: 0 }, 0, { first_signal: V('A'), comparator: '>', constant: 3 });
    w.addEntity(lamp);
    w.addWire(1, W.CircuitRed, 2, W.CircuitRed);
    w.run(2);
    c.enabled = false;
    w.touch();
    w.run(2);
    expect(lamp.isActive).toBe(false);
    w.stepBackward();
    w.stepBackward();
    expect(w.currentTick).toBe(2);
    expect(lamp.isActive).toBe(true);
    w.resetSimulation();
    expect(lamp.isActive).toBe(false);
  });
});

describe('breakpoints', () => {
  it('stops a run when the condition is met', () => {
    const w = new SimulationWorld();
    constant(w, 1, [[V('dot'), 1]]);
    w.addEntity(new ArithmeticCombinator(2, { x: 4, y: 0 }, 0, { first_signal: V('A'), operation: '+', second_signal: V('dot'), output_signal: V('A') }));
    w.addWire(1, W.CircuitGreen, 2, W.CombinatorInputGreen);
    w.addWire(2, W.CombinatorOutputRed, 2, W.CombinatorInputRed);
    w.breakpoints.push({ id: 'b', entityId: 2, connectorId: W.CombinatorOutputRed, signal: V('A'), comparator: '≥', value: 42, enabled: true });
    const r = w.run(1000);
    expect(r.breakpoint?.id).toBe('b');
    expect(w.currentTick).toBe(42);
  });
});

describe('blueprints', () => {
  it('encodes and decodes blueprint strings', () => {
    const data = { blueprint: { item: 'blueprint', label: 'x', entities: [] } };
    const s = encodeBlueprintString(data);
    expect(s.startsWith('0')).toBe(true);
    expect(decodeBlueprintString(s)).toEqual(data);
  });

  it('round-trips a 2.0 circuit through a blueprint string', () => {
    const w = new SimulationWorld();
    constant(w, 1, [[V('dot'), 1], [I('iron-plate'), 3]]);
    w.addEntity(new ArithmeticCombinator(2, { x: 4.5, y: 1 }, 4, { first_signal: V('A'), operation: '+', second_signal: V('dot'), output_signal: V('A') }));
    w.addEntity(new DeciderCombinator(3, { x: 7.5, y: 1 }, 0, {
      conditions: [
        { first_signal: V('A'), comparator: '>', constant: 10 },
        { first_signal: V('B'), comparator: '≠', second_signal: V('C'), compare_type: 'and', first_signal_networks: { red: true, green: false } }
      ],
      outputs: [{ signal: SIGNAL_EACH, copy_count_from_input: true, networks: { red: false, green: true } }]
    }));
    w.addWire(1, W.CircuitGreen, 2, W.CombinatorInputGreen);
    w.addWire(2, W.CombinatorOutputRed, 2, W.CombinatorInputRed);
    w.addWire(2, W.CombinatorOutputGreen, 3, W.CombinatorInputGreen);

    const str = w.exportBlueprint('test');
    const root = decodeBlueprintString(str);
    expect(root.blueprint!.wires).toHaveLength(3);
    const dec = root.blueprint!.entities!.find((e) => e.name === 'decider-combinator')!;
    expect(dec.control_behavior.decider_conditions.conditions[1].compare_type).toBe('and');
    expect(dec.control_behavior.decider_conditions.conditions[0].constant).toBe(10);
    const cc = root.blueprint!.entities!.find((e) => e.name === 'constant-combinator')!;
    expect(cc.control_behavior.sections.sections[0].filters[0]).toMatchObject({ type: 'virtual', name: 'signal-dot', count: 1 });
    expect(cc.control_behavior.sections.sections[0].filters[1].type).toBeUndefined();

    const w2 = new SimulationWorld();
    w2.loadBlueprint(str);
    expect(w2.entities.size).toBe(3);
    expect(w2.getAllWires()).toHaveLength(3);
    w2.run(5);
    const ac = [...w2.entities.values()].find((e) => e.name === 'arithmetic-combinator')!;
    expect(ac.direction).toBe(4);
    expect(getSignal((ac as any).currentOutput(), V('A'))).toBe(5);
    const dc = [...w2.entities.values()].find((e) => e.name === 'decider-combinator') as DeciderCombinator;
    expect(dc.params.conditions[1].first_signal_networks).toEqual({ red: true, green: false });
    expect(dc.params.outputs[0].networks).toEqual({ red: false, green: true });
  });

  it('imports Factorio 1.1 connections, directions and constants', () => {
    const bp = {
      blueprint: {
        item: 'blueprint',
        version: 281479278886912, // 1.1.x
        entities: [
          {
            entity_number: 1, name: 'constant-combinator', position: { x: 0.5, y: 0.5 }, direction: 2,
            control_behavior: { filters: [{ signal: { type: 'virtual', name: 'signal-A' }, count: 4, index: 1 }] },
            connections: { '1': { red: [{ entity_id: 2, circuit_id: 1 }] } }
          },
          {
            entity_number: 2, name: 'arithmetic-combinator', position: { x: 2, y: 0.5 }, direction: 2,
            control_behavior: { arithmetic_conditions: { first_signal: { type: 'virtual', name: 'signal-A' }, constant: 10, operation: '*', output_signal: { type: 'virtual', name: 'signal-B' } } },
            connections: { '1': { red: [{ entity_id: 1 }] }, '2': { green: [{ entity_id: 3, circuit_id: 1 }] } }
          },
          {
            entity_number: 3, name: 'small-lamp', position: { x: 4.5, y: 0.5 },
            control_behavior: { circuit_condition: { first_signal: { type: 'virtual', name: 'signal-B' }, constant: 30, comparator: '>' } },
            connections: { '1': { green: [{ entity_id: 2, circuit_id: 2 }] } }
          }
        ]
      }
    };
    const w = new SimulationWorld();
    w.loadBlueprint(JSON.stringify(bp));
    expect(w.getAllWires()).toHaveLength(2);
    expect(w.getEntity(2)!.direction).toBe(4);
    const lamp = w.getEntity(3) as SmallLamp;
    expect(lamp.isActive).toBe(false);
    w.step();
    expect(getSignal(w.getNetworkSignals(3, W.CircuitGreen), V('B'))).toBe(40);
    w.step();
    expect(lamp.isActive).toBe(true);
  });

  it('defaults missing signal type to item (2.0 format)', () => {
    const bp = {
      blueprint: {
        version: 562949955256320,
        entities: [
          { entity_number: 1, name: 'constant-combinator', position: { x: 0.5, y: 0.5 },
            control_behavior: { sections: { sections: [{ index: 1, filters: [{ index: 1, name: 'iron-plate', quality: 'normal', comparator: '=', count: 9 }, { index: 2, type: 'virtual', name: 'signal-A', quality: 'normal', comparator: '=', count: 2 }] }] } } },
          { entity_number: 2, name: 'decider-combinator', position: { x: 2.5, y: 1 },
            control_behavior: { decider_conditions: { conditions: [{ first_signal: { name: 'iron-plate' }, constant: 5, comparator: '>' }], outputs: [{ signal: { type: 'virtual', name: 'signal-A' } }] } } }
        ],
        wires: [[1, 1, 2, 1]]
      }
    };
    const w = new SimulationWorld();
    w.loadBlueprint(JSON.stringify(bp));
    w.step();
    expect(out(w, 2)).toEqual({ 'virtual:signal-A': 2 }); // copy_count_from_input defaults to true
  });

  it('clone() produces an independent copy with sim state', () => {
    const w = new SimulationWorld();
    const c = constant(w, 1, [[V('A'), 1]]);
    c.locked = true;
    const copy = w.clone();
    expect(copy.getEntity(1)!.locked).toBe(true);
    (copy.getEntity(1) as ConstantCombinator).sections[0].filters = [];
    expect(c.sections[0].filters).toHaveLength(1);
  });
});
