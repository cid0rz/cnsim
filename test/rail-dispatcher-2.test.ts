/**
 * Rail dispatcher 2.0 run in the simulator with its simulated trains: the generator of
 * `src/minigame/showcase/rail-dispatcher-2.ts` builds the board, the tests edit the same constant
 * combinators a player would edit.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { ConstantCombinator } from '../src/core/entities/constant-combinator.js';
import { SmallLamp } from '../src/core/entities/small-lamp.js';
import { StorageChest } from '../src/core/entities/storage-chest.js';
import { longWires } from '../src/core/wire-reach.js';
import { footprintFor } from '../src/core/geometry.js';
import { SignalID, SignalMap, signalKey } from '../src/core/types/signal.js';
import { I, V } from '../src/minigame/builder.js';
import { buildDispatcher2, ITEMS_V2, SETTINGS_V2, startStock } from '../src/minigame/showcase/rail-dispatcher-2.js';
import { findParts, lessonBoard } from '../src/minigame/showcase/rail-dispatcher-2-board.js';
import { SHOWCASES } from '../src/minigame/showcase/showcases.js';
import { runCase } from '../src/core/engine/test-bench.js';
import { openBoard, packBoard } from '../src/core/board.js';
import { clipFromText, instantiate, pasteClip } from '../src/core/engine/clipboard.js';
import { GenericEntity } from '../src/core/entities/passive.js';

const key = (s: SignalID) => signalKey(s);
const item = (name: string) => key(I(name));
const letterOf = (map: SignalMap, value: number) => 'ABCDWXYZ'.split('').filter((l) => map[key(V(l))] === value).join();

function set(constant: ConstantCombinator, filters: [SignalID, number][]) {
  constant.sections[0].filters = filters.map(([signal, count]) => ({ signal, count }));
}

interface Options {
  trains?: number;
  /** Provider chests: item and total, by letter. Providers not named keep the demo's. */
  stock?: Record<string, { item: string; stock: number }>;
  /** Requesters: item and wanted amount, or null for none. Requesters not named keep the demo's. */
  want?: Record<string, { item: string; want: number } | null>;
}

function setUp(options: Options = {}) {
  const world = new SimulationWorld();
  world.maxHistoryLength = 2;
  const d = buildDispatcher2(world, { trains: true });
  const { stations, office } = d;
  for (const car of world.trains.trains.slice(options.trains ?? 3).flatMap((t) => t.cars)) world.removeEntity(car.id);
  const stock = { ...SETTINGS_V2.providers, ...options.stock };
  for (const e of world.entities.values()) if (e instanceof StorageChest) e.inventory = [];
  for (const { chest, item, count } of startStock(stations, stock)) chest.inventory = count ? [{ signal: I(item), count }] : [];
  for (const [id, wish] of Object.entries(options.want ?? {})) set(stations[id].settings.want!, wish ? [[I(wish.item), wish.want]] : []);
  world.resetSimulation();

  const stockOf = (id: string, name?: string) =>
    stations[id].chests.reduce((sum, c) => sum + c.contents().filter((s) => !name || s.signal.name === name).reduce((a, s) => a + s.count, 0), 0);
  const total = (name: string) =>
    Object.keys(stations).reduce((sum, id) => sum + stockOf(id, name), 0) + world.trains.states.reduce((sum, _, n) => sum + (world.trains.cargo(n)[item(name)] ?? 0), 0);
  const stationAt = (stop: number | undefined) => Object.keys(stations).find((id) => stations[id].stop.id === stop)!;

  const orders: { tick: number; from: string; to: string; amount: number; depot: number }[] = [];
  const trips: { tick: number; train: number; from: string; to: string; items: number }[] = [];
  /** What each train is meant to carry on its current job. */
  const ordered = new Map<string, number>();
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      const before = world.trains.states.map((s) => s.status);
      world.step();
      const order = office.watch.order.ownSignals();
      if (order[key(V('check'))]) {
        const sent = { tick: world.currentTick, from: letterOf(order, 1), to: letterOf(order, 2), amount: order[key(V('output'))], depot: order[key(V('map-marker'))] };
        orders.push(sent);
        ordered.set(sent.from, sent.amount);
      }
      world.trains.states.forEach((state, n) => {
        expect(state.status, `train ${n + 1}`).not.toBe('no-path');
        if (state.status !== 'moving' || before[n] === 'moving') return;
        const from = stationAt(state.from);
        const to = stationAt(state.target);
        const items = Object.values(world.trains.cargo(n)).reduce((a, b) => a + b, 0);
        expect(world.trains.trainsAt(state.target!), `trains for station ${to}`).toBe(1);
        trips.push({ tick: world.currentTick, train: n + 1, from, to, items });
      });
    }
  };
  const idle = () => world.trains.states.every((s) => s.status === 'waiting' && stations[stationAt(s.stop)].station.role === 'depot');
  const lit = (lamp: unknown) => (lamp as SmallLamp).isActive;
  const faults = () => Object.keys(stations).filter((id) => stations[id].faultLamp && lit(stations[id].faultLamp));
  return { world, d, stations, office, run, orders, trips, ordered, stockOf, total, stationAt, idle, lit, faults };
}

