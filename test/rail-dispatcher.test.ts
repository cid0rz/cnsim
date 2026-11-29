import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { longWires } from '../src/core/wire-reach.js';
import { signalKey, compareSignalKeys, parseSignalKey } from '../src/core/types/signal.js';
import { I } from '../src/minigame/builder.js';
import { buildDispatcher, BuiltStation, Dispatcher, ITEMS, SETTINGS, TRAIN_ID } from '../src/minigame/showcase/rail-dispatcher.js';

/**
 * Stand-in trains: they follow the schedule of the showcase's trains with the rules measured in
 * the game (the first positive signal on the stop's red wire names the destination), without rails.
 */
const TRAVEL = 400;
/** Ticks for one inserter to move one item. */
const SWING = 26;

type Cargo = Map<string, number>[];
interface Train {
  id: number;
  at: string;
  /** Destination while under way. */
  to?: string;
  arrives: number;
  cargo: Cargo;
}

class Rail {
  tick = 0;
  trains: Train[];
  trips: { train: number; from: string; to: string; items: number }[] = [];
  maxOverLoad = 0;
  constructor(public world: SimulationWorld, public d: Dispatcher, trains = 2) {
    this.trains = Array.from({ length: trains }, (_, i) => ({ id: 101 + i, at: String(i + 1), arrives: 0, cargo: [0, 1, 2, 3].map(() => new Map()) }));
  }

  fill(station: string, item: string, count: number) {
    const chests = this.d.stations[station].chests;
    chests.forEach((c, i) => {
      const n = Math.floor(count / 4) + (i < count % 4 ? 1 : 0);
      c.inventory = n ? [{ signal: I(item), count: n }] : [];
      c.commitOutputs();
    });
  }
  stock(station: string, item: string): number {
    return this.d.stations[station].chests.reduce((sum, c) => sum + c.inventory.filter((s) => s.signal.name === item).reduce((a, s) => a + s.count, 0), 0);
  }
  total(item: string): number {
    const stored = Object.keys(this.d.stations).reduce((sum, id) => sum + this.stock(id, item), 0);
    return stored + this.trains.reduce((sum, t) => sum + t.cargo.reduce((a, w) => a + (w.get(item) ?? 0), 0), 0);
  }
  command(s: BuiltStation): [string, number][] {
    return Object.entries(this.world.getNetworkSignals(s.stop.id, 1));
  }
  private move(from: Map<string, number>, to: Map<string, number>, item: string) {
    from.set(item, from.get(item)! - 1);
    if (!from.get(item)) from.delete(item);
    to.set(item, (to.get(item) ?? 0) + 1);
  }
  private chestMap(s: BuiltStation, i: number) {
    return new Map(s.chests[i].inventory.map((x) => [x.signal.name, x.count]));
  }
  private writeChest(s: BuiltStation, i: number, m: Map<string, number>) {
    s.chests[i].inventory = [...m].map(([name, count]) => ({ signal: I(name), count }));
    s.chests[i].commitOutputs();
  }

