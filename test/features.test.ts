import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { ConstantCombinator } from '../src/core/entities/constant-combinator.js';
import { SelectorCombinator } from '../src/core/entities/selector-combinator.js';
import { WireConnectorId as W } from '../src/core/graph/connector.js';
import { SignalID } from '../src/core/types/signal.js';
import { EXAMPLES, loadExample } from '../src/minigame/examples.js';
import { Builder } from '../src/minigame/builder.js';
import { compareSignalKeys } from '../src/core/types/signal.js';

const V = (n: string): SignalID => ({ type: 'virtual', name: `signal-${n}` });
const I = (n: string, quality?: string): SignalID => ({ type: 'item', name: n, quality });

function sel(params: any, filters: [SignalID, number][]) {
  const w = new SimulationWorld();
  w.addEntity(new ConstantCombinator(1, { x: 0, y: 0 }, 0, [{ enabled: true, filters: filters.map(([signal, count]) => ({ signal, count })) }]));
  w.addEntity(new SelectorCombinator(2, { x: 4, y: 0 }, 0, params));
  w.addWire(1, W.CircuitRed, 2, W.CombinatorInputRed);
  w.step();
  return (w.getEntity(2) as any).currentOutput();
}

describe('selector: more modes', () => {
  it('rocket-capacity = 1 000 000 / weight', () => {
    expect(sel({ operation: 'rocket-capacity' }, [[I('iron-plate'), 1], [I('rocket-fuel'), 1], [V('A'), 1]])).toEqual({
      'item:iron-plate': 1000,
      'item:rocket-fuel': 100
    });
  });

  it('quality-filter compares quality rank', () => {
    const inputs: [SignalID, number][] = [[I('iron-plate'), 1], [I('iron-plate', 'rare'), 2], [I('iron-plate', 'legendary'), 3]];
    expect(sel({ operation: 'quality-filter', quality_filter: { quality: 'rare', comparator: '≥' } }, inputs)).toEqual({
      'item:iron-plate:rare': 2,
      'item:iron-plate:legendary': 3
    });
    expect(sel({ operation: 'quality-filter', quality_filter: { quality: 'normal', comparator: '=' } }, inputs)).toEqual({ 'item:iron-plate': 1 });
  });

  it('quality-filter without a quality passes everything', () => {
    const inputs: [SignalID, number][] = [[I('iron-plate'), 1], [I('iron-plate', 'rare'), 2], [V('A'), 3]];
    expect(Object.keys(sel({ operation: 'quality-filter' }, inputs))).toHaveLength(3);
  });

  it('quality-select keeps one quality of each signal', () => {
    const inputs: [SignalID, number][] = [[I('iron-plate'), 1], [I('iron-plate', 'rare'), 2], [I('coal', 'uncommon'), -3]];
    expect(sel({ operation: 'quality-select' }, inputs)).toEqual({ 'item:iron-plate:rare': 2, 'item:coal:uncommon': -3 });
    expect(sel({ operation: 'quality-select', select_highest_quality: false }, inputs)).toEqual({ 'item:iron-plate': 1, 'item:coal:uncommon': -3 });
  });

  it('quality-transfer to Each adds up the qualities and leaves the source signal out', () => {
    const inputs: [SignalID, number][] = [[I('iron-plate'), 1], [I('iron-plate', 'rare'), 2], [I('coal', 'epic'), 3]];
    const each: SignalID = { type: 'virtual', name: 'signal-each' };
    expect(sel({ operation: 'quality-transfer', quality_destination_signal: each, quality_source_static: 'legendary' }, inputs)).toEqual({
      'item:iron-plate:legendary': 3,
      'item:coal:legendary': 3
    });
    expect(sel({ operation: 'quality-transfer', quality_destination_signal: each, quality_source_signal: I('coal') }, inputs)).toEqual({ 'item:iron-plate:epic': 3 });
  });

  it('writes quality settings the way the game reads them', () => {
    const behaviour = (params: any) => {
      const w = new SimulationWorld();
      w.addEntity(new SelectorCombinator(1, { x: 0, y: 0 }, 0, params));
      const sent = w.toBlueprintData().entities![0].control_behavior;
      const back = importBlueprint(w.toBlueprintData()).entities[0] as SelectorCombinator;
      return { sent, back: back.params };
    };
    const transfer = behaviour({ operation: 'quality-transfer', quality_destination_signal: V('A'), quality_source_static: 'epic' });
    expect(transfer.sent.quality_source_static).toEqual({ name: 'epic' });
    expect(transfer.back.quality_source_static).toBe('epic');
    const any = behaviour({ operation: 'quality-filter' });
    expect(any.sent.quality_filter).toBeUndefined();
    expect(any.back.quality_filter).toBeUndefined();
    const lowest = behaviour({ operation: 'quality-select', select_highest_quality: false });
    expect(lowest.back.select_highest_quality).toBe(false);
  });

  it('a decider "Anything" output is the first signal in game order, matching or not', () => {
    const anything: SignalID = { type: 'virtual', name: 'signal-anything' };
    const w = new SimulationWorld();
    const b = new Builder(w);
    const c = b.constant(0, 0, [[V('A'), 100], [I('coal'), 8]]);
    const d = b.decider(2, 0, { conditions: [{ first_signal: anything, comparator: '>', constant: 50 }], outputs: [{ signal: anything, copy_count_from_input: true }] });
    b.wire('red', c, d, 'io', 'input');
    w.step();
    expect(d.currentOutput()).toEqual({ 'item:coal': 8 });
  });

  it('orders signal types and qualities like the game', () => {
    const expected = ['item:iron-plate', 'item:iron-plate:rare', 'fluid:water', 'virtual:signal-A', 'recipe:iron-gear-wheel', 'entity:iron-chest', 'space-location:nauvis', 'quality:rare', 'asteroid-chunk:oxide-asteroid-chunk'];
    expect([...expected].reverse().sort(compareSignalKeys)).toEqual(expected);
  });

  it('quality-transfer can take the quality from a signal in the input', () => {
    const out = sel(
      { operation: 'quality-transfer', quality_destination_signal: V('A'), quality_source_signal: I('copper-plate') },
      [[V('A'), 7], [I('copper-plate'), 1], [I('copper-plate', 'epic'), 1]]
    );
    expect(out).toEqual({ 'virtual:signal-A:epic': 7 });
  });

  it('time outputs the game tick and the tick of the day', () => {
    const w = new SimulationWorld();
    w.addEntity(new SelectorCombinator(1, { x: 0, y: 0 }, 0, { operation: 'time', time_game_tick_signal: V('T'), time_day_tick_signal: V('D'), time_day_length_signal: V('L') }));
    w.run(25213);
    const o = (w.getEntity(1) as any).currentOutput();
    expect(o['virtual:signal-T']).toBe(25212);
    expect(o['virtual:signal-D']).toBe(12);
    expect(o['virtual:signal-L']).toBe(25200);
  });
});

