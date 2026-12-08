import { describe, expect, it } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { BlueprintData, BlueprintEntity } from '../src/core/blueprint/serialize.js';
import { decodeBlueprintString } from '../src/core/blueprint/decoder.js';
import { StorageChest } from '../src/core/entities/storage-chest.js';
import { GenericEntity } from '../src/core/entities/passive.js';
import { bind, conditionOfType, conditionText, evaluateConditions, stationLabel, TrainSight, WaitCondition } from '../src/core/trains/schedule.js';

const signal = (name: string) => ({ type: 'virtual', name: `signal-${name}` });
const timed = (ticks: number): WaitCondition => ({ type: 'time', ticks });
const when = (name: string, comparator = '>', constant = 0): WaitCondition => ({ type: 'circuit', condition: { first_signal: signal(name), comparator, constant } });

/**
 * A straight eastward line with the stops "A" (x 10) and "B" (x 50) and a train of a locomotive
 * and one wagon standing at A. A chest and an inserter load the wagon at A and unload it at B.
 */
function line(records: any[], extra: { entities?: BlueprintEntity[]; wires?: number[][]; interrupts?: any[]; stopB?: object; stopA?: object } = {}) {
  const entities: BlueprintEntity[] = [
    { entity_number: 1, name: 'train-stop', position: { x: 10, y: 2 }, direction: 4, station: 'A', ...extra.stopA },
    { entity_number: 2, name: 'train-stop', position: { x: 50, y: 2 }, direction: 4, station: 'B', ...extra.stopB },
    { entity_number: 3, name: 'locomotive', position: { x: 7, y: 0 }, orientation: 0.25 },
    { entity_number: 4, name: 'cargo-wagon', position: { x: 0, y: 0 }, orientation: 0.25 },
    { entity_number: 5, name: 'steel-chest', position: { x: 0.5, y: -2.5 }, items: [{ id: { name: 'iron-plate' }, items: { in_inventory: [{ inventory: 1, stack: 0, count: 30 }] } }] },
    { entity_number: 6, name: 'fast-inserter', position: { x: 0.5, y: -1.5 }, override_stack_size: 2 },
    { entity_number: 7, name: 'steel-chest', position: { x: 40.5, y: -2.5 } },
    { entity_number: 8, name: 'fast-inserter', position: { x: 40.5, y: -1.5 }, direction: 8 },
    ...(extra.entities ?? [])
  ];
  const bp: BlueprintData = {
    entities,
    wires: extra.wires,
    version: 562949955256320,
    schedules: [{ locomotives: [3], schedule: { records, interrupts: extra.interrupts } }],
    stock_connections: [
      { stock: 3, back: 4 },
      { stock: 4, front: 3 }
    ]
  };
  const world = new SimulationWorld();
  world.loadBlueprintData(bp);
  // the stops are 40 tiles apart: 20 ticks a trip
  world.trains.settings.speed = 120;
  const chest = (id: number) => (world.getEntity(id) as StorageChest).contents().reduce((n, i) => n + i.count, 0);
  const train = () => world.trains.states[0];
  const cargo = () => world.trains.cargo(0)['item:iron-plate'] ?? 0;
  return { world, chest, train, cargo };
}

/** A constant combinator and a red wire from it to a stop. */
const command = (id: number, signals: [string, number][], x = 5): BlueprintEntity => ({
  entity_number: id,
  name: 'constant-combinator',
  position: { x: x + 0.5, y: 6.5 },
  control_behavior: { sections: { sections: [{ index: 1, filters: signals.map(([name, count], i) => ({ index: i + 1, ...signal(name), count })) }] } }
});