const legs = (trips: { to: string; train: number }[], stations: ReturnType<typeof setUp>['stations'], train: number) =>
  trips.filter((t) => t.train === train).map((t) => stations[t.to].station.role);

describe('rail dispatcher 2.0: the board', () => {
  it('fits the game: no wire is too long', () => {
    const world = new SimulationWorld();
    buildDispatcher2(world, { trains: true });
    expect(longWires(world)).toEqual([]);
  });

  it('stands every machine within reach of a substation', () => {
    const world = new SimulationWorld();
    buildDispatcher2(world);
    const all = [...world.entities.values()];
    const substations = all.filter((e) => e.name === 'substation');
    // a substation supplies 18 by 18 tiles; a machine needs one of its tiles inside
    const dark = all
      .filter((e) => e.isCombinator || ['radar', 'small-lamp', 'fast-inserter'].includes(e.name))
      .filter((e) => {
        const f = footprintFor(e.name, e.direction);
        return !substations.some((s) => Math.abs(s.position.x - e.position.x) < 9 + f.w / 2 && Math.abs(s.position.y - e.position.y) < 9 + f.h / 2);
      });
    expect(dark.map((e) => e.customName ?? e.name)).toEqual([]);
  });

  it('explains every combinator and starts with three trains that follow a schedule', () => {
    const world = new SimulationWorld();
    buildDispatcher2(world, { trains: true });
    const unnamed = [...world.entities.values()].filter((e) => (e.isCombinator || e.kind === 'constant' || e.kind === 'lamp') && !e.customName);
    expect(unnamed).toEqual([]);
    expect(world.trains.trains.map((t) => t.cars.length)).toEqual([5, 5, 5]);
    expect(world.trains.unsupported()).toEqual([]);
    expect(world.trains.states.map((s) => s.status)).toEqual(['waiting', 'waiting', 'waiting']);
  });
});