describe('undo keeps the running state', () => {
  it('deserialize with a tick replays to the same state', () => {
    const w = new SimulationWorld();
    loadExample(w, EXAMPLES[0]);
    w.run(37);
    const saved = w.serialize();
    const a = JSON.stringify(Array.from(w.entities.values()).map((e) => e.getAllActiveOutputs()));
    w.run(20);
    w.deserialize(saved, 37);
    expect(w.currentTick).toBe(37);
    expect(JSON.stringify(Array.from(w.entities.values()).map((e) => e.getAllActiveOutputs()))).toBe(a);
  });
});

import { copySelection, instantiate, pasteClip, clipToString, clipFromText, collides, groupBounds, rotateGroup } from '../src/core/engine/clipboard.js';

describe('clipboard', () => {
  function sample() {
    const w = new SimulationWorld();
    loadExample(w, EXAMPLES[0]);
    return w;
  }

  it('copies a selection with its internal wires and pastes it elsewhere', () => {
    const w = sample();
    const ids = Array.from(w.entities.keys());
    const before = w.entities.size;
    const wiresBefore = w.getAllWires().length;
    const clip = copySelection(w, ids)!;
    const content = instantiate(clip);
    expect(content.entities).toHaveLength(before);
    const b = groupBounds(content.entities);
    expect(collides(w, content.entities, 0, 0)).toBe(true);
    const dx = Math.ceil(b.x1 - b.x0) + 2;
    expect(collides(w, content.entities, dx, 0)).toBe(false);
    const added = pasteClip(w, content, dx, 0);
    expect(added).toHaveLength(before);
    expect(w.entities.size).toBe(before * 2);
    expect(w.getAllWires().length).toBe(wiresBefore * 2);
    // pasted ids are fresh and the copy runs independently
    expect(new Set(w.entities.keys()).size).toBe(before * 2);
    w.run(5);
  });

  it('only keeps wires whose both ends are selected', () => {
    const w = sample();
    const first = Array.from(w.entities.keys()).slice(0, 1);
    const clip = copySelection(w, first)!;
    expect(clip.bp.wires ?? []).toHaveLength(0);
  });

  it('round-trips through a blueprint string', () => {
    const w = sample();
    const clip = copySelection(w, w.entities.keys())!;
    const back = clipFromText(clipToString(clip))!;
    expect(back.bp.entities).toHaveLength(w.entities.size);
    expect(clipFromText('hello world, not a blueprint')).toBeNull();
  });

  it('rotating a group keeps it overlap-free', () => {
    const w = sample();
    const ents = Array.from(w.entities.values());
    rotateGroup(ents);
    const keys = new Set<string>();
    for (const e of ents) {
      const k = `${e.position.x},${e.position.y}`;
      expect(keys.has(k)).toBe(false);
      keys.add(k);
    }
    expect(collides(w, ents, 0, 0, new Set(ents.map((e) => e.id)))).toBe(false);
  });
});