describe('train schedule conditions', () => {
  const sight: TrainSight = { signals: { 'virtual:signal-B': 2, 'virtual:signal-A': 1 }, cargo: {}, full: false, waited: 10, idle: 3, at: 'A', available: () => true };

  it('joins with "and" before "or"', () => {
    const or = (w: WaitCondition): WaitCondition => ({ ...w, compare_type: 'or' });
    expect(evaluateConditions([timed(5), timed(50)], sight).met).toBe(false);
    expect(evaluateConditions([timed(50), or(timed(5)), { type: 'empty' }], sight).met).toBe(true);
    expect(evaluateConditions([timed(50), or(timed(5)), { type: 'full' }], sight).met).toBe(false);
    expect(evaluateConditions([], sight).met).toBe(false);
  });

  it('binds a wildcard to the first matching signal in game order', () => {
    expect(evaluateConditions([when('signal-parameter')], sight).found.signal?.name).toBe('signal-A');
    expect(evaluateConditions([when('signal-parameter', '>', 1)], sight).found.signal?.name).toBe('signal-B');
  });

  it('keeps the signal and the item wildcard apart, as the game does', () => {
    const loaded = { ...sight, cargo: { 'item:iron-plate': 40 } };
    const carrying: WaitCondition = { type: 'item_count', condition: { first_signal: signal('item-parameter'), comparator: '>', constant: 0 } };
    const { found } = evaluateConditions([when('signal-parameter'), carrying], loaded);
    expect([found.signal?.name, found.item?.name]).toEqual(['signal-A', 'iron-plate']);
    const tag = (name: string) => `[virtual-signal=signal-${name}-parameter] Drop`;
    expect(bind({ station: tag('signal') }, found).station).toBe('[virtual-signal=signal-A] Drop');
    expect(bind({ station: tag('item') }, found).station).toBe('[item=iron-plate] Drop');
    // written as an item tag the game leaves it, and the train finds no stop
    expect(bind({ station: '[item=signal-item-parameter] Drop' }, found).station).toBe('[item=signal-item-parameter] Drop');
  });

  it('writes station names for people', () => {
    expect(stationLabel('[virtual-signal=signal-A] Load')).toBe('[A] Load');
    expect(stationLabel('[item=iron-plate] Drop')).toBe('[iron-plate] Drop');
  });
});

describe('wait conditions in words', () => {
  it('describes them for the schedule', () => {
    expect(conditionText(timed(90))).toBe('1.5 s passed');
    expect(conditionText(when('A', '≥', 3))).toBe('circuit A ≥ 3');
    expect(conditionText({ type: 'at_station', station: '[virtual-signal=signal-A] Load' })).toBe('at [A] Load');
    expect(conditionText({ type: 'empty' })).toBe('cargo empty');
  });

  it('keeps what two kinds of condition share when the type changes', () => {
    const circuit = { ...when('B', '<', 2), compare_type: 'or' as const };
    expect(conditionOfType('item_count', circuit)).toEqual({ type: 'item_count', compare_type: 'or', condition: circuit.condition });
    expect(conditionOfType('time', circuit)).toEqual({ type: 'time', compare_type: 'or', ticks: 300 });
    expect(conditionOfType('not_at_station')).toEqual({ type: 'not_at_station', station: '' });
  });
});

