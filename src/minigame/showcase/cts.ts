/**
 * The Cidorz Train System (CTS) by cid0rz, https://github.com/cid0rz/CTS-Cidorz-Train-System (MIT):
 * a depot polls requesters, finds a provider that can fill the order, works out how many trains it
 * takes and sends them one by one. Every station is a pair of fCPUs, a "main" one that talks on
 * the common red wire and an "aux" one that handles the order once it is booked.
 *
 * The six programs are the author's, as published. The board is built here in code, with one
 * change to the original mock-up: it was written for Smarter Trains' smart stops, which choose a
 * train's destination from a station number. Here the stops are vanilla and the trains use
 * Factorio 2.0 interrupts: a small decoder turns a station number (a value) into the icon of that
 * station (a signal type), and the interrupt sends the train to the stop named with that icon.
 *
 * Reading the wires: red is the common bus between the main fCPUs and what a stop reports about
 * its train; green is private to a station: its data, what its main fCPU says to its aux fCPU,
 * and what is sent to its stop.
 */
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { BaseEntity, Direction } from '../../core/entities/base-entity.js';
import { ConstantCombinator } from '../../core/entities/constant-combinator.js';
import { DeciderCombinator } from '../../core/entities/decider-combinator.js';
import { ArithmeticCombinator } from '../../core/entities/arithmetic-combinator.js';
import { createEntity } from '../../core/entities/factory.js';
import { GenericEntity } from '../../core/entities/passive.js';
import { StorageChest } from '../../core/entities/storage-chest.js';
import type { Interrupt, ScheduleRecord, WaitCondition } from '../../core/trains/schedule.js';
import type { FcpuEntity } from '../../plugins/fcpu/entity.js';
import { SignalID } from '../../core/types/signal.js';
import { I, V, EACH, EVERYTHING, ANYTHING } from '../builder.js';
import { Yard, input, output, io, when, and, or, copy, one, math } from './yard.js';
import { Point } from './rail-layout.js';
import SERVER_MAIN from '../../../showcases/cts/programs/server_main.asm?raw';
import SERVER_AUX from '../../../showcases/cts/programs/server_aux.asm?raw';
import REQUESTER from '../../../showcases/cts/programs/REQU.asm?raw';
import REQUESTER_AUX from '../../../showcases/cts/programs/requ_aux.asm?raw';
import PROVIDER from '../../../showcases/cts/programs/PROV.asm?raw';
import PROVIDER_AUX from '../../../showcases/cts/programs/prov_aux.asm?raw';

/** The programs, as published (one line of each is changed below, and said so on the board). */
export const PROGRAMS = { SERVER_MAIN, SERVER_AUX, REQUESTER, REQUESTER_AUX, PROVIDER, PROVIDER_AUX };

// ---------------------------------------------------------------- settings

/** Every station has a number: the signals the programs speak in are values, not names. */
export const SETTINGS_CTS = {
  /** Locomotives and wagons of a train: what every station is told, and what the depot slots check. */
  locomotives: 1,
  wagons: 4,
  providers: { 4: { item: 'wood', stock: 6000 }, 5: { item: 'iron-plate', stock: 4000 } } as Record<number, { item: string; stock: number }>,
  requesters: { 2: { item: 'wood', want: 2000 }, 3: { item: 'iron-plate', want: 2000 } } as Record<number, { item: string; want: number }>,
  /** Depot slots, by the value the depot's aux fCPU polls them with. */
  slots: [10, 20, 30],
  /** What the stack-size dictionary near the depot says. The author's own mock-up uses 5 for wood so that two thousand of it needs more than one train. */
  dictionary: { wood: 5 } as Record<string, number>
};

export const TRAIN_GROUP = 'CTS';

// ---------------------------------------------------------------- trains

const anything = (): WaitCondition => ({ type: 'circuit', condition: { first_signal: ANYTHING, comparator: '>', constant: 0 } });
const PARAMETER = V('signal-parameter');
const picked = (): WaitCondition => ({ type: 'circuit', compare_type: 'and', condition: { first_signal: PARAMETER, comparator: '>', constant: 0 } });
const WILDCARD = '[virtual-signal=signal-signal-parameter]';

