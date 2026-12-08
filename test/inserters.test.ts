import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { Builder, I, V } from '../src/minigame/builder.js';
import { StorageChest } from '../src/core/entities/storage-chest.js';
import { GenericEntity } from '../src/core/entities/passive.js';
import { getSignal } from '../src/core/types/signal.js';
import { inserterEnds } from '../src/core/geometry.js';

/**
 * A chest at the top, an inserter under it facing north (it picks up from the north) and a chest
 * below: items go down, one swing at a time. The timings are the game's (tools/factorio/circuits.ts
 * compares them): a fast inserter first takes at tick 2, drops 12 ticks later and is back 12 after.
 */
function line(o: { inserter?: string; from?: [string, number][]; to?: [string, number][]; toName?: string; setup?: (g: GenericEntity) => void } = {}) {
  const w = new SimulationWorld();
  const b = new Builder(w);
  const long = o.inserter === 'long-handed-inserter';
  const source = b.chest(0, 0, (o.from ?? [['coal', 10]]).map(([n, c]) => [I(n), c]));
  const inserter = b.generic(0, long ? 2 : 1, o.inserter ?? 'fast-inserter', { setup: o.setup });
  const target = b.chest(0, long ? 4 : 2, (o.to ?? []).map(([n, c]) => [I(n), c]));
  if (o.toName) target.name = o.toName;
  w.resetSimulation();
  return { w, b, source, target, inserter };
}
const count = (chest: StorageChest, item = 'coal') => chest.contents().filter((i) => i.signal.name === item).reduce((n, i) => n + i.count, 0);
const run = (w: SimulationWorld, n: number) => {
  for (let i = 0; i < n; i++) w.step();
};