describe('editing schedules', () => {
  it('changes where a standing train goes, and keeps the change in the blueprint', () => {
    const { world, train } = line([{ station: 'A', wait_conditions: [timed(1000)] }]);
    world.run(5);
    const { schedule, trains } = world.trains.scheduleOf(4)!; // any car of the train
    expect(trains).toEqual([1]);
    schedule.records = [{ station: 'B', wait_conditions: [timed(10)] }];
    world.touch();
    world.run(25);
    expect(train()).toMatchObject({ status: 'waiting', stop: 2 });
    const again = new SimulationWorld();
    again.loadBlueprint(world.exportBlueprint());
    expect(again.trains.trains[0].schedule.records![0].station).toBe('B');
  });

  it('stops a train whose stops are removed and starts it when one is added', () => {
    const { world, train } = line([
      { station: 'A', wait_conditions: [timed(5)] },
      { station: 'B', wait_conditions: [timed(5)] }
    ]);
    world.run(50); // at or past B
    const { schedule } = world.trains.scheduleOf(3)!;
    schedule.records = [];
    world.touch();
    world.run(30);
    expect(train().status).toBe('idle');
    const at = train().stop;
    expect(at).toBeDefined();
    schedule.records = [{ station: at === 1 ? 'B' : 'A', wait_conditions: [timed(1000)] }];
    world.touch();
    world.run(25);
    expect(train()).toMatchObject({ status: 'waiting', stop: at === 1 ? 2 : 1, index: 0 });
  });

  it('gives a locomotive without a schedule one of its own', () => {
    const { world } = line([{ station: 'A' }], {
      entities: [{ entity_number: 20, name: 'locomotive', position: { x: 30, y: 20 }, orientation: 0.25 }]
    });
    expect(world.trains.scheduleOf(20)).toBeUndefined();
    world.trains.addSchedule(5); // a chest takes none
    world.trains.addSchedule(20);
    world.touch();
    expect(world.trains.trainOf(20)).toBe(1);
    expect(world.trains.states[1].status).toBe('idle');
    expect(world.trains.data.schedules).toHaveLength(2);
  });

  it('draws standing trains car by car and travelling ones as a tag', () => {
    const { world, train } = line([
      { station: 'A', wait_conditions: [timed(5)] },
      { station: 'B', wait_conditions: [timed(500)] }
    ]);
    let [mark] = world.trains.marks();
    expect(mark).toMatchObject({ ref: { car: 3 }, number: 1, moving: false });
    expect(mark.cars.map((c) => [c.name, c.orientation])).toEqual([['locomotive', 0.25], ['cargo-wagon', 0.25]]);
    while (train().status !== 'moving') world.step();
    [mark] = world.trains.marks();
    expect(mark).toMatchObject({ moving: true, cars: [] });
    expect(mark.route).toBeDefined();
  });
});