export const DEPOT_RECORD: ScheduleRecord = { station: 'Depot', wait_conditions: [anything()] };
export const INTERRUPTS: Interrupt[] = [
  {
    name: 'CTS: fetch',
    inside_interrupt: false,
    conditions: [{ type: 'at_station', station: 'Depot', compare_type: 'and' }, picked()],
    targets: [{ station: `${WILDCARD} Provider`, wait_conditions: [anything()] }]
  },
  {
    name: 'CTS: deliver',
    inside_interrupt: false,
    conditions: [{ type: 'item_count', compare_type: 'and', condition: { first_signal: V('item-parameter'), comparator: '>', constant: 0 } }, picked()],
    // the requester's aux fCPU says D = 1 while it expects trains: that is the smart stop's "back to the depot"
    targets: [{ station: `${WILDCARD} Requester`, wait_conditions: [{ type: 'empty' }, { type: 'circuit', compare_type: 'and', condition: { first_signal: V('D'), comparator: '>', constant: 0 } }] }]
  }
];

// ---------------------------------------------------------------- the pieces

/** x of every stop; the wagons stand to its left (west). */
const SX = 40;
const GREEN_ONLY = { red: false, green: true };
const RED_ONLY = { red: true, green: false };

export interface CtsStation {
  /** The number the programs know it by. */
  number: number;
  role: 'provider' | 'requester' | 'depot';
  stop: GenericEntity;
  main: FcpuEntity;
  aux: FcpuEntity;
  chests: StorageChest[];
  /** What the station is told: station number, locomotives, wagons, and for requesters what it wants. */
  settings: ConstantCombinator;
}

export interface Cts {
  stations: Record<number, CtsStation>;
  depotStops: GenericEntity[];
  /** The one-tick pulse that starts the main fCPUs. */
  start: DeciderCombinator;
  /** The latch that remembers a departure for the depot's aux fCPU. */
  latch: DeciderCombinator;
  trains: number[];
}

class Maker {
  constructor(public yard: Yard) {}

  fcpu(p: Point, label: string, program: string): FcpuEntity {
    const cpu = createEntity('fcpu', this.yard.nextId(), p, 0) as FcpuEntity;
    cpu.setProgram(program);
    return this.yard.place(cpu, label);
  }
  /** The run signal for a halted fCPU: `white` on the wire becomes `fcpu-run`. */
  whiteToRun(p: Point, label: string): ArithmeticCombinator {
    return this.yard.arithmetic(p, 0, label, math(V('white'), '*', 1, V('fcpu-run'), 'green'));
  }
  /** Lets the aux fCPU's `fcpu-run` through to the main fCPU and nothing else. */
  runBack(p: Point, label: string, from: 'red' | 'green' = 'red'): ArithmeticCombinator {
    return this.yard.arithmetic(p, 0, label, math(V('fcpu-run'), '+', 0, V('fcpu-run'), from));
  }
  stop(name: string, y: number, reads: 'contents' | 'train', label: string): GenericEntity {
    return this.yard.generic('train-stop', { x: SX, y: y + 2 }, 4, label, (g) => {
      g.useCondition = false;
      g.raw = {
        station: name,
        manual_trains_limit: 1,
        control_behavior: { send_to_train: true, read_from_train: reads === 'contents', read_stopped_train: true, train_stopped_signal: V('T') }
      };
      // what the stop is sent comes in on green; what it reads from its train goes out on red
      g.inputNetworks = GREEN_ONLY;
      g.outputNetworks = RED_ONLY;
    });
  }
  /** A chest and a stack inserter beside each wagon. */
  chestRow(y: number, name: string, loading: boolean, enable?: (g: GenericEntity) => void) {
    const chests: StorageChest[] = [];
    const inserters: GenericEntity[] = [];
    for (let wagon = 0; wagon < SETTINGS_CTS.wagons; wagon++) {
      const x = SX - 3 - 7 * (SETTINGS_CTS.locomotives + wagon) - 0.5;
      chests.push(this.yard.chest({ x, y: y - 2.5 }, `${name}: chest ${wagon + 1}`));
      const facing = (loading ? 0 : 8) as Direction;
      inserters.push(
        this.yard.generic('stack-inserter', { x, y: y - 1.5 }, facing, `${name}: ${loading ? 'load' : 'unload'} ${wagon + 1}`, (g) => {
          g.raw = { override_stack_size: 5 };
          g.useCondition = false;
          enable?.(g);
        })
      );
    }
    return { chests, inserters };
  }
  /** One tick of `destination` when the train at a stop leaves: the signal Smarter Trains' stops give. */
  departure(p: (col: number) => Point, name: string) {
    const delay = this.yard.arithmetic(p(0), 0, `${name}: delay\nThe train's number, one tick later, on green.`, math(V('T'), '*', 1, V('T'), 'red'));
    const pulse = this.yard.decider(
      p(1),
      0,
      `${name}: departure pulse\nThe train was there a tick ago (green) and is not there now (red): one tick of destination = 1, as Smarter Trains' stops give when a train leaves.`,
      [when('green', V('T'), '>', 0), and(when('red', V('T'), '=', 0))],
      [one(V('destination'))]
    );
    return { delay, pulse };
  }
}

