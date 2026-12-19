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
import { Point, Station, atStation } from './rail-layout.js';
import { coverWithPower, demoLayout, inFrame, reserveRails } from './rail-demo.js';
import SERVER_MAIN from '../../../showcases/cts/programs/server_main.asm?raw';
import SERVER_AUX from '../../../showcases/cts/programs/server_aux.asm?raw';
import REQUESTER from '../../../showcases/cts/programs/REQU.asm?raw';
import REQUESTER_AUX from '../../../showcases/cts/programs/requ_aux.asm?raw';
import PROVIDER from '../../../showcases/cts/programs/PROV.asm?raw';
import PROVIDER_AUX from '../../../showcases/cts/programs/prov_aux.asm?raw';

/** The programs, as published (one line of each is changed below, and said so on the board). */
export const PROGRAMS = { SERVER_MAIN, SERVER_AUX, REQUESTER, REQUESTER_AUX, PROVIDER, PROVIDER_AUX };

/**
 * Two signals of the programs belong to Smarter Trains, which the game does not have without it:
 * the number of a station and the one-tick `destination` of a departure. They go by other names
 * here, so that the board can be built in a game with no more than the fCPU mod.
 */
export const STATION_NUMBER = V('S');
export const DESTINATION = V('Y');
export const vanilla = (text: string) => text.replaceAll('signal-station-number', 'signal-S').replaceAll('signal-destination', 'signal-Y');
/** The programs as they run on the board. */
export const PROGRAMS_RUN = Object.fromEntries(Object.entries(PROGRAMS).map(([k, v]) => [k, vanilla(v)])) as typeof PROGRAMS;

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

/** What can differ between two boards of the same system: the stations, their goods and what is built around them. */
export interface CtsDesign {
  providers: Record<number, { item: string; stock: number }>;
  requesters: Record<number, { item: string; want: number }>;
  slots: number[];
  /** Where the depot's two fCPUs stand on the map; on the first depot track when unset. */
  servers?: Point;
  /** Long wires go over big electric poles. */
  longRange?: boolean;
  /**
   * The depot offers a provider only while no train stands there or is on its way. Without this a
   * second slot can give the same order while the first train is still held, and the surplus train
   * later waits at the provider and takes on whatever robots bring.
   */
  oneTrainPerProvider?: boolean;
  /** The requesters' own program, when it is not the published one. */
  requesterProgram?: string;
  provider?: (p: { n: number; item: string; chests: StorageChest[] }) => void;
  /** Returns an end that puts what the requester wants on its data wire, in place of its settings. */
  requester?: (p: { yard: Yard; id: string; item: string; want: number; chests: StorageChest[] }) => ReturnType<typeof io>;
  /** Whatever stands apart from the stations; the returned ends give white pulses that start the system. Replaces the start switch. */
  finish?: (yard: Yard) => ReturnType<typeof io>[];
}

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
  /** A provider's count of trains, when the depot is to know it. */
  busy?: ReturnType<typeof output>;
}

export interface Cts {
  stations: Record<number, CtsStation>;
  depotStops: GenericEntity[];
  /** The latch that remembers a departure for the depot's aux fCPU. */
  latch: DeciderCombinator;
  trains: number[];
  /** The layout, for the tool that lays the railway in the game. */
  layout: ReturnType<typeof demoLayout>['layout'];
  /** Where a station stands on the railway. */
  tracks: Station[];
}