describe('rail dispatcher 2.0: the dispatcher', { timeout: 60000 }, () => {
  it('collects every offer and demand on its boards within one cycle', () => {
    const { run, office } = setUp({ trains: 0 });
    run(140);
    const view = (e: { ownSignals(): SignalMap }) => e.ownSignals();
    expect(view(office.watch.offerView)).toEqual({ [item('iron-plate')]: 240, [item('copper-plate')]: 200, [item('steel-plate')]: 120, [item('iron-gear-wheel')]: 240 });
    expect(view(office.watch.demandView)).toEqual({ [item('iron-plate')]: 120, [item('copper-plate')]: 80, [item('steel-plate')]: 60, [item('iron-gear-wheel')]: 100 });
  });

  it('sends one order a cycle, to a different depot each time, serving every item in turn', () => {
    const { run, orders } = setUp();
    run(600);
    expect(orders.slice(0, 3).map((o) => o.depot)).toEqual([1, 2, 4]);
    expect(orders.slice(0, 3).map((o) => `${o.from}>${o.to} ${o.amount}`)).toEqual(['A>W 80', 'B>X 80', 'C>Y 60']);
    // 8 stations of 16 ticks and 24 ticks of matching
    expect(orders[1].tick - orders[0].tick).toBe(152);
  });

  it('sends nothing without a request', () => {
    const { run, orders, trips } = setUp({ want: { W: null, X: null, Y: null, Z: null } });
    run(1500);
    expect(orders).toEqual([]);
    expect(trips).toEqual([]);
  });

  it('sends nothing while no train waits at a depot', () => {
    const { run, orders } = setUp({ trains: 0 });
    run(1500);
    expect(orders).toEqual([]);
  });

  it('can be switched off and on again', () => {
    const { world, office, run, orders } = setUp();
    set(office.settings.enabled, []);
    world.touch();
    run(800);
    expect(orders).toEqual([]);
    set(office.settings.enabled, [[V('green'), 1]]);
    world.touch();
    run(400);
    expect(orders.length).toBeGreaterThan(0);
  });

  it('trades only what the allow list names, once it names something', () => {
    const { world, office, run, orders } = setUp();
    set(office.settings.allow, [[I('copper-plate'), 1]]);
    world.touch();
    run(3000);
    expect(orders.map((o) => o.to)).toEqual(['X']);
  });

  it('serves the higher priority first, however long the others wait', () => {
    const { world, office, run, orders } = setUp({ trains: 1 });
    set(office.settings.requesterPriority, ['W', 'X', 'Y', 'Z'].map((l) => [V(l), l === 'Z' ? 3 : 1]));
    world.touch();
    run(5000);
    expect(orders.slice(0, 2).map((o) => `${o.to} ${o.amount}`)).toEqual(['Z 80', 'Z 20']);
  });

  it('takes the provider with the most, unless another has a higher priority', () => {
    const stock = { B: { item: 'iron-plate', stock: 300 } };
    const most = setUp({ stock });
    most.run(300);
    expect(most.orders[0].from).toBe('B');
    const first = setUp({ stock });
    set(first.office.settings.providerPriority, ['A', 'B', 'C', 'D'].map((l) => [V(l), l === 'A' ? 2 : 1]));
    first.world.touch();
    first.run(300);
    expect(first.orders[0].from).toBe('A');
  });
});