// ---------------------------------------------------------------- stations

/** Cells of a station's circuit: three tiles apart, in rows going north from the track. */
const cellsOf = (y: number) => ({
  big: (col: number, row = 0): Point => ({ x: 4 + 3 * col + 1, y: y - 8 - 3 * row }),
  small: (col: number, row = 0): Point => ({ x: 4 + 3 * col + 0.5, y: y - 8 - 3 * row }),
  one: (col: number, row = 0): Point => ({ x: 4 + 3 * col + 0.5, y: y - 8.5 - 3 * row })
});

const PROVIDER_Y = { 4: 0, 5: 30 } as Record<number, number>;
const REQUESTER_Y = { 2: 132, 3: 162 } as Record<number, number>;
const DEPOT_Y = 76;

function stationConstant(m: Maker, p: Point, label: string, number: number, extra: [SignalID, number][]): ConstantCombinator {
  return m.yard.constant(p, label, [
    [V('station-number'), number],
    [V('L'), SETTINGS_CTS.locomotives],
    [V('W'), SETTINGS_CTS.wagons],
    ...extra
  ]);
}

function provider(m: Maker, number: number): CtsStation {
  const { yard } = m;
  const y = PROVIDER_Y[number];
  const c = cellsOf(y);
  const id = `Provider ${number}`;
  const { item, stock } = SETTINGS_CTS.providers[number];
  const main = m.fcpu(c.big(0), `${id}: main fCPU\nPolls come in on the red bus: it answers green when it holds what is asked for, then hands the order to its aux fCPU.`, PROVIDER);
  const toAux = m.whiteToRun(c.small(1), `${id}: start the aux\nThe main fCPU says white to hand over an order; this turns it into the run signal the halted aux fCPU waits for.`);
  const aux = m.fcpu(c.big(2), `${id}: aux fCPU\nWaits for the train, watches it fill, then says which requester it goes to.`, PROVIDER_AUX);
  const toMain = m.runBack(c.small(3), `${id}: start the main\nThe aux fCPU says fcpu-run when the order is done; only that signal reaches the main fCPU.`);
  const settings = stationConstant(m, c.one(0, 1), `${id}: its data\nStation number ${number}, and the locomotives and wagons its trains have. Edit me.`, number, []);
  const stop = m.stop(`[virtual-signal=signal-${number}] Provider`, y, 'contents', `${id}: train stop\nNamed after its number: [${number}] Provider. It reads the train's cargo and number to the red wire; it is told where the train goes on green.`);
  const { chests, inserters } = m.chestRow(y, id, true, (g) => {
    g.useCondition = true;
    g.condition = { first_signal: V('H'), comparator: '=', constant: 0 };
  });
  chests.forEach((chest, i) => (chest.inventory = [{ signal: I(item), count: Math.floor(stock / chests.length) + (i < stock % chests.length ? 1 : 0) }]));
  inserters.forEach((g, i) => (g.notes = `${id}: load ${i + 1}\nWorks until the aux fCPU has named the requester: the load is then complete.`));
  const decoders = Object.keys(SETTINGS_CTS.requesters).map((r, k) =>
    yard.decider(
      c.small(4 + k),
      0,
      `${id}: requester ${r} is the destination?\nThe aux fCPU says R = a number; the interrupt needs an icon: this turns R = ${r} into [${r}], the icon in the name of the stop [${r}] Requester.`,
      [when('green', V('R'), '=', Number(r))],
      [one(V(r))]
    )
  );
  // Smarter Trains' stops let a train go at once; a vanilla stop keeps it until the stop it is sent to is free.
  // These two keep the aux fCPU from counting a released train twice and the inserters from loading it more meanwhile.
  const held = yard.decider(
    c.small(6),
    0,
    `${id}: train released\nSet when the aux fCPU names the requester (R), kept while that train is still standing here, so that it is counted once and loaded no more.`,
    [when('green', V('R'), '>', 0), or(when('green', V('H'), '>', 0)), and(when('red', V('T'), '>', 0))],
    [one(V('H'))]
  );
  const filter = yard.decider(
    c.small(7),
    0,
    `${id}: train report\nWhat the stop reads from its train reaches the aux fCPU unless the train was already released.`,
    [when('green', V('H'), '=', 0)],
    [copy(EVERYTHING, 'red')]
  );
  // the main fCPU: bus on red, its data on green; its output green goes to the aux
  yard.net('green', output(main), input(toAux), output(toAux), input(aux));
  yard.net('green', input(main), io(settings), ...chests.map(io), output(toMain));
  yard.net('red', output(aux), input(toMain));
  yard.net('green', output(aux), ...decoders.map(input), input(held), output(held), input(filter), ...inserters.map(io));
  yard.net('green', io(stop), ...decoders.map(output));
  yard.net('red', io(stop), input(held), input(filter));
  yard.net('red', output(filter), input(aux));
  return { number, role: 'provider', stop, main, aux, chests, settings };
}

