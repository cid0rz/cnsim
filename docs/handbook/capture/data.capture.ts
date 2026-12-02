/**
 * Runs the 2.0 demo in the simulator and writes everything the handbook quotes: where its parts
 * stand, what every combinator says at chosen ticks, the whole delivery run, the lessons, and the
 * lists of examples and challenges. Run with `node docs/handbook/build.mjs --data`.
 */
import fs from 'node:fs';
import { it } from 'vitest';
import { SimulationWorld } from '../../../src/core/engine/simulation-world.js';
import { BaseEntity } from '../../../src/core/entities/base-entity.js';
import { StorageChest } from '../../../src/core/entities/storage-chest.js';
import { SmallLamp } from '../../../src/core/entities/small-lamp.js';
import { packBoard } from '../../../src/core/board.js';
import { channelOf } from '../../../src/core/probes.js';
import { GenericEntity } from '../../../src/core/entities/passive.js';
import { runCase } from '../../../src/core/engine/test-bench.js';
import { footprintFor } from '../../../src/core/geometry.js';
import { SignalMap } from '../../../src/core/types/signal.js';
import { SHOWCASES } from '../../../src/minigame/showcase/showcases.js';
import { findParts } from '../../../src/minigame/showcase/rail-dispatcher-2-board.js';
import { EXAMPLES, loadExample } from '../../../src/minigame/examples.js';
import { PUZZLE_LEVELS } from '../../../src/minigame/puzzle-definitions.js';
import { ENTITY_CATALOG, CATEGORY_LABELS } from '../../../src/core/entity-catalog.js';
import { PALETTE } from '../../../src/core/entities/factory.js';

const OUT = new URL('../data/', import.meta.url);
const write = (name: string, value: unknown) => fs.writeFileSync(new URL(name, OUT), typeof value === 'string' ? value : JSON.stringify(value));

/** { "virtual:signal-A": 1 } as { "A": 1 }. */
const plain = (map: SignalMap) =>
  Object.fromEntries(Object.entries(map).map(([k, v]) => [k.replace(/^[a-z-]+:/, '').replace(/^signal-/, ''), v]));

function box(list: BaseEntity[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const e of list) {
    const f = footprintFor(e.name, e.direction);
    x0 = Math.min(x0, e.position.x - f.w / 2);
    y0 = Math.min(y0, e.position.y - f.h / 2);
    x1 = Math.max(x1, e.position.x + f.w / 2);
    y1 = Math.max(y1, e.position.y + f.h / 2);
  }
  return { x0, y0, x1, y1 };
}

const describe = (e: BaseEntity) => {
  const [title, ...rest] = (e.customName ?? e.name).split('\n');
  return { id: e.id, name: e.name, kind: e.kind, title, text: rest.join(' '), summary: e.summary(), ...e.position };
};