  step() {
    // what the stops read from their trains
    for (const s of Object.values(this.d.stations)) {
      const train = this.trains.find((t) => !t.to && t.at === s.station.id);
      const readings: { signal: any; count: number }[] = [];
      if (train && s.station.role === 'provider') {
        for (const item of ITEMS) {
          const n = train.cargo.reduce((a, w) => a + (w.get(item) ?? 0), 0);
          if (n) readings.push({ signal: I(item), count: n });
        }
      } else if (train) readings.push({ signal: TRAIN_ID, count: train.id });
      s.stop.readings = readings;
      s.stop.commitOutputs();
    }
    this.world.step();
    this.tick++;

    for (const t of this.trains) {
      if (t.to) {
        if (this.tick >= t.arrives) [t.at, t.to] = [t.to, undefined];
        continue;
      }
      const s = this.d.stations[t.at];
      const role = s.station.role;
      if (role === 'provider') {
        if (this.tick % SWING === 0)
          s.inserters.forEach((inserter, i) => {
            const chest = this.chestMap(s, i);
            const item = [...chest.keys()][0];
            if (!inserter.conditionMet || !item) return;
            this.move(chest, t.cargo[i], item);
            this.writeChest(s, i, chest);
          });
      }
      if (role === 'requester') {
        if (this.tick % SWING === 0)
          t.cargo.forEach((wagon, i) => {
            const item = [...wagon.keys()][0];
            if (!item) return;
            const chest = this.chestMap(s, i);
            this.move(wagon, chest, item);
            this.writeChest(s, i, chest);
          });
        if (t.cargo.every((w) => !w.size)) this.leaveForDepot(t);
        continue;
      }
      const positive = this.command(s).filter(([, v]) => v > 0);
      if (!positive.length) continue;
      // a provider or depot may only ever hand out one destination
      expect(positive.length, `signals on the stop wire of ${t.at}: ${JSON.stringify(positive)}`).toBe(1);
      const to = parseSignalKey(positive.sort((a, b) => compareSignalKeys(a[0], b[0]))[0][0]).name.replace('signal-', '');
      const wanted = role === 'depot' ? 'provider' : 'requester';
      expect(this.d.stations[to]?.station.role, `train at ${t.at} sent to ${to}`).toBe(wanted);
      expect(this.trains.some((o) => o !== t && (o.to ?? o.at) === to), `two trains for station ${to}`).toBe(false);
      const items = t.cargo.reduce((a, w) => a + [...w.values()].reduce((x, y) => x + y, 0), 0);
      if (role === 'provider') {
        const ordered = this.world.getNetworkSignals(s.job.id, 3)[signalKey({ type: 'virtual', name: 'signal-N' })] ?? 0;
        this.maxOverLoad = Math.max(this.maxOverLoad, items - ordered);
        expect(items).toBeGreaterThan(0);
      } else expect(items).toBe(0);
      this.go(t, to, items);
    }
  }
  private go(t: Train, to: string, items: number) {
    this.trips.push({ train: t.id, from: t.at, to, items });
    t.to = to;
    t.arrives = this.tick + TRAVEL;
  }
  private leaveForDepot(t: Train) {
    const free = ['1', '2'].find((d) => !this.trains.some((o) => o !== t && (o.to ?? o.at) === d))!;
    this.go(t, free, 0);
  }
  run(ticks: number) {
    for (let i = 0; i < ticks; i++) this.step();
  }
  get idle() {
    return this.trains.every((t) => !t.to && this.d.stations[t.at].station.role === 'depot');
  }
}

function setUp(trains = 2, stock = SETTINGS.stock) {
  const world = new SimulationWorld();
  world.maxHistoryLength = 2;
  const d = buildDispatcher(world);
  const rail = new Rail(world, d, trains);
  for (const [id, s] of Object.entries(stock)) rail.fill(id, s.item, s.count);
  return { world, d, rail };
}