function requester(m: Maker, number: number): CtsStation {
  const { yard } = m;
  const y = REQUESTER_Y[number];
  const c = cellsOf(y);
  const id = `Requester ${number}`;
  const { item, want } = SETTINGS_CTS.requesters[number];
  // the one line of the program that names the goods
  const program = REQUESTER.replace('[item=wood]', `[item=${item}]`);
  const main = m.fcpu(c.big(0), `${id}: main fCPU\nWhen polled with its number it says what it is missing, which the depot books with a provider.${item === 'wood' ? '' : `\nLine 9 of the program is changed to ask for ${item}, as the author's readme says to.`}`, program);
  const toAux = m.whiteToRun(c.small(1), `${id}: start the aux\nThe main fCPU says white to hand over an order.`);
  const aux = m.fcpu(c.big(2), `${id}: aux fCPU\nSays D = 1 (back to the depot afterwards) and counts the trains that have come and gone.`, REQUESTER_AUX);
  const toMain = m.runBack(c.small(3), `${id}: start the main\nThe aux fCPU says fcpu-run when all the trains have come.`);
  const settings = stationConstant(m, c.one(0, 1), `${id}: its data\nStation number ${number}, its trains, and how much ${item} it wants to keep. Edit me.`, number, [[I(item), want]]);
  const stop = m.stop(`[virtual-signal=signal-${number}] Requester`, y, 'train', `${id}: train stop\nNamed after its number: [${number}] Requester.`);
  const { chests } = m.chestRow(y, id, false);
  const missing = yard.arithmetic(c.small(4), 0, `${id}: what is missing\nThe contents of the chests, negated: added to what it wants to keep it leaves what it lacks.`, math(EACH, '*', -1, EACH, 'red'));
  const gone = m.departure((k) => c.small(5 + k), id);
  yard.net('green', output(main), input(toAux), output(toAux), input(aux));
  yard.net('green', input(main), io(settings), output(missing), output(toMain));
  yard.net('red', ...chests.map(io), input(missing));
  yard.net('red', output(aux), input(toMain));
  yard.net('green', output(aux), io(stop));
  yard.net('red', io(stop), input(gone.delay), input(gone.pulse));
  yard.net('green', output(gone.delay), input(gone.pulse));
  yard.net('red', output(gone.pulse), input(aux));
  return { number, role: 'requester', stop, main, aux, chests, settings };
}

function depot(m: Maker): { station: CtsStation; slots: GenericEntity[]; start: DeciderCombinator; latch: DeciderCombinator } {
  const { yard } = m;
  const c = cellsOf(DEPOT_Y);
  const main = m.fcpu(c.big(0), 'Depot: main fCPU\nPolls the requesters (grey), then the providers (yellow), books the order and works out how many trains it takes.', SERVER_MAIN);
  const toAux = m.whiteToRun(c.small(1), 'Depot: start the aux\nThe main fCPU says white to hand over a booked order.');
  const aux = m.fcpu(c.big(2), 'Depot: aux fCPU\nSends one train at a time: it offers the order to each depot slot in turn (info = 10, 20…) and counts the departures.', SERVER_AUX);
  const toMain = m.runBack(c.small(3), 'Depot: start the main\nThe aux fCPU says fcpu-run when every train of the order has left.');
  const latch = yard.decider(
    c.small(4),
    0,
    'Depot: departure memory\nFeeds itself: a departure (destination) stays on until the aux fCPU says black for one tick. The aux fCPU may be busy polling when a train leaves.',
    [when('red', V('black'), '=', 0)],
    [{ signal: V('destination'), copy_count_from_input: true, networks: { red: true, green: true } }]
  );
  const dictionary = yard.constant(c.one(0, 1), 'Depot: stack sizes\nHow many of an item fit in a slot, for working out the trains. The author uses 5 for wood so that a small order already takes several trains.', Object.entries(SETTINGS_CTS.dictionary).map(([n, v]) => [I(n), v] as [SignalID, number]));
  const rest = yard.constant(c.one(1, 1), 'Depot: stack sizes\nThe real sizes of the others.', [[I('iron-plate'), 100], [I('copper-plate'), 100], [I('iron-ore'), 50], [I('copper-ore'), 50], [I('coal'), 50], [I('stone'), 50]]);
  const decoders = Object.keys(SETTINGS_CTS.providers).map((p, k) =>
    yard.decider(
      c.small(5 + k),
      0,
      `Depot: provider ${p} is the destination?\nThe aux fCPU says P = a number; the interrupt needs an icon: this turns P = ${p} into [${p}], the icon in the name of the stop [${p}] Provider.`,
      [when('green', V('P'), '=', Number(p))],
      [one(V(p))]
    )
  );
  // the slots
  const slots: GenericEntity[] = [];
  const gates: DeciderCombinator[] = [];
  const gone: ReturnType<Maker['departure']>[] = [];
  SETTINGS_CTS.slots.forEach((info, k) => {
    const y = DEPOT_Y + 14 * k;
    const stop = m.stop('Depot', y, 'train', `Depot: slot ${info}\nTrains wait here. It is told where to send a train only while the aux fCPU is offering the order to this slot (info = ${info}).`);
    slots.push(stop);
    const at = (a: number, b: number): Point => ({ x: SX + a, y: y + b });
    gates.push(
      yard.decider(
        at(5.5, 2),
        0,
        `Depot: slot ${info} gate\nOpen while the aux fCPU offers slot ${info} (info = ${info}) and the order wants the locomotives and wagons of the trains standing here (the original reads them from the stop; a vanilla stop cannot, so they are set in this gate).`,
        [when('green', V('info'), '=', info), and(when('green', V('L'), '=', SETTINGS_CTS.locomotives)), and(when('green', V('W'), '=', SETTINGS_CTS.wagons))],
        Object.keys(SETTINGS_CTS.providers).map((p) => copy(V(p), 'green'))
      )
    );
    gone.push(m.departure((col) => at(9 + 3 * col, 2), `Depot slot ${info}`));
  });
  // the pulse that starts the four main fCPUs a few ticks after the board starts: they begin halted
  const clock = yard.constant(c.one(0, 2), 'Power-on\nAlways one: the start pulse is made from it.', [[V('A'), 1]]);
  const s1 = yard.arithmetic(c.small(1, 2), 0, 'Power-on: delay 1', math(V('A'), '*', 1, V('A'), 'red'));
  const s2 = yard.arithmetic(c.small(2, 2), 0, 'Power-on: delay 2', math(V('A'), '*', 1, V('A'), 'red'));
  const s3 = yard.arithmetic(c.small(3, 2), 0, 'Power-on: delay 3', math(V('A'), '*', 1, V('A'), 'red'));
  const start = yard.decider(
    c.small(4, 2),
    0,
    'Power-on: start pulse\nOne tick of fcpu-run on the red bus a few ticks after the board starts: every main fCPU begins halted (line 2) and waits for it.',
    [when('red', V('A'), '>', 0), and(when('green', V('A'), '=', 0))],
    [one(V('fcpu-run'))]
  );
  yard.net('red', io(clock), input(s1));
  yard.net('red', output(s1), input(s2));
  yard.net('red', output(s2), input(s3), input(start));
  yard.net('green', output(s3), input(start));

  yard.net('green', output(main), input(toAux), output(toAux), input(aux));
  yard.net('green', input(main), io(dictionary), io(rest), output(toMain));
  // the aux fCPU's red output: the run signal for the main one, black to clear the memory, and the departures come in here too
  yard.net('red', output(aux), input(toMain), input(latch), ...gone.map((g) => output(g.pulse)));
  yard.net('green', output(latch), input(latch));
  yard.net('red', output(latch), input(aux));
  // what the aux fCPU says to the slots (green): P, L, W and which slot is polled; the decoders add the icon
  yard.net('green', output(aux), ...decoders.flatMap((d) => [input(d), output(d)]), ...gates.map(input));
  slots.forEach((stop, k) => {
    yard.net('green', io(stop), output(gates[k]));
    yard.net('red', io(stop), input(gone[k].delay), input(gone[k].pulse));
    yard.net('green', output(gone[k].delay), input(gone[k].pulse));
  });
  const settings = dictionary;
  return { station: { number: 1, role: 'depot', stop: slots[0], main, aux, chests: [], settings }, slots, start, latch };
}

/** The whole system, with its trains standing in the depot slots. */
export function buildCts(world: SimulationWorld): Cts {
  const yard = new Yard(world);
  const m = new Maker(yard);
  // keep the relay poles of long wires off the tracks
  for (const y of [...Object.values(PROVIDER_Y), ...Object.values(REQUESTER_Y), ...SETTINGS_CTS.slots.map((_, k) => DEPOT_Y + 14 * k)]) yard.reserve({ x: SX - 40, y: y - 1 }, { x: SX - 1, y: y + 1 });

  const stations: Record<number, CtsStation> = {};
  for (const n of Object.keys(SETTINGS_CTS.providers)) stations[Number(n)] = provider(m, Number(n));
  const d = depot(m);
  for (const n of Object.keys(SETTINGS_CTS.requesters)) stations[Number(n)] = requester(m, Number(n));
  stations[1] = d.station;

  // the common red bus: every main fCPU listens and speaks on it
  const mains = [d.station, ...Object.values(stations).filter((s) => s.number !== 1)].map((s) => s.main);
  yard.net('red', output(d.start), ...mains.flatMap((e) => [input(e), output(e)]));

  // trains
  const locomotives: number[] = [];
  const connections: { stock: number; front?: number; back?: number }[] = [];
  d.slots.forEach((stop, k) => {
    const cars: BaseEntity[] = [];
    for (let i = 0; i < SETTINGS_CTS.locomotives + SETTINGS_CTS.wagons; i++) {
      const car = new GenericEntity(world.getNextEntityId(), i < SETTINGS_CTS.locomotives ? 'locomotive' : 'cargo-wagon', { x: SX - 3 - 7 * i, y: stop.position.y - 2 }, 4);
      car.raw = { orientation: 0.25 };
      world.addEntity(car);
      cars.push(car);
    }
    cars.forEach((car, i) => connections.push({ stock: car.id, ...(i ? { front: cars[i - 1].id } : {}), ...(i < cars.length - 1 ? { back: cars[i + 1].id } : {}) }));
    locomotives.push(cars[0].id);
  });
  world.trains.data = {
    schedules: [{ locomotives, schedule: { group: TRAIN_GROUP, records: [DEPOT_RECORD], interrupts: INTERRUPTS } }],
    stock_connections: connections
  };
  world.resetSimulation();
  return { stations, depotStops: d.slots, start: d.start, latch: d.latch, trains: locomotives };
}