describe('inserters between chests', () => {
  it('take, drop half a swing later, and take again after the other half', () => {
    const { w, source, target } = line();
    run(w, 3);
    expect([count(source), count(target)]).toEqual([9, 0]);
    run(w, 11);
    expect(count(target)).toBe(0);
    run(w, 1);
    expect([count(source), count(target)]).toEqual([9, 1]);
    run(w, 12);
    expect(count(source)).toBe(8);
    run(w, 12);
    expect(count(target)).toBe(2);
  });

  it('swing at the speed and hand size of their kind', () => {
    const basic = line({ inserter: 'inserter' });
    run(basic.w, 42);
    expect(count(basic.target)).toBe(0);
    run(basic.w, 1);
    expect(count(basic.target)).toBe(1);
    const stack = line({ inserter: 'stack-inserter' });
    run(stack.w, 13);
    expect(count(stack.target)).toBe(5);
    const long = line({ inserter: 'long-handed-inserter' });
    run(long.w, 29);
    expect(count(long.target)).toBe(1);
  });

  it('take fewer items when told to, never more than their kind can', () => {
    const fewer = line({ inserter: 'stack-inserter', setup: (g) => (g.raw.override_stack_size = 2) });
    run(fewer.w, 13);
    expect(count(fewer.target)).toBe(2);
    const more = line({ setup: (g) => (g.raw.override_stack_size = 3) });
    run(more.w, 15);
    expect(count(more.target)).toBe(1);
  });

  it('swing a stack inserter only with a full hand of one item', () => {
    const { w, source, target } = line({ inserter: 'stack-inserter', from: [['coal', 3]] });
    run(w, 60);
    expect([count(source), count(target)]).toEqual([0, 0]);
    source.held = [{ signal: I('coal'), count: 2 }];
    run(w, 13);
    expect(count(target)).toBe(5);
  });

  it('stop when there is nothing left, and start again when items come', () => {
    const { w, source, target } = line({ from: [['coal', 1]] });
    run(w, 100);
    expect([count(source), count(target)]).toEqual([0, 1]);
    source.held = [{ signal: I('coal'), count: 2 }];
    // the hand waits over the chest, so it takes at once
    run(w, 1);
    expect(count(source)).toBe(1);
    run(w, 11);
    expect(count(target)).toBe(1);
    run(w, 1);
    expect(count(target)).toBe(2);
  });

  it('put the moved items on the wire', () => {
    const { w, b, target } = line();
    const lamp = b.lamp(3, 2, { first_signal: I('coal'), comparator: '>', constant: 0 });
    b.wire('red', target, lamp);
    w.touch();
    run(w, 15);
    expect(getSignal(w.getNetworkSignals(target.id, 1), I('coal'))).toBe(1);
  });

  it('take from the last slot, and only what their filters allow', () => {
    const all = line({ from: [['coal', 5], ['iron-plate', 5]] });
    run(all.w, 15);
    expect([count(all.target, 'iron-plate'), count(all.target, 'coal')]).toEqual([1, 0]);
    const other = line({ from: [['iron-plate', 5], ['coal', 5]] });
    run(other.w, 15);
    expect([count(other.target, 'iron-plate'), count(other.target, 'coal')]).toEqual([0, 1]);
    const filtered = line({ from: [['coal', 5], ['iron-plate', 5]], setup: (g) => Object.assign(g.raw, { use_filters: true, filters: [{ index: 1, name: 'coal' }] }) });
    run(filtered.w, 63);
    expect([count(filtered.target, 'coal'), count(filtered.target, 'iron-plate')]).toEqual([3, 0]);
    const blocked = line({ from: [['coal', 5]], setup: (g) => Object.assign(g.raw, { use_filters: true, filter_mode: 'blacklist', filters: [{ index: 1, name: 'coal' }] }) });
    run(blocked.w, 100);
    expect(count(blocked.target)).toBe(0);
  });

  it('stop where they are while their enable condition is off', () => {
    const { w, b, target, inserter } = line({
      setup: (g) => {
        g.useCondition = true;
        g.condition = { first_signal: V('G'), comparator: '>', constant: 0 };
      }
    });
    const go = b.constant(2, 1, [[V('G'), 0]]);
    b.wire('red', go, inserter);
    w.touch();
    run(w, 60);
    expect(count(target)).toBe(0);
    go.sections[0].filters[0].count = 1;
    w.touch();
    run(w, 30);
    expect(count(target)).toBe(1);
  });

  it('do not fill a chest beyond its slots', () => {
    // 16 slots of a wooden chest, all taken by iron plates
    const { w, target } = line({ to: [['iron-plate', 1600]], toName: 'wooden-chest' });
    run(w, 100);
    expect(count(target)).toBe(0);
  });

  it('go back and forward in time, and a reset puts the chests back', () => {
    const { w, source, target } = line();
    run(w, 60);
    const at60 = [count(source), count(target)];
    run(w, 40);
    for (let i = 0; i < 40; i++) w.stepBackward();
    expect([count(source), count(target)]).toEqual(at60);
    run(w, 40);
    expect([count(source), count(target)]).toEqual([5, 4]);
    w.resetSimulation();
    expect([count(source), count(target)]).toEqual([10, 0]);
  });

  it('let the analyzer see what a chest held at earlier ticks', () => {
    const { w, source } = line();
    run(w, 60);
    expect(getSignal(w.sampleNetwork(w.getHistory()[5], source.id, 1), I('coal'))).toBe(0);
    expect(getSignal(w.sampleOutput(w.getHistory()[2], source.id, 1), I('coal'))).toBe(10);
    expect(getSignal(w.sampleOutput(w.getHistory()[5], source.id, 1), I('coal'))).toBe(9);
    expect(getSignal(w.sampleOutput(w.getHistory()[60], source.id, 1), I('coal'))).toBe(7);
  });

  it('pass on what a requester chest with unlimited supply receives', () => {
    const { w, source, target } = line({ from: [] });
    source.name = 'requester-chest';
    source.raw.request_filters = { sections: [{ index: 1, filters: [{ index: 1, name: 'coal', quality: 'normal', comparator: '=', count: 2 }] }] };
    source.deliveryTicks = 10;
    source.unlimited = true;
    w.touch();
    run(w, 200);
    // delivered, moved on, asked for again: more than one delivery has come (without unlimited
    // supply only what the network holds comes: test/requests.test.ts)
    expect(count(target)).toBeGreaterThan(2);
  });

  it('need something on both sides', () => {
    const w = new SimulationWorld();
    const b = new Builder(w);
    b.chest(0, 0, [[I('coal'), 5]]);
    b.generic(0, 1, 'fast-inserter');
    w.resetSimulation();
    expect(w.inserters.links).toEqual([]);
    run(w, 60);
  });
});