// long simulated runs: GitHub's Windows machines are several times slower than a developer's
describe('rail dispatcher 2.0: deliveries', { timeout: 240000 }, () => {
  it('fills every request exactly and brings the trains home', () => {
    const { run, stockOf, total, trips, orders, idle, stations, faults } = setUp();
    const before = ITEMS_V2.map(total);
    run(8000);
    expect(['W', 'X', 'Y', 'Z'].map((id) => stockOf(id))).toEqual([120, 80, 60, 100]);
    expect(['A', 'B', 'C', 'D'].map((id) => stockOf(id))).toEqual([120, 120, 60, 140]);
    expect(ITEMS_V2.map(total)).toEqual(before);
    expect(idle()).toBe(true);
    expect(faults()).toEqual([]);
    // every loaded leg carries exactly what was ordered
    const loaded = trips.filter((t) => stations[t.to].station.role === 'requester');
    expect(loaded.length).toBe(orders.length);
    for (const trip of loaded) {
      const order = [...orders].reverse().find((o) => o.from === trip.from && o.tick < trip.tick)!;
      expect([trip.to, trip.items]).toEqual([order.to, order.amount]);
    }
    // every job is depot -> provider -> requester -> depot, and every train worked
    for (const train of [1, 2, 3]) {
      const roles = legs(trips, stations, train);
      expect(roles.length).toBeGreaterThan(0);
      roles.forEach((role, i) => expect(role).toBe(['provider', 'requester', 'depot'][i % 3]));
    }
  });

  it('works with a single train', () => {
    const { run, stockOf, idle } = setUp({ trains: 1 });
    run(20000);
    expect(['W', 'X', 'Y', 'Z'].map((id) => stockOf(id))).toEqual([120, 80, 60, 100]);
    expect(idle()).toBe(true);
  });

  it('loads exact amounts, whatever they are', () => {
    const { run, stockOf, orders } = setUp({ want: { W: { item: 'iron-plate', want: 53 }, X: { item: 'copper-plate', want: 81 }, Y: null, Z: null } });
    run(5000);
    expect([stockOf('W'), stockOf('X')]).toEqual([53, 80]);
    expect(orders.map((o) => o.amount).sort()).toEqual([53, 80]);
  });

  it('splits a request by the load limit', () => {
    const { world, office, run, stockOf, orders } = setUp({ trains: 1, want: { W: { item: 'iron-plate', want: 100 }, X: null, Y: null, Z: null } });
    set(office.settings.loadLimit, [[V('battery-full'), 30]]);
    world.touch();
    run(9000);
    expect(orders.map((o) => o.amount)).toEqual([30, 30, 30, 10]);
    expect(stockOf('W')).toBe(100);
  });

  it('answers a new request as soon as stock is used up', () => {
    const { world, stations, run, stockOf, trips } = setUp();
    run(7000);
    const done = trips.length;
    for (const chest of stations.X.chests) {
      chest.inventory = [];
      chest.held = undefined;
    }
    world.touch();
    run(2500);
    expect(trips.slice(done).map((t) => t.to).slice(0, 2)).toEqual(['B', 'X']);
    expect(stockOf('X')).toBe(80);
  });
});

describe('rail dispatcher 2.0: faults', { timeout: 60000 }, () => {
  const onlyIron = { W: { item: 'iron-plate', want: 80 }, X: null, Y: null, Z: null };

  it('sends a half-loaded train on when its provider runs dry, after warning', () => {
    const { world, stations, run, stockOf, faults, idle } = setUp({ trains: 1, want: onlyIron });
    set(stations.A.settings.timeout!, [[V('alert'), 600]]);
    world.touch();
    // empty the chests while the train is being loaded
    for (let i = 0; i < 3000 && !(world.trains.cargo(0)[item('iron-plate')] >= 20); i++) run(1);
    const aboard = () => world.trains.cargo(0)[item('iron-plate')];
    for (const chest of stations.A.chests) chest.held = [];
    world.touch();
    run(100);
    const stuck = aboard();
    expect(stuck).toBeGreaterThanOrEqual(20);
    expect(stuck).toBeLessThan(80);
    expect(faults()).toEqual([]);
    let warned = false;
    for (let i = 0; i < 700 && !warned; i++) {
      run(1);
      warned = faults().includes('A');
    }
    expect(warned).toBe(true);
    run(2500);
    // what was aboard arrived
    expect(stockOf('W')).toBe(stuck);
    expect(faults()).toEqual([]);
    expect(idle()).toBe(true);
  });

  it('warns when a job gets no train', () => {
    const { world, stations, run, faults, orders } = setUp({ trains: 1, want: onlyIron });
    set(stations.A.settings.timeout!, [[V('alert'), 300]]);
    world.touch();
    for (let i = 0; i < 400 && !orders.length; i++) run(1);
    // the stop is closed, so the ordered train cannot come
    stations.A.stop.raw.manual_trains_limit = 0;
    run(600);
    expect(faults()).toContain('A');
    expect(world.trains.states[0].status).toBe('full');
  });

  it('warns when a requester cannot empty its train', () => {
    const { world, stations, run, faults } = setUp({ trains: 1, want: onlyIron });
    for (const inserter of stations.W.inserters) world.removeEntity(inserter.id);
    set(stations.W.settings.timeout!, [[V('alert'), 1200]]);
    world.touch();
    run(3000);
    expect(faults()).toEqual(['W']);
  });

  it('empties a train at the dump if it comes home with cargo', () => {
    const { world, stations, run, trips, stockOf, idle } = setUp({ trains: 1, want: { W: null, X: null, Y: null, Z: null } });
    world.trains.states[0].cargo[2] = { [item('steel-plate')]: 12 };
    run(2000);
    expect(trips.map((t) => stations[t.to].station.role)).toEqual(['dump', 'depot']);
    expect(stockOf('dump', 'steel-plate')).toBe(12);
    expect(idle()).toBe(true);
  });
});

