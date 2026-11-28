import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { Builder, V, I, EACH } from '../src/minigame/builder.js';
import { DeciderParameters } from '../src/core/entities/decider-combinator.js';
import { SelectorParameters } from '../src/core/entities/selector-combinator.js';
import { StorageChest } from '../src/core/entities/storage-chest.js';
import { GenericEntity } from '../src/core/entities/passive.js';
import { importBlueprint } from '../src/core/blueprint/serialize.js';
import { WireConnectorId as W } from '../src/core/graph/connector.js';
import { SignalID } from '../src/core/types/signal.js';

/** Output of one combinator fed by a constant, after one tick. */
function output(kind: 'decider' | 'selector', params: any, filters: [SignalID, number][]) {
  const w = new SimulationWorld();
  const b = new Builder(w);
  const c = b.constant(0, 0, filters);
  const comb = kind === 'decider' ? b.decider(2, 0, params as DeciderParameters) : b.selector(2, 0, params as SelectorParameters);
  b.wire('red', c, comb, 'io', 'input');
  w.step();
  return comb.currentOutput();
}

const INPUT: [SignalID, number][] = [[V('A'), 10], [V('B'), 3], [V('C'), 20]];

describe('decider else outputs', () => {
  const when = (signal: SignalID, constant: number): DeciderParameters => ({
    conditions: [{ first_signal: signal, comparator: '>', constant }],
    outputs: [{ signal: V('Y'), copy_count_from_input: false }],
    else_outputs: [{ signal: V('N'), copy_count_from_input: false }]
  });

  it('sends one list or the other', () => {
    expect(output('decider', when(V('A'), 5), INPUT)).toEqual({ 'virtual:signal-Y': 1 });
    expect(output('decider', when(V('A'), 50), INPUT)).toEqual({ 'virtual:signal-N': 1 });
  });

  it('sorts every signal into one of the lists with Each', () => {
    expect(output('decider', when(EACH, 5), INPUT)).toEqual({ 'virtual:signal-Y': 2, 'virtual:signal-N': 1 });
  });

  it('counts a decider without conditions as false', () => {
    expect(output('decider', { ...when(V('A'), 0), conditions: [] }, INPUT)).toEqual({ 'virtual:signal-N': 1 });
  });

  it('survives a blueprint round trip', () => {
    const w = new SimulationWorld();
    new Builder(w).decider(0, 0, when(V('A'), 5));
    const back = importBlueprint(w.toBlueprintData()).entities[0] as any;
    expect(back.params.else_outputs).toHaveLength(1);
    expect(back.params.else_outputs[0].signal).toEqual(V('N'));
  });
});

describe('selector index', () => {
  it('compares positions against the index', () => {
    expect(output('selector', { operation: 'select', index_comparator: '<', index_constant: 2 }, INPUT)).toEqual({ 'virtual:signal-C': 20, 'virtual:signal-A': 10 });
    expect(output('selector', { operation: 'select', index_comparator: '≥', index_constant: 2 }, INPUT)).toEqual({ 'virtual:signal-B': 3 });
  });

  it('leaves the index signal out of the sorted list', () => {
    const filters: [SignalID, number][] = [[V('A'), 10], [V('I'), 1]];
    expect(output('selector', { operation: 'select', index_signal: V('I') }, filters)).toEqual({});
    expect(output('selector', { operation: 'select', index_signal: V('I'), index_comparator: '≤' }, filters)).toEqual({ 'virtual:signal-A': 10 });
  });

  it('does not pass a single input at another position', () => {
    expect(output('selector', { operation: 'select', index_constant: 5 }, [[V('A'), 10]])).toEqual({});
  });
});

describe('wire selection', () => {
  const greenOnly = { red: false, green: true };

  it('a lamp ignores the wires it does not read', () => {
    const w = new SimulationWorld();
    const b = new Builder(w);
    const c = b.constant(0, 0, [[V('A'), 1]]);
    const lamp = b.lamp(2, 0, { first_signal: V('A'), comparator: '>', constant: 0 });
    b.wire('red', c, lamp);
    w.run(2);
    expect(lamp.isActive).toBe(true);
    lamp.inputNetworks = greenOnly;
    w.touch();
    w.run(2);
    expect(lamp.isActive).toBe(false);
  });

  it('a chest writes only to the chosen wires', () => {
    const w = new SimulationWorld();
    const b = new Builder(w);
    const chest = b.chest(0, 0, [[I('coal'), 3]]);
    const pole = b.pole(2, 0);
    b.wire('red', chest, pole).wire('green', chest, pole);
    chest.outputNetworks = greenOnly;
    w.touch();
    expect(w.getNetworkSignals(pole.id, W.CircuitRed)).toEqual({});
    expect(w.getNetworkSignals(pole.id, W.CircuitGreen)).toEqual({ 'item:coal': 3 });
  });

  it('is imported and exported, keeping other chest settings', () => {
    const filters = { sections: [{ index: 1, filters: [{ index: 1, name: 'coal', count: 50 }] }] };
    const { entities } = importBlueprint({
      item: 'blueprint',
      version: 562954249961473,
      entities: [{ entity_number: 1, name: 'requester-chest', position: { x: 0.5, y: 0.5 }, request_filters: filters, control_behavior: { output_networks: { red: false, green: true } } }]
    });
    expect((entities[0] as StorageChest).outputNetworks).toEqual(greenOnly);
    const w = new SimulationWorld();
    w.addEntity(entities[0]);
    const out = w.toBlueprintData().entities![0];
    expect(out.request_filters).toEqual(filters);
    expect(out.control_behavior.output_networks).toEqual(greenOnly);
  });

  it('is not written for entities without the option', () => {
    const w = new SimulationWorld();
    const c = new Builder(w).constant(0, 0, [[V('A'), 1]]);
    c.outputNetworks = greenOnly;
    expect(w.toBlueprintData().entities![0].control_behavior.output_networks).toBeUndefined();
  });
});

describe('walls', () => {
  it('use their condition unless told otherwise', () => {
    const w = new SimulationWorld();
    const wall = new Builder(w).generic(0, 0, 'stone-wall');
    expect(wall.useCondition).toBe(true);
    wall.useCondition = false;
    const data = w.toBlueprintData();
    expect(data.entities![0].control_behavior.circuit_open_gate).toBe(false);
    expect((importBlueprint(data).entities[0] as GenericEntity).useCondition).toBe(false);
    delete data.entities![0].control_behavior;
    expect((importBlueprint(data).entities[0] as GenericEntity).useCondition).toBe(true);
  });
});