import { GenericEntity } from '../src/core/entities/passive.js';
import { importBlueprint, exportBlueprint } from '../src/core/blueprint/serialize.js';

describe('placeholder entities with a circuit interface', () => {
  const bp = (entities: any[], wires: number[][] = []): any => ({ entities, wires, item: 'blueprint', version: 562949954076673 });

  it('evaluates the enable condition and train-stop controls against the network', () => {
    const w = new SimulationWorld();
    w.loadBlueprintData(
      bp(
        [
          { entity_number: 1, name: 'constant-combinator', position: { x: 0.5, y: 0.5 }, control_behavior: { sections: { sections: [{ index: 1, filters: [{ index: 1, name: 'signal-A', type: 'virtual', quality: 'normal', comparator: '=', count: 5 }, { index: 2, name: 'signal-L', type: 'virtual', quality: 'normal', comparator: '=', count: 3 }] }] } } },
          {
            entity_number: 2,
            name: 'train-stop',
            position: { x: 4, y: 1 },
            control_behavior: {
              circuit_enable_disable: true,
              circuit_condition: { first_signal: { type: 'virtual', name: 'signal-A' }, comparator: '>', constant: 4 },
              set_trains_limit: true,
              trains_limit_signal: { type: 'virtual', name: 'signal-L' }
            }
          },
          { entity_number: 3, name: 'inserter', position: { x: 7.5, y: 0.5 }, control_behavior: { circuit_enable_disable: true, circuit_condition: { first_signal: { type: 'virtual', name: 'signal-A' }, comparator: '<', constant: 4 } } }
        ],
        [[1, 1, 2, 1], [1, 1, 3, 1]]
      )
    );
    w.step();
    const stop = w.getEntity(2) as GenericEntity;
    const ins = w.getEntity(3) as GenericEntity;
    expect(stop.useCondition).toBe(true);
    expect(stop.conditionMet).toBe(true);
    expect(stop.controlValues.trains_limit_signal).toBe(3);
    expect(ins.conditionMet).toBe(false);
  });

  it('stand-in readings drive the wire like a constant', () => {
    const w = new SimulationWorld();
    const ins = new GenericEntity(1, 'inserter', { x: 0.5, y: 0.5 });
    ins.readings = [{ signal: I('iron-plate'), count: 7 }];
    w.addEntity(ins);
    w.addEntity(new GenericEntity(2, 'transport-belt', { x: 3.5, y: 0.5 }));
    w.addWire(1, W.CircuitRed, 2, W.CircuitRed);
    w.step();
    expect(w.getNetworkSignals(2, W.CircuitRed)).toEqual({ 'item:iron-plate': 7 });
  });

  it('exports edited controls and keeps unknown settings', () => {
    const src = bp([{ entity_number: 1, name: 'train-stop', position: { x: 1, y: 1 }, station: 'Mine', control_behavior: { read_from_train: true, set_priority: true, priority_signal: { type: 'virtual', name: 'signal-P' } } }]);
    const { entities } = importBlueprint(src);
    const stop = entities[0] as GenericEntity;
    stop.controlSignals.trains_limit_signal = V('L');
    stop.controlFlags.trains_limit_signal = true;
    stop.useCondition = true;
    stop.condition = { first_signal: V('A'), comparator: '<', constant: 9 };
    const out = exportBlueprint(entities, []).entities![0] as any;
    expect(out.station).toBe('Mine');
    expect(out.control_behavior.read_from_train).toBe(true);
    expect(out.control_behavior.set_priority).toBe(true);
    expect(out.control_behavior.set_trains_limit).toBe(true);
    expect(out.control_behavior.trains_limit_signal.name).toBe('signal-L');
    expect(out.control_behavior.circuit_enabled).toBe(true);
    expect(out.control_behavior.circuit_condition.constant).toBe(9);
    stop.useCondition = false;
    const off = exportBlueprint(entities, []).entities![0] as any;
    expect(off.control_behavior.circuit_enabled).toBeUndefined();
  });
});

import { encodeShare, decodeShare, shareFromHash } from '../src/core/share.js';

describe('share links', () => {
  it('round-trips a board through the URL hash', () => {
    const w = new SimulationWorld();
    loadExample(w, EXAMPLES[1]);
    const json = w.serialize();
    const code = encodeShare(json);
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeShare(code)).toBe(json);
    expect(shareFromHash('#b=' + code)).toBe(json);
    expect(shareFromHash('#b=!!!')).toBeNull();
    expect(shareFromHash('')).toBeNull();
  });
});