describe('rail dispatcher 2.0: the demo the app opens', { timeout: 120000 }, () => {
  const open = () => {
    const world = new SimulationWorld();
    world.maxHistoryLength = 2;
    const demo = SHOWCASES.find((s) => s.id === 'rail-dispatcher-2')!;
    world.loadBlueprint(demo.blueprint);
    return { world, probes: demo.setUp!(world) };
  };

  it('is the circuit the generator builds, with three trains', () => {
    const { world } = open();
    expect(longWires(world)).toEqual([]);
    expect(world.trains.trains.map((t) => t.cars.length)).toEqual([5, 5, 5]);
    expect(world.trains.unsupported()).toEqual([]);
    const made = new SimulationWorld();
    buildDispatcher2(made, { trains: true });
    expect(world.getAllWires().length).toBe(made.getAllWires().length);
    // the same circuit behaves the same: compare every combinator over a whole delivery
    const parts = findParts(world);
    // all but the depots' fuel chests, which only the blueprint fills
    const outputs = (d: ReturnType<typeof findParts>) =>
      [
        ...Object.values(d.office.stages).flat(),
        ...Object.values(d.stations).flatMap((s) => Object.entries(s.watch).filter(([what]) => what !== 'fuel').map(([, e]) => e))
      ].map((e) => [e.customName, e.ownSignals()]);
    const reference = new SimulationWorld();
    reference.maxHistoryLength = 2;
    const generated = buildDispatcher2(reference, { trains: true });
    for (let tick = 0; tick < 1600; tick++) {
      world.step();
      reference.step();
      if (tick % 13 === 0) expect(outputs(parts), `tick ${tick}`).toEqual(outputs(generated));
    }
  });

  it('opens with named probes that all read something', () => {
    const { world, probes } = open();
    expect(probes.length).toBeGreaterThan(5);
    const seen = new Set<string>();
    for (let tick = 0; tick < 1100; tick++) {
      world.step();
      for (const p of probes) {
        const signals = world.getEntity(p.entityId)!.getActiveOutputSignals(p.connectorId);
        if (signals[signalKey(p.signal!)]) seen.add(p.names![signalKey(p.signal!)]);
      }
    }
    expect(probes.map((p) => p.names![signalKey(p.signal!)]).filter((n) => !seen.has(n))).toEqual([]);
  });

  it('passes all of its lessons', () => {
    const { world } = open();
    expect(world.bench.cases.length).toBe(7);
    for (const tc of world.bench.cases) {
      const result = runCase(world, tc.id);
      const failed = result.results.filter((r) => !r.passed).map((r) => ({ ...r, note: tc.checks.find((c) => c.id === r.checkId)!.note }));
      expect(failed, tc.name).toEqual([]);
    }
  });

  it('keeps probes, lessons and explanations when saved and opened again', () => {
    const { world, probes } = open();
    const copy = new SimulationWorld();
    const board = openBoard(copy, packBoard(world, { probes }));
    expect(board.probes).toEqual(probes);
    expect(copy.bench.cases.length).toBe(7);
    const clock = (w: SimulationWorld) => [...w.entities.values()].find((e) => e.customName === 'CLOCK')!;
    expect(clock(copy).notes).toContain('starts again');
  });
});

