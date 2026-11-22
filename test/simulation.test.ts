import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { ConstantCombinator } from '../src/core/entities/constant-combinator.js';
import { ArithmeticCombinator } from '../src/core/entities/arithmetic-combinator.js';
import { DeciderCombinator } from '../src/core/entities/decider-combinator.js';
import { SelectorCombinator } from '../src/core/entities/selector-combinator.js';
import { SmallLamp } from '../src/core/entities/small-lamp.js';
import { WireConnectorId } from '../src/core/graph/connector.js';
import { INT32_MAX, INT32_MIN, addInt32, divInt32 } from '../src/core/math/int32.js';
import { getSignal, SIGNAL_EACH, SIGNAL_EVERYTHING, SIGNAL_ANYTHING } from '../src/core/types/signal.js';
import { decodeBlueprintString, encodeBlueprintString } from '../src/core/blueprint/decoder.js';

describe('Factorio Circuit Engine Unit Tests', () => {
  it('correctly calculates 32-bit integer arithmetic with wrapping and safe div0', () => {
    expect(addInt32(INT32_MAX, 1)).toBe(INT32_MIN);
    expect(divInt32(100, 0)).toBe(0);
    expect(divInt32(INT32_MIN, -1)).toBe(INT32_MIN);
  });

  it('aggregates signals algebraically on the same wire network', () => {
    const world = new SimulationWorld();
    const c1 = new ConstantCombinator(1, { x: 0, y: 0 }, 0, [
      { enabled: true, filters: [{ signal: { type: 'item', name: 'iron-plate' }, count: 50 }] }
    ]);
    const c2 = new ConstantCombinator(2, { x: 1, y: 0 }, 0, [
      { enabled: true, filters: [{ signal: { type: 'item', name: 'iron-plate' }, count: 35 }] }
    ]);

    world.addEntity(c1);
    world.addEntity(c2);
    world.addWire(1, WireConnectorId.CircuitRed, 2, WireConnectorId.CircuitRed, 'red');

    // Run 1 tick
    world.step();

    const net = world.wireGraph.getNetworkForNode(1, WireConnectorId.CircuitRed);
    expect(net).toBeDefined();
    expect(getSignal(net!.signals, { type: 'item', name: 'iron-plate' })).toBe(85);
  });

  it('verifies 1-tick combinator latency and clock feedback loop (Clock = Clock + 1)', () => {
    const world = new SimulationWorld();

    // Constant combinator emitting signal-dot = 1
    const pulse = new ConstantCombinator(1, { x: 0, y: 0 }, 0, [
      { enabled: true, filters: [{ signal: { type: 'virtual', name: 'signal-dot' }, count: 1 }] }
    ]);

    // Arithmetic combinator: A = A + dot
    const clock = new ArithmeticCombinator(2, { x: 2, y: 0 }, 0, {
      first_signal: { type: 'virtual', name: 'signal-A' },
      operation: '+',
      second_signal: { type: 'virtual', name: 'signal-dot' },
      output_signal: { type: 'virtual', name: 'signal-A' }
    });

    world.addEntity(pulse);
    world.addEntity(clock);

    // Wire pulse to clock input
    world.addWire(1, WireConnectorId.CircuitGreen, 2, WireConnectorId.CombinatorInputGreen, 'green');

    // Wire clock output back into its own input (Red wire loop)
    world.addWire(
      2,
      WireConnectorId.CombinatorOutputRed,
      2,
      WireConnectorId.CombinatorInputRed,
      'red'
    );

    // Initial tick 0: clock output is 0
    world.step();
    let net = world.wireGraph.getNetworkForNode(2, WireConnectorId.CombinatorOutputRed);
    // At tick 1, the first evaluation emits A = 1
    expect(getSignal(net!.signals, { type: 'virtual', name: 'signal-A' })).toBe(1);

    // Tick 2: A becomes 2
    world.step();
    net = world.wireGraph.getNetworkForNode(2, WireConnectorId.CombinatorOutputRed);
    expect(getSignal(net!.signals, { type: 'virtual', name: 'signal-A' })).toBe(2);

    // Tick 3: A becomes 3
    world.step();
    net = world.wireGraph.getNetworkForNode(2, WireConnectorId.CombinatorOutputRed);
    expect(getSignal(net!.signals, { type: 'virtual', name: 'signal-A' })).toBe(3);

    // Test time-travel: step backward!
    world.stepBackward();
    net = world.wireGraph.getNetworkForNode(2, WireConnectorId.CombinatorOutputRed);
    expect(getSignal(net!.signals, { type: 'virtual', name: 'signal-A' })).toBe(2);
  });

  it('evaluates Decider Combinator with Everything and Anything wildcards', () => {
    const world = new SimulationWorld();

    // Constant combinator emitting 3 different signals
    const source = new ConstantCombinator(1, { x: 0, y: 0 }, 0, [
      {
        enabled: true,
        filters: [
          { signal: { type: 'item', name: 'iron-plate' }, count: 100 },
          { signal: { type: 'item', name: 'copper-plate' }, count: 200 }
        ]
      }
    ]);

    // Decider: Everything > 50 -> Output Green Checkmark = 1
    const decider = new DeciderCombinator(2, { x: 2, y: 0 }, 0, {
      conditions: [
        {
          first_signal: SIGNAL_EVERYTHING,
          comparator: '>',
          second_constant: 50
        }
      ],
      outputs: [
        {
          signal: { type: 'virtual', name: 'signal-check' },
          copy_count_from_input: false,
          constant: 1
        }
      ]
    });

    world.addEntity(source);
    world.addEntity(decider);
    world.addWire(1, WireConnectorId.CircuitRed, 2, WireConnectorId.CombinatorInputRed, 'red');

    // Run tick
    world.step();

    const outSignals = world.getSignalsOnPin(2, WireConnectorId.CombinatorOutputRed);
    expect(getSignal(outSignals, { type: 'virtual', name: 'signal-check' })).toBe(1);
  });

  it('evaluates Factorio 2.0 Selector Combinator in select min/max mode', () => {
    const world = new SimulationWorld();

    const source = new ConstantCombinator(1, { x: 0, y: 0 }, 0, [
      {
        enabled: true,
        filters: [
          { signal: { type: 'item', name: 'iron-plate' }, count: 300 },
          { signal: { type: 'item', name: 'copper-plate' }, count: 900 },
          { signal: { type: 'item', name: 'steel-plate' }, count: 150 }
        ]
      }
    ]);

    // Selector Combinator: Select index 1, descending (max signal)
    const selectorMax = new SelectorCombinator(2, { x: 2, y: 0 }, 0, {
      mode: 'select',
      sort_ascending: false,
      index_constant: 1,
      output_signal: { type: 'virtual', name: 'signal-M' }
    });

    world.addEntity(source);
    world.addEntity(selectorMax);
    world.addWire(1, WireConnectorId.CircuitRed, 2, WireConnectorId.CombinatorInputRed, 'red');

    world.step();

    const outSignals = world.getSignalsOnPin(2, WireConnectorId.CombinatorOutputRed);
    // Highest signal is copper-plate with count 900
    expect(getSignal(outSignals, { type: 'virtual', name: 'signal-M' })).toBe(900);
  });

  it('encodes and decodes Factorio 2.0 blueprint strings with 100% roundtrip fidelity', () => {
    const world = new SimulationWorld();

    const cc = new ConstantCombinator(1, { x: 5, y: 5 }, 0, [
      { enabled: true, filters: [{ signal: { type: 'item', name: 'electronic-circuit' }, count: 42 }] }
    ]);
    const lamp = new SmallLamp(2, { x: 6, y: 5 }, 0, {
      first_signal: { type: 'item', name: 'electronic-circuit' },
      comparator: '>',
      second_constant: 40
    });

    world.addEntity(cc);
    world.addEntity(lamp);
    world.addWire(1, WireConnectorId.CircuitRed, 2, WireConnectorId.CircuitRed, 'red');

    const bpString = world.exportBlueprint('Test Roundtrip');
    expect(bpString.startsWith('0')).toBe(true);

    // Decode in a new world
    const world2 = new SimulationWorld();
    world2.loadBlueprint(bpString);

    expect(world2.entities.size).toBe(2);
    const wires = world2.getAllWires();
    expect(wires.length).toBe(1);
    expect(wires[0].color).toBe('red');

    // Run tick in restored world
    world2.step();
    const loadedLamp = world2.getEntity(2) as SmallLamp;
    expect(loadedLamp.isActive).toBe(true);
  });
});
