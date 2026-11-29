import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { BaseEntity } from '../src/core/entities/base-entity.js';
import { ConstantCombinator } from '../src/core/entities/constant-combinator.js';
import { GenericEntity } from '../src/core/entities/passive.js';
import { StorageChest } from '../src/core/entities/storage-chest.js';
import { longWires } from '../src/core/wire-reach.js';
import { signalKey } from '../src/core/types/signal.js';
import { I } from '../src/minigame/builder.js';
import { buildDispatcher, ITEMS, SETTINGS } from '../src/minigame/showcase/rail-dispatcher.js';

/**
 * The handed-out blueprint run in the simulator, with its simulated trains. The same file runs with
 * real trains in `test/rail-dispatcher.game.ts`.
 */
const BLUEPRINT = fs.readFileSync('showcases/rail-dispatcher/blueprint.txt', 'utf8').trim();

function setUp(trains = 2, stock: Record<string, { item: string; count: number }> = SETTINGS.stock) {
  const world = new SimulationWorld();
  world.maxHistoryLength = 2;
  world.loadBlueprint(BLUEPRINT);
  // the generator says where each station is; the blueprint may have its origin elsewhere
  const d = buildDispatcher(new SimulationWorld());
  const landmark = [...world.entities.values()].find((e) => e.customName === d.landmark.customName)!;
  const shift = { x: landmark.position.x - d.landmark.position.x, y: landmark.position.y - d.landmark.position.y };
  const here = (e: BaseEntity) =>
    [...world.entities.values()].find((o) => o.name === e.name && o.position.x === e.position.x + shift.x && o.position.y === e.position.y + shift.y)!;
  const stations = Object.fromEntries(
    Object.entries(d.stations).map(([id, s]) => [
      id,
      { role: s.station.role, stop: here(s.stop) as GenericEntity, job: here(s.job), chests: s.chests.map((c) => here(c) as StorageChest), target: s.target && (here(s.target) as ConstantCombinator) }
    ])
  );
  for (const e of world.trains.trains.slice(trains).flatMap((t) => t.cars)) world.removeEntity(e.id);

  const fill = (station: string, item: string, count: number) =>
    stations[station].chests.forEach((c, i) => {
      const n = Math.floor(count / 4) + (i < count % 4 ? 1 : 0);
      c.inventory = n ? [{ signal: I(item), count: n }] : [];
      c.held = undefined;
    });
  for (const id of Object.keys(stations)) fill(id, 'iron-plate', 0);
  for (const [id, s] of Object.entries(stock)) fill(id, s.item, s.count);
  world.resetSimulation();

  const stockOf = (station: string, item: string) =>
    stations[station].chests.reduce((sum, c) => sum + c.contents().filter((s) => s.signal.name === item).reduce((a, s) => a + s.count, 0), 0);
  const total = (item: string) =>
    Object.keys(stations).reduce((sum, id) => sum + stockOf(id, item), 0) +
    world.trains.states.reduce((sum, _, n) => sum + (world.trains.cargo(n)[`item:${item}`] ?? 0), 0);

  const stationAt = (stop: number | undefined) => Object.keys(stations).find((id) => stations[id].stop.id === stop)!;
  const trips: { train: number; from: string; to: string; items: number }[] = [];
  let maxOverLoad = 0;
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      const before = world.trains.states.map((s) => s.status);
      world.step();
      world.trains.states.forEach((state, n) => {
        expect(state.status, `train ${n + 1}`).not.toBe('no-path');
        if (state.status !== 'moving' || before[n] === 'moving') return;
        const from = stationAt(state.from);
        const to = stationAt(state.target);
        const items = Object.values(world.trains.cargo(n)).reduce((a, b) => a + b, 0);
        const wanted = { depot: 'provider', provider: 'requester', requester: 'depot' }[stations[from].role];
        expect(stations[to].role, `train at ${from} sent to ${to}`).toBe(wanted);
        expect(world.trains.trainsAt(state.target!), `trains for station ${to}`).toBe(1);
        if (stations[from].role === 'provider') {
          const ordered = world.getNetworkSignals(stations[from].job.id, 3)[signalKey({ type: 'virtual', name: 'signal-N' })] ?? 0;
          maxOverLoad = Math.max(maxOverLoad, items - ordered);
          expect(items).toBeGreaterThan(0);
        } else expect(items).toBe(0);
        trips.push({ train: n + 1, from, to, items });
      });
    }
  };
  const idle = () => world.trains.states.every((s) => s.status === 'waiting' && stations[stationAt(s.stop)].role === 'depot');
  return { world, stations, fill, stock: stockOf, total, trips, run, idle, overLoad: () => maxOverLoad };
}