it('writes the handbook data', { timeout: 300000 }, () => {
  fs.mkdirSync(OUT, { recursive: true });
  const demo = SHOWCASES.find((s) => s.id === 'rail-dispatcher-2')!;
  const load = () => {
    const world = new SimulationWorld();
    world.loadBlueprint(demo.blueprint);
    const probes = demo.setUp!(world);
    return { world, probes, parts: findParts(world) };
  };

  const { world, probes, parts } = load();
  write('demo-board.json', packBoard(world, { probes }));
  const all = [...world.entities.values()];
  const { office, stations } = parts;

  const stages = Object.fromEntries(Object.entries(office.stages).map(([k, list]) => [k, { box: box(list), entities: list.map(describe) }]));
  const staged = new Set(Object.values(office.stages).flat().map((e) => e.id));
  const stationInfo = Object.fromEntries(
    Object.entries(stations).map(([id, s]) => {
      const near = all.filter((e) => e.customName?.startsWith(`${id.length === 1 && 'ABCDWXYZ'.includes(id) ? id : s.station.role === 'depot' ? `Depot ${id}` : id}:`));
      const own = [...near, s.stop, ...s.chests, ...s.inserters];
      return [id, { role: s.station.role, stop: s.stop.id, stopName: s.station.stopName, box: box(own), entities: near.map(describe) }];
    })
  );
  write('parts.json', { bounds: box(all), stages, stations: stationInfo, entityCount: all.length, counts: count(all), staged: staged.size });

  // the lessons, as the app runs them
  write(
    'lessons.json',
    world.bench.cases.map((c) => ({ ...c, result: runCase(world, c.id) }))
  );

  // the first cycle, tick by tick, and what every dispatcher combinator puts out meanwhile
  world.bench.activeCaseId = null;
  world.resetSimulation();
  const radar = office.radar.id;
  const ticks: unknown[] = [];
  const dispatcher = Object.values(office.stages).flat();
  const stationEntities = Object.values(stationInfo).flatMap((s) => s.entities.map((e) => world.getEntity(e.id)!));
  for (let t = 0; t <= 320; t++) {
    if (t > 0) world.step();
    ticks.push({
      t,
      radioGreen: plain(world.getNetworkSignals(radar, 2)),
      radioRed: plain(world.getNetworkSignals(radar, 1)),
      out: Object.fromEntries(
        [...dispatcher, ...stationEntities]
          .map((e) => {
            const m: SignalMap = {};
            for (const o of e.getAllActiveOutputs()) Object.assign(m, o.signals);
            return [e.id, plain(m)] as const;
          })
          .filter(([, m]) => Object.keys(m).length)
      )
    });
  }
  write('first-cycles.json', ticks);

  // the whole delivery run
  const run = load();
  const w = run.world;
  w.maxHistoryLength = 2;
  w.bench.activeCaseId = null;
  w.resetSimulation();
  const st = run.parts.stations;
  const at = (stop?: number) => Object.keys(st).find((id) => st[id].stop.id === stop);
  const total = (id: string) => st[id].chests.reduce((s, c: StorageChest) => s + c.contents().reduce((a, x) => a + x.count, 0), 0);
  const orders: unknown[] = [];
  const events: unknown[] = [];
  const series: unknown[] = [];
  let quiet = 0;
  let last: string[] = [];
  const lamps = new Map<string, boolean>();
  for (let t = 1; t <= 12000 && quiet < 600; t++) {
    w.step();
    const order = plain(run.parts.office.watch.order.getAllActiveOutputs().reduce((m, o) => Object.assign(m, o.signals), {} as SignalMap));
    if (order.check) {
      const pick = (v: number) => 'ABCDWXYZ'.split('').find((l) => order[l] === v);
      orders.push({ t, from: pick(1), to: pick(2), amount: order.output, depot: order['map-marker'] });
    }
    const trains = w.trains.states.map((s, n) => ({
      status: s.status,
      at: s.status === 'moving' ? undefined : at(s.stop),
      from: at(s.from),
      to: at(s.target),
      cargo: Object.values(w.trains.cargo(n)).reduce((a, b) => a + b, 0),
      text: w.trains.describe(n)
    }));
    trains.forEach((tr, n) => {
      const now = tr.status === 'moving' ? `>${tr.to}` : `@${tr.at}`;
      if (now !== last[n]) events.push({ t, train: n + 1, status: tr.status, at: tr.at, from: tr.from, to: tr.to, cargo: tr.cargo });
      last[n] = now;
    });
    for (const [id, s] of Object.entries(st)) {
      for (const [kind, lamp] of [['busy', s.jobLamp], ['fault', s.faultLamp]] as const) {
        if (!lamp) continue;
        const on = (lamp as SmallLamp).isActive;
        if ((lamps.get(`${id}:${kind}`) ?? false) !== on) events.push({ t, station: id, lamp: kind, on });
        lamps.set(`${id}:${kind}`, on);
      }
    }
    if (t % 10 === 0) series.push({ t, stock: Object.fromEntries(Object.keys(st).map((id) => [id, total(id)])), cargo: trains.map((x) => x.cargo) });
    const home = trains.every((x) => x.status === 'waiting' && st[x.at!]?.station.role === 'depot');
    quiet = home && t > 400 ? quiet + 1 : 0;
  }
  write('run.json', { orders, events, series, ticks: w.currentTick });

  write(
    'catalog.json',
    {
      examples: EXAMPLES.map((e) => {
        const x = new SimulationWorld();
        loadExample(x, e);
        return { id: e.id, title: e.title, description: e.description, entities: x.entities.size };
      }),
      levels: PUZZLE_LEVELS.map((l) => ({ title: l.title, difficulty: l.difficulty, objective: l.objective })),
      palette: PALETTE.map((p) => ({ label: p.label, hotkey: p.hotkey })),
      entities: Object.entries(CATEGORY_LABELS).map(([category, label]) => {
        const list = ENTITY_CATALOG.filter((e) => !e.hidden && e.category === category);
        return { label, total: list.length, wired: list.filter((e) => e.cn !== undefined).length, simulated: list.filter((e) => e.simulated).length };
      })
    }
  );
});

