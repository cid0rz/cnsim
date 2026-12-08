import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { Builder, I, V } from '../src/minigame/builder.js';
import { StorageChest, DEFAULT_DELIVERY_TICKS } from '../src/core/entities/storage-chest.js';
import { getSignal, signalKey } from '../src/core/types/signal.js';

/** A requester chest asking for 100 iron plates by hand, with a delivery time of 10 ticks. */
function board(setup?: (chest: StorageChest, b: Builder) => void) {
  const w = new SimulationWorld();
  const b = new Builder(w);
  const chest = b.chest(0, 0, [[I('iron-plate'), 30]]);
  chest.name = 'requester-chest';
  chest.raw.request_filters = { sections: [{ index: 1, filters: [{ index: 1, name: 'iron-plate', quality: 'normal', comparator: '=', count: 100 }] }] };
  chest.deliveryTicks = 10;
  setup?.(chest, b);
  w.resetSimulation();
  return { w, b, chest };
}
const have = (chest: StorageChest, item = 'iron-plate') => chest.contents().filter((i) => i.signal.name === item).reduce((n, i) => n + i.count, 0);
const run = (w: SimulationWorld, n: number) => {
  for (let i = 0; i < n; i++) w.step();
};

describe('requester chests', () => {
  it('get what is missing all at once, after their delivery time', () => {
    const { w, chest } = board();
    run(w, 10);
    expect(have(chest)).toBe(30);
    run(w, 1);
    expect(have(chest)).toBe(100);
    // nothing is missing any more: nothing more comes
    run(w, 40);
    expect(have(chest)).toBe(100);
    expect(chest.ordered).toBeUndefined();
  });

  it('ask again when something is taken out', () => {
    const { w, chest } = board();
    run(w, 11);
    chest.held = [{ signal: I('iron-plate'), count: 40 }];
    run(w, 5);
    expect(have(chest)).toBe(40);
    run(w, 6);
    expect(have(chest)).toBe(100);
  });

  it('bring what is missing on arrival, not what was missing when it was ordered', () => {
    const { w, chest } = board();
    run(w, 5);
    chest.held = [{ signal: I('iron-plate'), count: 90 }];
    run(w, 10);
    expect(have(chest)).toBe(100);
  });

  it('cancel the delivery when nothing is missing any more', () => {
    const { w, chest } = board();
    run(w, 5);
    expect(chest.ordered).toBe(0);
    chest.held = [{ signal: I('iron-plate'), count: 100 }];
    run(w, 20);
    expect(chest.ordered).toBeUndefined();
    expect(have(chest)).toBe(100);
  });

  it('put the delivery on the wire the tick after it arrives', () => {
    const { w, b, chest } = board((c, b) => {
      const lamp = b.lamp(4, 0, { first_signal: I('iron-plate'), comparator: '>=', constant: 100 });
      b.wire('red', c, lamp);
    });
    run(w, 10);
    expect(getSignal(w.getNetworkSignals(chest.id, 1), I('iron-plate'))).toBe(30);
    run(w, 2);
    expect(getSignal(w.getNetworkSignals(chest.id, 1), I('iron-plate'))).toBe(100);
  });

  it('take the default delivery time unless the chest has its own', () => {
    const { w, chest } = board((c) => (c.deliveryTicks = undefined));
    run(w, DEFAULT_DELIVERY_TICKS);
    expect(have(chest)).toBe(30);
    run(w, 1);
    expect(have(chest)).toBe(100);
  });

  it('time travel: stepping back and forward gives the same deliveries, and a reset starts over', () => {
    const { w, chest } = board();
    run(w, 14);
    expect(have(chest)).toBe(100);
    for (let i = 0; i < 6; i++) w.stepBackward();
    expect(have(chest)).toBe(30);
    expect(chest.ordered).toBe(0);
    run(w, 3);
    expect(have(chest)).toBe(100);
    w.resetSimulation();
    expect(have(chest)).toBe(30);
    expect(chest.ordered).toBeUndefined();
  });

  it('add up the sections, with their multipliers, and skip the inactive ones', () => {
    const { w, chest } = board((c) => {
      c.raw.request_filters.sections.push(
        { index: 2, multiplier: 3, filters: [{ index: 1, name: 'iron-plate', quality: 'normal', comparator: '=', count: 10 }, { index: 2, name: 'coal', quality: 'normal', comparator: '=', count: 5 }] },
        { index: 3, active: false, filters: [{ index: 1, name: 'copper-plate', quality: 'normal', comparator: '=', count: 99 }] }
      );
    });
    run(w, 11);
    expect(have(chest)).toBe(130);
    expect(have(chest, 'coal')).toBe(15);
    expect(have(chest, 'copper-plate')).toBe(0);
  });

  it('keep the quality of what is asked for', () => {
    const { w, chest } = board((c) => {
      c.raw.request_filters.sections[0].filters.push({ index: 2, name: 'iron-plate', quality: 'rare', comparator: '=', count: 4 });
    });
    run(w, 11);
    expect(chest.contents().find((i) => signalKey(i.signal) === 'item:iron-plate:rare')?.count).toBe(4);
  });

  it('take requests from the circuit when set to, counting only items above zero', () => {
    const { w, chest } = board((c, b) => {
      c.raw.request_filters = undefined;
      c.raw.control_behavior = { set_requests: true, read_contents: false };
      const orders = b.constant(4, 0, [[I('coal'), 8], [I('copper-plate'), -5], [V('A'), 9]]);
      b.wire('red', orders, c);
    });
    run(w, 12);
    expect(have(chest, 'coal')).toBe(8);
    expect(have(chest, 'copper-plate')).toBe(0);
    expect(chest.contents().some((i) => i.signal.type === 'virtual')).toBe(false);
  });

  it('ask forever when they send what they hold onto the wire that sets their requests', () => {
    const { w, chest } = board((c, b) => {
      c.raw.control_behavior = { set_requests: true };
      b.wire('red', c, b.pole(3, 0));
    });
    // 100 by hand plus what it holds again from the wire: every delivery of 100 raises what it asks for by 100
    run(w, 11);
    expect(have(chest)).toBe(130);
    run(w, 12);
    expect(have(chest)).toBe(230);
  });

  it('send nothing to the wire when told not to send their contents, as in the game', () => {
    const { w, chest } = board((c, b) => {
      c.raw.control_behavior = { read_contents: false };
      const lamp = b.lamp(4, 0, { first_signal: I('iron-plate'), comparator: '>', constant: 0 });
      b.wire('red', c, lamp);
    });
    expect(getSignal(w.getNetworkSignals(chest.id, 1), I('iron-plate'))).toBe(0);
    expect(chest.summary()).toContain('items');
  });

  it('are the only chests that ask: a storage chest ignores request settings', () => {
    const { w, chest } = board((c) => (c.name = 'steel-chest'));
    run(w, 30);
    expect(have(chest)).toBe(30);
  });

  it('buffer chests ask too', () => {
    const { w, chest } = board((c) => (c.name = 'buffer-chest'));
    run(w, 11);
    expect(have(chest)).toBe(100);
  });

  it('keep their requests and delivery time through export and import', () => {
    const { w, chest } = board();
    const copy = new SimulationWorld();
    copy.deserialize(w.serialize());
    const back = [...copy.entities.values()][0] as StorageChest;
    expect(back.deliveryTicks).toBe(10);
    expect(back.requestList()).toEqual([{ signal: I('iron-plate'), count: 100 }]);
    run(copy, 11);
    expect(have(back)).toBe(100);
    // the blueprint the game gets knows nothing of the delivery time
    expect(w.exportBlueprint('x')).not.toContain('delivery');
    expect(chest.requestList()).toHaveLength(1);
  });

  it('can be edited: requests are added, changed and removed, and the circuit settings written the way the game writes them', () => {
    const { chest } = board((c) => (c.raw.request_filters = undefined));
    chest.addRequest(I('coal'), 50);
    expect(chest.requestList()).toEqual([{ signal: I('coal'), count: 50 }]);
    chest.requestFilters()[0].count = 20;
    // what the window does after every change
    chest.settingsChanged();
    expect(chest.wanted()).toEqual({ 'item:coal': 20 });
    chest.setCircuit('set_requests', true);
    chest.setCircuit('read_contents', false);
    expect(chest.raw.control_behavior).toEqual({ set_requests: true, read_contents: false });
    chest.setCircuit('read_contents', true);
    expect(chest.raw.control_behavior).toEqual({ set_requests: true });
    chest.removeRequest(chest.requestFilters()[0]);
    expect(chest.requestList()).toEqual([]);
  });
});