describe('rail dispatcher showcase', { timeout: 60000 }, () => {
  it('fits the game: no wire is too long', () => {
    const world = new SimulationWorld();
    buildDispatcher(world);
    expect(longWires(world)).toEqual([]);
  });

  it('is what the handed-out blueprint contains', () => {
    const made = new SimulationWorld();
    buildDispatcher(made);
    const shipped = new SimulationWorld();
    shipped.loadBlueprint(BLUEPRINT);
    expect(longWires(shipped)).toEqual([]);
    // compare the circuits alone: no trains, nothing in the chests
    shipped.trains.settings.enabled = false;
    for (const e of shipped.entities.values()) if (e instanceof StorageChest) e.inventory = [];
    shipped.resetSimulation();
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
    const { world, stations, run, trips } = setUp();
    for (const s of ['W', 'X', 'Y']) stations[s].target!.sections[0].filters = [];
    world.touch();
    run(1000);
    expect(trips).toEqual([]);
  });

  it('supplies every requester from the right providers and brings the trains home', () => {
    const { world, run, stock, total, trips, idle, overLoad, stations } = setUp();
    const before = ITEMS.map(total);
    run(8000);
    for (const [station, wanted] of Object.entries(SETTINGS.targets))
      for (const [item, target] of Object.entries(wanted)) {
        if (!target) continue;
        const have = stock(station, item);
        expect(have, `${station} ${item}`).toBeGreaterThan(target - SETTINGS.minLoad);
        expect(have, `${station} ${item}`).toBeLessThanOrEqual(target + 4);
      }
    expect(ITEMS.map(total)).toEqual(before);
    expect(idle()).toBe(true);
    // the run ends as it did with real trains in the game
    expect([stock('W', 'iron-plate'), stock('X', 'copper-plate'), stock('Y', 'iron-plate')]).toEqual([120, 80, 40]);
    expect([stock('A', 'iron-plate'), stock('B', 'copper-plate'), stock('C', 'iron-plate')]).toEqual([80, 120, 120]);
    // the inserters stop at the ordered amount, give or take what they have in hand
    expect(overLoad()).toBeLessThanOrEqual(4);
    // every job is depot -> provider -> requester -> depot
    for (const train of world.trains.trains) {
      const legs = trips.filter((t) => t.train === train.number).map((t) => stations[t.to].role);
      expect(legs.length).toBeGreaterThan(0);
      legs.forEach((role, i) => expect(role).toBe(['provider', 'requester', 'depot'][i % 3]));
    }
    // both trains worked, and the iron came first from the provider with the most
    expect(new Set(trips.map((t) => t.train)).size).toBe(2);
    expect(trips[0].to).toBe('C');
  });

  it('picks a new job when a requester is emptied', () => {
    const { world, run, fill, stock, trips } = setUp();
    run(8000);
    const done = trips.length;
    fill('X', 'copper-plate', 0);
    world.touch();
    run(3000);
    expect(trips.slice(done).map((t) => t.to).slice(0, 2)).toEqual(['B', 'X']);
    expect(stock('X', 'copper-plate')).toBeGreaterThanOrEqual(80);
  });

  it('sends only what the providers have, and waits when there is nothing', () => {
    const { run, stock, trips, idle } = setUp(2, { A: { item: 'iron-plate', count: 30 } });
    run(5000);
    expect(stock('W', 'iron-plate') + stock('Y', 'iron-plate')).toBe(30);
    expect(trips.some((t) => t.to === 'B' || t.to === 'C' || t.to === 'X')).toBe(false);
    expect(idle()).toBe(true);
  });

  it('works with a single train', () => {
    const { world, run, stock } = setUp(1);
    expect(world.trains.trains.length).toBe(1);
    run(15000);
    expect(stock('X', 'copper-plate')).toBeGreaterThan(70);
    expect(stock('W', 'iron-plate')).toBeGreaterThan(110);
  });
});