function count(list: BaseEntity[]) {
  const out: Record<string, number> = {};
  for (const e of list) out[e.name] = (out[e.name] ?? 0) + 1;
  return out;
}

/**
 * The 1.0 showcase, for the pictures of its guide (capture/classic.mjs): the board with the radio
 * probes the guide shows, and where its parts stand.
 */
it('writes the 1.0 board and where its parts stand', () => {
  const demo = SHOWCASES.find((s) => s.id === 'rail-dispatcher')!;
  const world = new SimulationWorld();
  world.loadBlueprint(demo.blueprint);
  demo.setUp?.(world);
  const all = [...world.entities.values()];
  const radar = all.find((e) => e.kind === 'radar')!;
  const probe = (name: string, connectorId: number, type: 'item' | 'virtual', signal: string, color: string, n: number) => ({
    id: `rail1-${n}`, entityId: radar.id, connectorId, signal: { type, name: signal }, mode: 'network' as const, color,
    names: { [channelOf({ type, name: signal })]: name }
  });
  const GREEN = '#34d399', RED = '#fb7185', AMBER = '#fbbf24', BLUE = '#38bdf8';
  const probes = [
    probe('ask: iron?', 2, 'item', 'iron-plate', GREEN, 0), probe('ask: copper?', 2, 'item', 'copper-plate', GREEN, 1), probe('ask: free depot?', 2, 'virtual', 'signal-D', GREEN, 2),
    probe('C offers', 1, 'virtual', 'signal-C', RED, 3), probe('A offers', 1, 'virtual', 'signal-A', RED, 4), probe('B offers', 1, 'virtual', 'signal-B', RED, 5),
    probe('W needs (negative)', 1, 'virtual', 'signal-W', AMBER, 6), probe('X needs (negative)', 1, 'virtual', 'signal-X', AMBER, 7), probe('Y needs (negative)', 1, 'virtual', 'signal-Y', AMBER, 8),
    probe('depot 1 free', 1, 'virtual', 'signal-1', RED, 9), probe('depot 2 free', 1, 'virtual', 'signal-2', RED, 10), probe('order: items to carry', 2, 'virtual', 'signal-N', BLUE, 11)
  ];
  write('classic-board.json', packBoard(world, { probes }));
  const named = (match: RegExp) => all.filter((e) => match.test(e.customName ?? '') || match.test((e as GenericEntity).raw?.station ?? ''));
  const boxes = {
    bounds: box(all),
    dispatcher: box(named(/^(Dispatcher|Stock of|Need of|Depots with|Match|Order|Amount|Largest)/)),
    depots: box(named(/^(Depot [12]\b|Depot$)/)),
    provider: box(named(/^(C:|\[C\] Load)/)),
    requester: box(named(/^(W:|\[W\] Drop)/))
  };
  write('classic-parts.json', boxes);
});