describe('simulated trains', () => {
  it('finds the train of a blueprint standing at its stop', () => {
    const { world, train, chest } = line([{ station: 'A', wait_conditions: [timed(100)] }]);
    expect(world.trains.trains[0].cars.map((c) => c.name)).toEqual(['locomotive', 'cargo-wagon']);
    expect(train()).toMatchObject({ status: 'waiting', stop: 1 });
    expect(chest(5)).toBe(30);
    expect([...world.trains.carIds()]).toEqual([3, 4]);
  });

  it('loads, travels, unloads and comes back', () => {
    const { world, train, chest, cargo } = line([
      { station: 'A', wait_conditions: [{ type: 'inactivity', ticks: 60 }] },
      { station: 'B', wait_conditions: [{ type: 'empty' }] }
    ]);
    while (train().status === 'waiting') world.step();
    expect([cargo(), chest(5)]).toEqual([30, 0]);
    expect(train()).toMatchObject({ status: 'moving', from: 1, target: 2, duration: 20 });
    const left = world.currentTick;
    while (train().status === 'moving') world.step();
    expect(world.currentTick - left).toBe(20);
    expect(train()).toMatchObject({ status: 'waiting', stop: 2 });
    while (train().stop === 2) world.step();
    // the last plate is still in the inserter's hand when the empty train leaves
    expect([cargo(), chest(7)]).toEqual([0, 29]);
    world.run(21);
    expect(chest(7)).toBe(30);
    expect(train()).toMatchObject({ stop: 1, index: 0 });
  });

  it('moves items only while the inserter condition holds', () => {
    const { world, cargo } = line([{ station: 'A', wait_conditions: [timed(100000)] }], {
      entities: [command(9, [['G', 1]])]
    });
    const inserter = world.getEntity(6) as GenericEntity;
    inserter.useCondition = true;
    inserter.condition = { first_signal: signal('G') as any, comparator: '>', constant: 0 };
    world.addWire(9, 2, 6, 2);
    world.getEntity(9)!.commitOutputs();
    world.resetSimulation();
    // one plate a hand (the override of 2 is more than a fast inserter takes): drops at ticks 14 and 38
    world.run(60);
    expect(cargo()).toBe(2);
    (world.getEntity(9) as any).enabled = false;
    world.touch();
    world.run(200);
    // the third plate stays in the hand, which stopped where it was
    expect(cargo()).toBe(2);
  });

  it('reports the contents and ID of the stopped train and counts trains', () => {
    const reading = { read_from_train: true, read_stopped_train: true, train_stopped_signal: signal('I'), read_trains_count: true };
    const { world } = line([{ station: 'A', wait_conditions: [timed(80)] }, { station: 'B', wait_conditions: [timed(80)] }], { stopA: { control_behavior: reading }, entities: [command(9, [])], wires: [[1, 1, 9, 1]] });
    const read = () => world.getNetworkSignals(1, 1);
    world.run(60);
    expect(read()).toEqual({ 'item:iron-plate': 2, 'virtual:signal-I': 1, 'virtual:signal-C': 1 });
    world.run(25);
    expect(read()).toEqual({});
  });

  it('waits for a signal the stop sends, unless the stop sends nothing', () => {
    const records = [{ station: 'A', wait_conditions: [when('G')] }, { station: 'B', wait_conditions: [timed(1000)] }];
    const sent = line(records, { entities: [command(9, [['G', 1]])], wires: [[9, 1, 1, 1]] });
    sent.world.run(5);
    expect(sent.train().status).toBe('moving');
    const kept = line(records, { entities: [command(9, [['G', 1]])], wires: [[9, 1, 1, 1]], stopA: { control_behavior: { send_to_train: false } } });
    kept.world.run(50);
    expect(kept.train().status).toBe('waiting');
  });

  it('adds the stop an interrupt names after its wildcard, then resumes the schedule', () => {
    const { world, train } = line([{ station: 'A', wait_conditions: [when('anything')] }], {
      stopB: { station: '[virtual-signal=signal-B] Load' },
      interrupts: [
        {
          name: 'fetch',
          conditions: [{ type: 'at_station', station: 'A' }, when('signal-parameter')],
          targets: [{ station: '[virtual-signal=signal-signal-parameter] Load', wait_conditions: [timed(30)] }]
        }
      ],
      entities: [command(9, [['B', 3]])],
      wires: [[9, 1, 1, 1]]
    });
    world.run(5);
    expect(train()).toMatchObject({ status: 'moving', target: 2 });
    expect(world.trains.record(0)?.station).toBe('[virtual-signal=signal-B] Load');
    (world.getEntity(9) as any).enabled = false;
    world.touch();
    world.run(80);
    expect(train()).toMatchObject({ stop: 1, added: [] });
  });

  it('waits at a full destination and goes when there is room', () => {
    const { world, train } = line([{ station: 'A', wait_conditions: [timed(5)] }, { station: 'B', wait_conditions: [timed(1000)] }], {
      stopB: { manual_trains_limit: 0 }
    });
    world.run(40);
    expect(train()).toMatchObject({ status: 'full', stop: 1 });
    (world.getEntity(2) as GenericEntity).raw.manual_trains_limit = 1;
    world.touch();
    world.step();
    expect(train()).toMatchObject({ status: 'moving', target: 2 });
  });

  it('takes a train limit from the wire, where a missing signal means 0', () => {
    const stopB = { manual_trains_limit: 5, control_behavior: { set_trains_limit: true, trains_limit_signal: signal('L') } };
    const { world, train } = line([{ station: 'A', wait_conditions: [timed(5)] }, { station: 'B', wait_conditions: [timed(1000)] }], {
      stopB,
      entities: [command(9, [['Z', 1]], 45)],
      wires: [[9, 1, 2, 1]]
    });
    world.run(40);
    expect(train().status).toBe('full');
    (world.getEntity(9) as any).sections[0].filters = [{ signal: signal('L'), count: 1 }];
    world.touch();
    world.run(3);
    expect(train().status).toBe('moving');
  });

  it('says when no stop has the name', () => {
    const { world, train } = line([{ station: 'A', wait_conditions: [timed(5)] }, { station: 'Nowhere' }]);
    world.run(20);
    expect(train().status).toBe('no-path');
  });

  it('steps back through time and replays the same way', () => {
    const { world, chest, cargo, train } = line([
      { station: 'A', wait_conditions: [{ type: 'inactivity', ticks: 60 }] },
      { station: 'B', wait_conditions: [{ type: 'empty' }] }
    ]);
    const look = () => JSON.stringify([train(), cargo(), chest(5), chest(7)]);
    const seen = [look()];
    for (let i = 0; i < 400; i++) {
      world.step();
      seen.push(look());
    }
    for (let i = 399; i >= 0; i -= 1) {
      world.stepBackward();
      expect(look(), `tick ${i}`).toBe(seen[i]);
    }
    for (let i = 1; i <= 400; i++) {
      world.step();
      expect(look(), `tick ${i} again`).toBe(seen[i]);
    }
    world.resetSimulation();
    expect(look()).toBe(seen[0]);
  });

  it('keeps the history of what a stop and a chest put on the wires', () => {
    const { world } = line([{ station: 'A', wait_conditions: [timed(1000)] }], { entities: [command(9, [])], wires: [[5, 1, 9, 1]] });
    world.run(100);
    const early = world.getHistory()[30];
    expect(world.sampleNetwork(early, 5, 1)['item:iron-plate']).toBe(28);
    expect(world.getNetworkSignals(5, 1)['item:iron-plate']).toBe(25);
  });

  it('keeps schedules, settings and emptied chests through save and export', () => {
    const { world } = line([{ station: 'A', wait_conditions: [timed(1000)] }]);
    (world.getEntity(5) as StorageChest).inventory = [];
    world.removeEntity(8);
    const again = new SimulationWorld();
    again.deserialize(world.serialize(), 50);
    expect(again.trains.settings.speed).toBe(120);
    expect(again.trains.states[0]).toMatchObject({ status: 'waiting', stop: 1 });
    expect((again.getEntity(5) as StorageChest).contents()).toEqual([]);
    world.removeEntity(1); // numbers shift on export
    const bp = decodeBlueprintString(world.exportBlueprint()).blueprint!;
    const number = (name: string) => bp.entities!.find((e) => e.name === name)!.entity_number;
    expect(bp.schedules[0].locomotives).toEqual([number('locomotive')]);
    expect(bp.stock_connections[0]).toEqual({ stock: number('locomotive'), back: number('cargo-wagon') });
    expect(bp.cnsim_trains).toBeUndefined();
  });

  it('follows edits of the board', () => {
    const { world } = line([{ station: 'A', wait_conditions: [timed(1000)] }]);
    world.run(5);
    world.removeEntity(4);
    expect(world.trains.trains[0].cars.map((c) => c.id)).toEqual([3]);
    world.removeEntity(3);
    expect(world.trains.trains).toEqual([]);
    expect(world.getEntity(1)!.driven).toBe(false);
    world.run(5);
  });

  it('takes time in proportion to the distance between the stops', () => {
    const duration = (x: number, speed: number) => {
      const { world, train } = line([{ station: 'B' }], { stopB: { position: { x, y: 2 } } });
      world.trains.settings.speed = speed;
      world.resetSimulation();
      while (train().status !== 'moving' && world.currentTick < 5) world.step();
      return train().duration;
    };
    expect(duration(50, 20)).toBe(120); // 40 tiles at 20 tiles/s
    expect(duration(90, 20)).toBe(240);
    expect(duration(90, 40)).toBe(120);
  });

  it('reads a board saved with a fixed trip time', () => {
    const { world } = line([{ station: 'A', wait_conditions: [timed(1000)] }]);
    const old = { ...JSON.parse(world.serialize()), cnsim_trains: { enabled: false, travelTicks: 20 } };
    world.deserialize(JSON.stringify(old));
    expect(world.trains.settings).toEqual({ enabled: false, speed: 20 });
  });

  it('can be switched off', () => {
    const { world, chest } = line([{ station: 'A', wait_conditions: [timed(1000)] }]);
    world.trains.settings.enabled = false;
    world.resetSimulation();
    world.run(100);
    expect(chest(5)).toBe(30);
    expect(world.trains.carIds().size).toBe(0);
  });
});