// the guide's exercises promise these outcomes
describe('rail dispatcher 2.0: the exercises of the guide', { timeout: 120000 }, () => {
  const toX = (orders: { to: string; amount: number }[]) => orders.filter((o) => o.to === 'X').map((o) => o.amount);

  it('a larger wish is served in several trips', () => {
    const { run, orders, stockOf } = setUp({ want: { X: { item: 'copper-plate', want: 200 } } });
    run(12000);
    expect(toX(orders)).toEqual([80, 80, 40]);
    expect(stockOf('X')).toBe(200);
  });

  it('a smaller load limit makes more trips', () => {
    const { world, office, run, orders } = setUp();
    set(office.settings.loadLimit, [[V('battery-full'), 40]]);
    world.touch();
    run(12000);
    expect(orders.filter((o) => o.to === 'W').map((o) => o.amount)).toEqual([40, 40, 40]);
  });

  it('a second provider of an item is chosen by the size of its stock', () => {
    const { run, orders } = setUp({ stock: { D: { item: 'iron-plate', stock: 300 } } });
    run(400);
    expect([orders[0].from, orders[0].to]).toEqual(['D', 'W']);
  });

  it('a requester added from the kit is served', () => {
    const { world, office, stations } = setUp();
    // paste the kit's requester well below the others
    const clip = clipFromText(fs.readFileSync('showcases/rail-dispatcher-2/kit/requester.txt', 'utf8'))!;
    const content = instantiate(clip);
    const anchor = content.entities.find((e) => e.name === 'train-stop')!;
    const z = stations.Z.stop.position;
    const ids = pasteClip(world, content, z.x - anchor.position.x, z.y + 20 - anchor.position.y);
    const pasted = ids.map((id) => world.getEntity(id)!);
    const named = (start: string) => pasted.find((e) => e.customName?.startsWith(start)) as ConstantCombinator;
    // the four settings the guide asks for
    set(named('W: my letter'), [[V('V'), 1]]);
    (pasted.find((e) => e.name === 'train-stop') as GenericEntity).raw.station = '[virtual-signal=signal-V] Drop';
    set(named('W: WHAT TO KEEP'), [[I('steel-plate'), 40]]);
    const table = office.settings.requesters.sections[0].filters;
    set(office.settings.requesters, [...table.map((f) => [f.signal!, f.count] as [SignalID, number]), [V('V'), 5]]);
    const priorities = office.settings.requesterPriority.sections[0].filters;
    set(office.settings.requesterPriority, [...priorities.map((f) => [f.signal!, f.count] as [SignalID, number]), [V('V'), 1]]);
    world.resetSimulation();
    const newStop = pasted.find((e) => e.name === 'train-stop')!.id;
    let arrived = 0;
    for (let i = 0; i < 9000 && !arrived; i++) {
      world.step();
      world.trains.states.forEach((state, n) => {
        if (state.status === 'waiting' && state.stop === newStop) arrived = world.trains.cargo(n)[item('steel-plate')] ?? 0;
      });
    }
    expect(arrived).toBe(40);
  });
});

describe('rail dispatcher 2.0: the kit', () => {
  const parts = { dispatcher: [80, 0], provider: [17, 1], requester: [13, 1], depot: [12, 1], dump: [0, 1] };
  it.each(Object.entries(parts))('%s holds that part and nothing of its neighbours', (file, [combinators, stops]) => {
    const world = new SimulationWorld();
    world.loadBlueprint(fs.readFileSync(`showcases/rail-dispatcher-2/kit/${file}.txt`, 'utf8').trim());
    const all = [...world.entities.values()];
    const count = (name: string) => all.filter((e) => e.name === name).length;
    expect(all.filter((e) => e.isCombinator || e.kind === 'constant').length).toBe(combinators);
    expect(count('train-stop')).toBe(stops);
    expect(count('electric-energy-interface')).toBe(stops ? 1 : 3);
    expect(count('substation')).toBe(stops ? 2 : 6);
    expect(count('locomotive')).toBe(file === 'depot' ? 1 : 0);
  });
});