describe('rail dispatcher showcase', { timeout: 60000 }, () => {
  it('fits the game: no wire is too long', () => {
    const { world } = setUp();
    expect(longWires(world)).toEqual([]);
  });

  it('is what the handed-out blueprint contains', () => {
    // chests are empty in both: a blueprint does not say what is in them
    const made = new SimulationWorld();
    buildDispatcher(made);
    const shipped = new SimulationWorld();
    shipped.loadBlueprint(fs.readFileSync('showcases/rail-dispatcher/blueprint.txt', 'utf8').trim());
    expect(longWires(shipped)).toEqual([]);
    const combinators = (w: SimulationWorld) =>
      Object.fromEntries(
        [...w.entities.values()]
          .filter((e) => e.isCombinator || e.kind === 'constant')
          .map((e: any) => [e.customName, JSON.parse(JSON.stringify(e.params ?? e.sections.flatMap((x: any) => x.filters.map((f: any) => [f.signal.name, f.count]))))])
      );
    expect(Object.keys(combinators(shipped)).sort()).toEqual(Object.keys(combinators(made)).sort());
    expect(shipped.getAllWires().length).toBe(made.getAllWires().length);
    // the same circuit behaves the same: compare every combinator's output over two polling cycles
    const outputs = (w: SimulationWorld) =>
      [...w.entities.values()]
        .filter((e) => e.isCombinator)
        .sort((a, b) => a.customName!.localeCompare(b.customName!))
        .map((e) => [e.customName, w.getNetworkSignals(e.id, 3)]);
    for (let tick = 0; tick < 240; tick++) {
      made.step();
      shipped.step();
      if (tick % 7 === 0) expect(outputs(shipped), `tick ${tick}`).toEqual(outputs(made));
    }
  });

  it('does nothing without a request', () => {
    const { rail, d } = setUp();
    for (const s of ['W', 'X', 'Y']) d.stations[s].target!.sections[0].filters = [];
    for (const s of ['W', 'X', 'Y']) d.stations[s].target!.commitOutputs();
    rail.run(1000);
    expect(rail.trips).toEqual([]);
  });

  it('supplies every requester from the right providers and brings the trains home', () => {
    const { rail } = setUp();
    const before = ITEMS.map((i) => rail.total(i));
    rail.run(20000);
    for (const [station, wanted] of Object.entries(SETTINGS.targets))
      for (const [item, target] of Object.entries(wanted)) {
        if (!target) continue;
        const have = rail.stock(station, item);
        expect(have, `${station} ${item}`).toBeGreaterThan(target - SETTINGS.minLoad);
        expect(have, `${station} ${item}`).toBeLessThanOrEqual(target + 4);
      }
    expect(ITEMS.map((i) => rail.total(i))).toEqual(before);
    expect(rail.idle).toBe(true);
    // the inserters stop at the ordered amount, give or take what they have in hand
    expect(rail.maxOverLoad).toBeLessThanOrEqual(4);
    // every job is depot -> provider -> requester -> depot
    for (const train of rail.trains) {
      const legs = rail.trips.filter((t) => t.train === train.id).map((t) => rail.d.stations[t.to].station.role);
      expect(legs.length).toBeGreaterThan(0);
      legs.forEach((role, i) => expect(role).toBe(['provider', 'requester', 'depot'][i % 3]));
    }
    // both trains worked, and the iron came first from the provider with the most
    expect(new Set(rail.trips.map((t) => t.train)).size).toBe(2);
    expect(rail.trips[0].to).toBe('C');
  });

  it('picks a new job when a requester is emptied', () => {
    const { rail } = setUp();
    rail.run(20000);
    const done = rail.trips.length;
    rail.fill('X', 'copper-plate', 0);
    rail.run(4000);
    expect(rail.trips.slice(done).map((t) => t.to).slice(0, 2)).toEqual(['B', 'X']);
    expect(rail.stock('X', 'copper-plate')).toBeGreaterThanOrEqual(80);
  });

  it('sends only what the providers have, and waits when there is nothing', () => {
    const { rail } = setUp(2, { A: { item: 'iron-plate', count: 30 }, B: { item: 'copper-plate', count: 0 }, C: { item: 'iron-plate', count: 0 } });
    rail.run(10000);
    expect(rail.stock('W', 'iron-plate') + rail.stock('Y', 'iron-plate')).toBe(30);
    expect(rail.trips.some((t) => t.to === 'B' || t.to === 'C' || t.to === 'X')).toBe(false);
    expect(rail.idle).toBe(true);
  });

  it('works with a single train', () => {
    const { rail } = setUp(1);
    rail.run(30000);
    expect(rail.stock('X', 'copper-plate')).toBeGreaterThan(70);
    expect(rail.stock('W', 'iron-plate')).toBeGreaterThan(110);
  });
});