export class Maker {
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
  /** A stop beside its track (the frame's y is 2), facing along it. */
  stop(name: string, reads: 'contents' | 'train', label: string): GenericEntity {
    return this.yard.generic('train-stop', { x: 0, y: 2 }, 4, label, (g) => {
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
  /** A pole between the stop and the circuit, where the wires turn to the track. */
  post(): GenericEntity {
    return this.yard.pole({ x: -1.5, y: -2.5 }) as any;
  }
  /** A chest and a stack inserter beside each wagon. */
  chestRow(name: string, loading: boolean, enable?: (g: GenericEntity) => void) {
    const chests: StorageChest[] = [];
    const inserters: GenericEntity[] = [];
    for (let wagon = 0; wagon < SETTINGS_CTS.wagons; wagon++) {
      const a = -10.5 - 7 * wagon;
      chests.push(this.yard.chest({ x: a, y: -2.5 }, `${name}: chest ${wagon + 1}`));
      // an inserter faces what it picks up from: the chest on its left, or the wagon on its right
      const facing = (loading ? 0 : 8) as Direction;
      inserters.push(
        this.yard.generic('stack-inserter', { x: a, y: -1.5 }, facing, `${name}: ${loading ? 'load' : 'unload'} ${wagon + 1}`, (g) => {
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
      [one(DESTINATION)]
    );
    return { delay, pulse };
  }
}

// ---------------------------------------------------------------- stations

/**
 * Cells of a station's circuit, in the coordinates of its track: columns three tiles apart, rows
 * two (the neighbouring track is fourteen tiles away, so a station has a band of twelve, of which
 * the chests and inserters take the first three).
 */
const cells = {
  big: (col: number, row = 0): Point => ({ x: -38 + 3 * col, y: -6 - 2 * row }),
  small: (col: number, row = 0): Point => ({ x: -38.5 + 3 * col, y: -6 - 2 * row }),
  one: (col: number, row = 0): Point => ({ x: -38.5 + 3 * col, y: -6.5 - 2 * row })
};
const c = cells;

function stationConstant(m: Maker, p: Point, label: string, number: number, extra: [SignalID, number][]): ConstantCombinator {
  return m.yard.constant(p, label, [
    [STATION_NUMBER, number],
    [V('L'), SETTINGS_CTS.locomotives],
    [V('W'), SETTINGS_CTS.wagons],
    ...extra
  ]);
}

function provider(d: CtsDesign, m: Maker, number: number, track: Station): CtsStation {
  const { yard } = m;
  const id = `Provider ${number}`;
  const { item, stock } = d.providers[number];
  const main = m.fcpu(c.big(0), `${id}: main fCPU\nPolls come in on the red bus: it answers green when it holds what is asked for, then hands the order to its aux fCPU.`, PROGRAMS_RUN.PROVIDER);
  const toAux = m.whiteToRun(c.small(1), `${id}: start the aux\nThe main fCPU says white to hand over an order; this turns it into the run signal the halted aux fCPU waits for.`);
  const aux = m.fcpu(c.big(2), `${id}: aux fCPU\nWaits for the train, watches it fill, then says which requester it goes to.`, PROGRAMS_RUN.PROVIDER_AUX);
  const toMain = m.runBack(c.small(3), `${id}: start the main\nThe aux fCPU says fcpu-run when the order is done; only that signal reaches the main fCPU.`);
  const settings = stationConstant(m, c.one(0, 1), `${id}: its data\nStation number ${number}, and the locomotives and wagons its trains have. Edit me.`, number, []);
  const stop = m.stop(track.stopName, 'contents', `${id}: train stop\nNamed after its number: [${number}] Provider. It reads the train's cargo and number to the red wire; it is told where the train goes on green.`);
  const post = m.post();
  const { chests, inserters } = m.chestRow(id, true, (g) => {
    g.useCondition = true;
    g.condition = { first_signal: V('H'), comparator: '=', constant: 0 };
  });
  chests.forEach((chest, i) => (chest.inventory = [{ signal: I(item), count: Math.floor(stock / chests.length) + (i < stock % chests.length ? 1 : 0) }]));
  inserters.forEach((g, i) => (g.notes = `${id}: load ${i + 1}\nWorks until the aux fCPU has named the requester: the load is then complete.`));
  const decoders = Object.keys(d.requesters).map((r, k) =>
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
  const after = 4 + Math.max(2, Object.keys(d.requesters).length);
  const held = yard.decider(
    c.small(after),
    0,
    `${id}: train released\nSet when the aux fCPU names the requester (R), kept while that train is still standing here, so that it is counted once and loaded no more.`,
    [when('green', V('R'), '>', 0), or(when('green', V('H'), '>', 0)), and(when('red', V('T'), '>', 0))],
    [one(V('H'))]
  );
  const filter = yard.decider(
    c.small(after + 1),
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
  yard.net('green', io(stop), io(post), ...decoders.map(output));
  let busy: ReturnType<typeof output> | undefined;
  const counting: ReturnType<typeof input>[] = [];
  if (d.oneTrainPerProvider) {
    stop.raw.control_behavior = { ...stop.raw.control_behavior, read_trains_count: true, trains_count_signal: V(String(number)) };
    const tell = yard.arithmetic(c.small(after + 2), 0, `${id}: busy\nThe number of trains standing here or on their way, told to the depot.`, math(V(String(number)), '+', 0, V(String(number))));
    counting.push(input(tell));
    busy = output(tell);
  }
  yard.net('red', io(stop), io(post), input(held), input(filter), ...counting);
  yard.net('red', output(filter), input(aux));
  d.provider?.({ n: number, item, chests });
  return { number, role: 'provider', stop, main, aux, chests, settings, busy };
}

function requester(d: CtsDesign, m: Maker, number: number, track: Station): CtsStation {
  const { yard } = m;
  const id = `Requester ${number}`;
  const { item, want } = d.requesters[number];
  // the one line of the program that names the goods
  const program = (d.requesterProgram ?? PROGRAMS_RUN.REQUESTER).replace('[item=wood]', `[item=${item}]`);
  const main = m.fcpu(c.big(0), `${id}: main fCPU\nWhen polled with its number it says what it is missing, which the depot books with a provider.${item === 'wood' ? '' : `\nLine 9 of the program is changed to ask for ${item}, as the author's readme says to do.`}`, program);
  const toAux = m.whiteToRun(c.small(1), `${id}: start the aux\nThe main fCPU says white to hand over an order.`);
  const aux = m.fcpu(c.big(2), `${id}: aux fCPU\nSays D = 1 (back to the depot afterwards) and counts the trains that have come and gone.`, PROGRAMS_RUN.REQUESTER_AUX);
  const toMain = m.runBack(c.small(3), `${id}: start the main\nThe aux fCPU says fcpu-run when all the trains have come.`);
  const settings = stationConstant(m, c.one(0, 1), `${id}: its data\nStation number ${number}, its trains${d.requester ? '' : `, and how much ${item} it wants to keep`}. Edit me.`, number, d.requester ? [] : [[I(item), want]]);
  const stop = m.stop(track.stopName, 'train', `${id}: train stop\nNamed after its number: [${number}] Requester.`);
  const post = m.post();
  const { chests } = m.chestRow(id, false);
  const missing = yard.arithmetic(c.small(4), 0, `${id}: what is missing\nThe contents of the chests, negated: added to what it wants to keep it leaves what it lacks.`, math(EACH, '*', -1, EACH, 'red'));
  const gone = m.departure((k) => c.small(5 + k), id);
  yard.net('green', output(main), input(toAux), output(toAux), input(aux));
  const wanted = d.requester?.({ yard, id, item, want, chests });
  yard.net('green', input(main), io(settings), output(missing), output(toMain), ...(wanted ? [wanted] : []));
  yard.net('red', ...chests.map(io), input(missing));
  yard.net('red', output(aux), input(toMain));
  yard.net('green', output(aux), io(stop), io(post));
  yard.net('red', io(stop), io(post), input(gone.delay), input(gone.pulse));
  yard.net('green', output(gone.delay), input(gone.pulse));
  yard.net('red', output(gone.pulse), input(aux));
  return { number, role: 'requester', stop, main, aux, chests, settings };
}

/** The depot's main and aux fCPUs, on the first depot track; the slots are built on each track by `slot`. */
function depotBrain(d: CtsDesign, m: Maker) {
  const { yard } = m;
  const main = m.fcpu(c.big(0), 'Depot: main fCPU\nPolls the requesters (grey), then the providers (yellow), books the order and works out how many trains it takes.', PROGRAMS_RUN.SERVER_MAIN);
  const toAux = m.whiteToRun(c.small(1), 'Depot: start the aux\nThe main fCPU says white to hand over a booked order.');
  const aux = m.fcpu(c.big(2), 'Depot: aux fCPU\nSends one train at a time: it offers the order to each depot slot in turn (info = 10, 20…) and counts the departures.', PROGRAMS_RUN.SERVER_AUX);
  const toMain = m.runBack(c.small(3), 'Depot: start the main\nThe aux fCPU says fcpu-run when every train of the order has left.');
  const latch = yard.decider(
    c.small(4),
    0,
    'Depot: departure memory\nFeeds itself: a departure (destination) stays on until the aux fCPU says black for one tick. The aux fCPU may be busy polling when a train leaves.',
    [when('red', V('black'), '=', 0)],
    [{ signal: DESTINATION, copy_count_from_input: true, networks: { red: true, green: true } }]
  );
  const dictionary = yard.constant(c.one(0, 1), 'Depot: stack sizes\nHow many of an item fit in a slot, for working out the trains. The author uses 5 for wood so that a small order already takes several trains.', Object.entries(SETTINGS_CTS.dictionary).map(([n, v]) => [I(n), v] as [SignalID, number]));
  const rest = yard.constant(c.one(1, 1), 'Depot: stack sizes\nThe real sizes of the others.', [[I('iron-plate'), 100], [I('copper-plate'), 100], [I('iron-ore'), 50], [I('copper-ore'), 50], [I('coal'), 50], [I('stone'), 50]]);
  const decoders = Object.keys(d.providers).map((p, k) =>
    yard.decider(
      c.small(5 + k),
      0,
      `Depot: provider ${p} is the destination?\nThe aux fCPU says P = a number; the interrupt needs an icon: this turns P = ${p} into [${p}], the icon in the name of the stop [${p}] Provider.`,
      [when('green', V('P'), '=', Number(p)), ...(d.oneTrainPerProvider ? [and(when('red', V(p), '=', 0))] : [])],
      [one(V(p))]
    )
  );
  /** What gives the pulse on the common wire that starts the main fCPUs. */
  const starts: ReturnType<typeof output>[] = [];
  if (!d.finish) {
    // the pulse that starts the main fCPUs a few ticks after the board starts: they begin halted
    const clock = yard.constant(c.one(0, 2), 'Power-on\nAlways one: the start pulse is made from it.', [[V('A'), 1]]);
    const s1 = yard.arithmetic(c.small(1, 2), 0, 'Power-on: delay 1', math(V('A'), '*', 1, V('A'), 'red'));
    const s2 = yard.arithmetic(c.small(2, 2), 0, 'Power-on: delay 2', math(V('A'), '*', 1, V('A'), 'red'));
    const s3 = yard.arithmetic(c.small(3, 2), 0, 'Power-on: delay 3', math(V('A'), '*', 1, V('A'), 'red'));
    const start = yard.decider(
      c.small(4, 2),
      0,
      'Power-on: start pulse\nOne tick of fcpu-run on the red bus a few ticks after the board starts: every main fCPU begins halted (line 2) and waits for it. Turn the switch on for a moment to do it by hand.',
      [when('red', V('A'), '>', 0), and(when('green', V('A'), '=', 0))],
      [one(V('fcpu-run'))]
    );
    // (however long the switch stays on, the pulse it gives is one tick)
    const button = yard.constant(c.one(5, 2), 'Start switch\nOff. Turn it on for a moment to start every main fCPU by hand (the simulator does it itself).', [[V('B'), 1]]);
    button.enabled = false;
    const b1 = yard.arithmetic(c.small(6, 2), 0, 'Start switch: delay', math(V('B'), '*', 1, V('B'), 'red'));
    const edge = yard.decider(c.small(7, 2), 0, 'Start switch: pulse\nOne tick of fcpu-run on the red bus when the switch goes on.', [when('red', V('B'), '>', 0), and(when('green', V('B'), '=', 0))], [one(V('fcpu-run'))]);
    yard.net('red', io(button), input(b1), input(edge));
    yard.net('green', output(b1), input(edge));
    yard.net('red', io(clock), input(s1));
    yard.net('red', output(s1), input(s2));
    yard.net('red', output(s2), input(s3), input(start));
    yard.net('green', output(s3), input(start));
    starts.push(output(start), output(edge));
  }
  yard.net('green', output(main), input(toAux), output(toAux), input(aux));
  yard.net('green', input(main), io(dictionary), io(rest), output(toMain));
  return { main, toAux, aux, toMain, latch, decoders, starts };
}

/** One depot slot on its own track: its stop, the gate that tells it where to send a train, and the departure circuit. */
function slot(d: CtsDesign, m: Maker, info: number) {
  const { yard } = m;
  const stop = m.stop('Depot', 'train', `Depot: slot ${info}\nTrains wait here. It is told where to send a train only while the aux fCPU is offering the order to this slot (info = ${info}).`);
  const post = m.post();
  const gate = yard.decider(
    { x: -12.5, y: -6 },
    0,
    `Depot: slot ${info} gate\nOpen while the aux fCPU offers slot ${info} (info = ${info}) and the order wants the locomotives and wagons of the trains standing here (the original reads them from the stop; a vanilla stop cannot, so they are set in this gate).`,
    [when('green', V('info'), '=', info), and(when('green', V('L'), '=', SETTINGS_CTS.locomotives)), and(when('green', V('W'), '=', SETTINGS_CTS.wagons))],
    Object.keys(d.providers).map((p) => copy(V(p), 'green'))
  );
  const gone = m.departure((col) => ({ x: -9.5 + 3 * col, y: -6 }), `Depot slot ${info}`);
  return { stop, post, gate, gone };
}

/** The whole system, with its trains standing in the depot slots, on the railway of the rail dispatcher showcase. */
export function buildCts(world: SimulationWorld, d: CtsDesign = SETTINGS_CTS): Cts {
  const yard = new Yard(world);
  yard.longRange = !!d.longRange;
  const m = new Maker(yard);
  const providerNumbers = Object.keys(d.providers).map(Number);
  const requesterNumbers = Object.keys(d.requesters).map(Number);
  const { layout, stations: tracks } = demoLayout(
    { providers: providerNumbers.length, requesters: requesterNumbers.length, depots: d.slots.length },
    { provider: (i) => `[virtual-signal=signal-${providerNumbers[i]}] Provider`, requester: (i) => `[virtual-signal=signal-${requesterNumbers[i]}] Requester`, depot: 'Depot' }
  );
  reserveRails(yard, layout);
  const trackOf = (role: Station['role'], i: number) => tracks.filter((t) => t.role === role)[i];

  const stations: Record<number, CtsStation> = {};
  providerNumbers.forEach((n, i) => (stations[n] = inFrame(yard, trackOf('provider', i), () => provider(d, m, n, trackOf('provider', i)))));
  requesterNumbers.forEach((n, i) => (stations[n] = inFrame(yard, trackOf('requester', i), () => requester(d, m, n, trackOf('requester', i)))));

  // the depot: the brain on the first track, a slot on each
  const inServers = <T,>(build: () => T): T => {
    const map = d.servers;
    if (!map) return inFrame(yard, trackOf('depot', 0), build);
    const before = yard.frame;
    // the same cells as beside a track, moved to the control room
    yard.frame = { at: (p) => ({ x: p.x - cells.big(0).x + map.x, y: p.y - cells.big(0).y + map.y }), dir: (dir) => dir };
    try {
      return build();
    } finally {
      yard.frame = before;
    }
  };
  const brain = inServers(() => depotBrain(d, m));
  const slots = d.slots.map((info, k) => inFrame(yard, trackOf('depot', k), () => slot(d, m, info)));
  const { main, aux, toMain, latch, decoders } = brain;
  const starts = [...brain.starts];
  const pulses = d.finish?.(yard) ?? [];
  if (pulses.length) {
    const run = inServers(() => yard.arithmetic(cells.small(5, 2), 0, 'Start: run\nThe control panel’s white pulse, turned into the run signal on the common wire.', math(V('white'), '*', 1, V('fcpu-run'), 'green')));
    yard.net('green', ...pulses, input(run));
    starts.push(output(run));
  }
  // the aux fCPU's red output: the run signal for the main one, black to clear the memory, and the departures come in here too
  yard.net('red', output(aux), input(toMain), input(latch), ...slots.map((s) => output(s.gone.pulse)));
  yard.net('green', output(latch), input(latch));
  yard.net('red', output(latch), input(aux));
  // what the aux fCPU says to the slots (green): P, L, W and which slot is polled; the decoders add the icon
  yard.net('green', output(aux), ...decoders.flatMap((d) => [input(d), output(d)]), ...slots.map((s) => input(s.gate)));
  slots.forEach((s) => {
    yard.net('green', io(s.stop), io(s.post), output(s.gate));
    yard.net('red', io(s.stop), io(s.post), input(s.gone.delay), input(s.gone.pulse));
    yard.net('green', output(s.gone.delay), input(s.gone.pulse));
  });
  const busy = Object.values(stations).flatMap((s) => (s.busy ? [s.busy] : []));
  if (busy.length) yard.net('red', ...busy, ...decoders.map((dec) => input(dec)));
  stations[1] = { number: 1, role: 'depot', stop: slots[0].stop, main, aux, chests: [], settings: undefined as any };

  // the common red bus: every main fCPU listens and speaks on it
  const mains = [main, ...Object.values(stations).filter((s) => s.number !== 1).map((s) => s.main)];
  yard.net('red', ...starts, ...mains.flatMap((e) => [input(e), output(e)]));

  // trains: one in every depot slot, a locomotive and its wagons behind the stop
  const locomotives: number[] = [];
  const connections: { stock: number; front?: number; back?: number }[] = [];
  const depotTracks = tracks.filter((t) => t.role === 'depot');
  depotTracks.forEach((t) => {
    const heading = t.bank.heading as Direction;
    const cars: BaseEntity[] = [];
    for (let i = 0; i < SETTINGS_CTS.locomotives + SETTINGS_CTS.wagons; i++) {
      const car = new GenericEntity(world.getNextEntityId(), i < SETTINGS_CTS.locomotives ? 'locomotive' : 'cargo-wagon', atStation(t, -3 - 7 * i, 0), heading);
      car.raw = { orientation: (heading as number) / 16 };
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
  coverWithPower(yard, world.entities.values());
  world.resetSimulation();
  stations[1].settings = stations[4]?.settings ?? (undefined as any);
  return { stations, depotStops: slots.map((s) => s.stop), latch, trains: locomotives, layout, tracks };
}