describe('inserters as measured in the game', () => {
  it('pick up on the side they face and drop on the other (game: pickup_position, drop_position)', () => {
    // measured with the game's own inserters built from a blueprint, rounded to tiles
    expect(inserterEnds(0)).toEqual({ pickup: { x: 0, y: -1 }, drop: { x: -0, y: 1 } });
    expect(inserterEnds(4)).toEqual({ pickup: { x: 1, y: 0 }, drop: { x: -1, y: -0 } });
    expect(inserterEnds(8)).toEqual({ pickup: { x: 0, y: 1 }, drop: { x: -0, y: -1 } });
    expect(inserterEnds(12)).toEqual({ pickup: { x: -1, y: 0 }, drop: { x: 1, y: -0 } });
  });

  /** Chains source → inserter → chest → inserter → chest laid out toward each side. */
  const chains = () => {
    const w = new SimulationWorld();
    const b = new Builder(w);
    const chests: StorageChest[][] = [];
    const along: [number, number, number][] = [[0, 1, 0], [-1, 0, 4], [0, -1, 8], [1, 0, 12]];
    along.forEach(([dx, dy, dir], i) => {
      const [ox, oy] = [10 + i * 12, 10];
      const name = i % 2 ? 'long-handed-inserter' : 'fast-inserter';
      const step = i % 2 ? 2 : 1;
      chests.push([0, 2, 4].map((k) => b.chest(ox + dx * k * step, oy + dy * k * step, k === 0 ? [[I('iron-plate'), 30], [I('coal'), 5]] : [])));
      [1, 3].forEach((k) => b.generic(ox + dx * k * step, oy + dy * k * step, name, { dir }));
    });
    w.resetSimulation();
    return { w, chests };
  };
  const all = (w: SimulationWorld) => {
    let n = 0;
    for (const e of w.entities.values()) if (e instanceof StorageChest) for (const i of e.contents()) n += i.count;
    for (const e of w.entities.values()) {
      const hand = w.inserters.handOf(e.id);
      if (hand && 'count' in hand) n += hand.count;
    }
    return n;
  };

  it('move items toward every side along a chain', () => {
    const { w, chests } = chains();
    run(w, 600);
    for (const [first, , last] of chests) {
      expect(first.contents().reduce((n, i) => n + i.count, 0)).toBeLessThan(35);
      expect(last.contents().length).toBeGreaterThan(0);
    }
  });

  it('never make or lose items, through stepping back and reset too', () => {
    const { w } = chains();
    const start = all(w);
    const seen: number[] = [];
    const go = (n: number) => {
      for (let i = 0; i < n; i++) {
        w.step();
        seen.push(all(w));
      }
    };
    go(400);
    for (let i = 0; i < 150; i++) w.stepBackward();
    seen.push(all(w));
    go(300);
    w.resetSimulation();
    seen.push(all(w));
    go(200);
    expect(seen.filter((n) => n !== start)).toEqual([]);
  });

  it('leave an item where it was dropped for a tick before the next one takes it', () => {
    const { w, chests } = chains();
    const [, middle] = chests[0];
    // the first fast inserter drops at tick 14; the item shows in the middle chest for the tick after
    // the second one has waited since tick 2, but only takes it the tick after
    run(w, 15);
    expect(middle.contents().reduce((n, i) => n + i.count, 0)).toBe(1);
    run(w, 1);
    expect(middle.contents().reduce((n, i) => n + i.count, 0)).toBe(0);
  });

  it('move the newest first: of two drops in one tick, the older one lies on top and is taken', () => {
    const build = (rightFirst: boolean) => {
      const w = new SimulationWorld();
      const b = new Builder(w);
      const left = () => {
        b.chest(0, 0, [[I('coal'), 10]]);
        b.generic(1, 0, 'inserter', { dir: 12 });
      };
      const right = () => {
        b.chest(4, 0, [[I('stone'), 10]]);
        b.generic(3, 0, 'inserter', { dir: 4 });
      };
      if (rightFirst) right(), left();
      else left(), right();
      const middle = b.chest(2, 0, []);
      b.generic(2, 1, 'inserter', { dir: 0 });
      const below = b.chest(2, 2, []);
      w.resetSimulation();
      run(w, 80);
      return { middle, below };
    };
    // as in the game (tools/factorio/circuits.ts checks both ways round)
    expect(count(build(false).below, 'coal')).toBe(1);
    expect(count(build(true).below, 'stone')).toBe(1);
  });
});
