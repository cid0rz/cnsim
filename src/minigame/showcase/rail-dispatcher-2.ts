/**
 * Rail dispatcher 2.0: one dispatcher that polls stations over radar, keeps the best offer and
 * demand of every item in two memory cells and sends one exact order per cycle, plus the circuits
 * of the provider, requester, depot and dump stations. The same code builds the board the
 * simulator opens and the circuit that is blueprinted in the game.
 *
 * Reading the wires: on the radar, green is the dispatcher talking and red is the stations
 * answering. Inside a station, green is the "status wire" everyone may listen to and red carries
 * the job memory.
 *
 * Every entity is named after what it does; the lines after the name explain it and show when it is
 * selected on the board or pointed at in the game.
 */
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { BaseEntity, Direction } from '../../core/entities/base-entity.js';
import { ConstantCombinator } from '../../core/entities/constant-combinator.js';
import type { ArithmeticParameters } from '../../core/entities/arithmetic-combinator.js';
import { DeciderCombinator, DeciderCondition } from '../../core/entities/decider-combinator.js';
import { GenericEntity, Radar } from '../../core/entities/passive.js';
import { StorageChest } from '../../core/entities/storage-chest.js';
import type { Interrupt, ScheduleRecord, WaitCondition } from '../../core/trains/schedule.js';
import type { Comparator } from '../../core/math/conditions.js';
import { SignalID } from '../../core/types/signal.js';
import { I, V, EACH, EVERYTHING, ANYTHING } from '../builder.js';
import { Yard, End, input, output, io, RED, GREEN, when, and, or, copy, one, math } from './yard.js';
import { atStation, Point, Station, STATIONS_V2 } from './rail-layout.js';

export const ITEMS_V2 = ['iron-plate', 'copper-plate', 'steel-plate', 'iron-gear-wheel'];

/** The demo's settings; every one of them sits in a constant combinator the owner can edit. */
export const SETTINGS_V2 = {
  /** Ticks the dispatcher spends on one station. */
  slot: 16,
  /** Ticks after the last poll in which the order is decided and sent. */
  match: 24,
  askAfter: 8,
  orderAfter: 16,
  /** Stations stay silent about less than this. */
  minLoad: 10,
  /** Largest load of one trip (the four wagons together). */
  loadLimit: 80,
  /** Slots of a train, for the capacity in items. */
  trainSlots: 160,
  /** Ticks without progress before a station lights its fault lamp. */
  timeout: 3600,
  requesterTimeout: 7200,
  providers: { A: { item: 'iron-plate', stock: 240 }, B: { item: 'copper-plate', stock: 200 }, C: { item: 'steel-plate', stock: 120 }, D: { item: 'iron-gear-wheel', stock: 240 } } as Record<
    string,
    { item: string; stock: number; priority?: number }
  >,
  requesters: { W: { item: 'iron-plate', want: 120 }, X: { item: 'copper-plate', want: 80 }, Y: { item: 'steel-plate', want: 60 }, Z: { item: 'iron-gear-wheel', want: 100 } } as Record<
    string,
    { item: string; want: number; priority?: number }
  >
};

// ---------------------------------------------------------------- signals

/** Signals that travel between dispatcher and stations. */
export const RADIO = {
  info: V('info'), // "this is a poll"
  check: V('check'), // "this is an order"
  ask: V('question-mark'), // "which depot is free?"
  depot: V('map-marker'), // one bit per depot
  amount: V('output') // how much the order moves
};

/** Signals inside a station. */
export const STATION = {
  called: V('exclamation-mark'), // the poll is for me
  ordered: V('star'), // the order is for me
  amount: V('output'), // the job: how much to move
  loaded: V('input'), // items in the train
  before: V('recycle'), // items in the train one tick ago
  remaining: V('minus'), // still to load
  done: V('white-flag'), // load complete, or train arrived
  lock: V('lock'), // a requester waits for a train
  train: V('number-sign'), // ID of the train at the stop
  timer: V('hourglass'), // ticks without progress
  limit: V('alert') // ticks after which that is a fault
};

/** Signals inside the dispatcher. */
export const OFFICE_SIGNALS = {
  clock: V('hourglass'),
  slot: V('clock'),
  tick: V('alarm'),
  providers: V('left-parenthesis'),
  requesters: V('right-parenthesis'),
  stations: V('plus'),
  matchStart: V('sun'),
  askAt: V('clockwise-circle-arrow'),
  orderAt: V('moon'),
  period: V('recycle'),
  requesterIndex: V('snowflake'),
  providerNumber: V('dot'),
  requesterNumber: V('comma'),
  need: V('minus'),
  stock: V('heart'),
  capacity: V('stack-size'),
  limit: V('battery-full'),
  negated: V('multiplication'),
  allowCount: V('no-entry'),
  enabled: V('green')
};

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('');

// ---------------------------------------------------------------- trains

const anything = (): WaitCondition => ({ type: 'circuit', condition: { first_signal: ANYTHING, comparator: '>', constant: 0 } });
const PARAMETER: SignalID = V('signal-parameter');
const picked = (): WaitCondition => ({ type: 'circuit', compare_type: 'and', condition: { first_signal: PARAMETER, comparator: '>', constant: 0 } });
const WILDCARD = '[virtual-signal=signal-signal-parameter]';

/** The one schedule every train shares: a depot record and three interrupts, none naming a station. */
export const TRAIN_GROUP = 'CNSim dispatcher 2';
export const DEPOT_RECORD: ScheduleRecord = { station: 'Depot', wait_conditions: [anything(), { type: 'not_empty', compare_type: 'or' }] };
export const INTERRUPTS: Interrupt[] = [
  {
    name: 'CNSim 2: dump',
    inside_interrupt: false,
    conditions: [
      { type: 'at_station', station: 'Depot', compare_type: 'and' },
      { type: 'not_empty', compare_type: 'and' }
    ],
    targets: [{ station: 'Dump', wait_conditions: [{ type: 'empty' }] }]
  },
  {
    name: 'CNSim 2: fetch',
    inside_interrupt: false,
    conditions: [{ type: 'at_station', station: 'Depot', compare_type: 'and' }, picked()],
    targets: [{ station: `${WILDCARD} Load`, wait_conditions: [anything()] }]
  },
  {
    name: 'CNSim 2: deliver',
    inside_interrupt: false,
    conditions: [{ type: 'item_count', compare_type: 'and', condition: { first_signal: V('item-parameter'), comparator: '>', constant: 0 } }, picked()],
    targets: [{ station: `${WILDCARD} Drop`, wait_conditions: [{ type: 'empty' }] }]
  }
];

// ---------------------------------------------------------------- what gets built

/** A power source (added in the game) and the substations it feeds, to be joined by copper wire. */
export interface PowerSpot {
  source: Point;
  poles: Point[];
}

export interface BuiltStation2 {
  station: Station;
  stop: GenericEntity;
  chests: StorageChest[];
  inserters: GenericEntity[];
  /** The station's settings, by what they set. */
  settings: { letter?: ConstantCombinator; want?: ConstantCombinator; bit?: ConstantCombinator; timeout?: ConstantCombinator };
  /** The combinator that keeps the job; its output is the job memory. */
  job?: DeciderCombinator;
  /** Combinators worth watching, by what they show. */
  watch: Record<string, BaseEntity>;
  jobLamp?: BaseEntity;
  faultLamp?: BaseEntity;
  power: PowerSpot;
}

export interface Office {
  radar: Radar;
  /** The constant that drives the clock; marks where the circuit is. */
  landmark: ConstantCombinator;
  settings: {
    providers: ConstantCombinator;
    requesters: ConstantCombinator;
    providerPriority: ConstantCombinator;
    requesterPriority: ConstantCombinator;
    loadLimit: ConstantCombinator;
    allow: ConstantCombinator;
    enabled: ConstantCombinator;
  };
  /** Combinators worth watching, by what they show. */
  watch: Record<'clock' | 'offers' | 'demands' | 'offerView' | 'demandView' | 'waiting' | 'chosen' | 'amount' | 'order' | 'lastOrder', BaseEntity>;
  power: PowerSpot[];
  /** Combinators of each stage, for the guide and its tests. */
  stages: Record<string, BaseEntity[]>;
}

export interface Dispatcher2 {
  office: Office;
  stations: Record<string, BuiltStation2>;
  /** Locomotive ids, in the order of the depots they start at. */
  trains: number[];
}

// ---------------------------------------------------------------- stations

/** The parts every station has: radio, power, its track and the places of its combinators. */
function frame(yard: Yard, s: Station) {
  const at = (a: number, b: number) => atStation(s, a, b);
  const dir = s.bank.heading as Direction;
  yard.reserve(at(-40, -1), at(3, 1));
  const poles = [yard.substation(at(-28, -10)), yard.substation(at(-10, -10))];
  const power: PowerSpot = { source: at(-19, -10), poles: [poles[0].position, poles[1].position] };
  yard.reserve(at(-20, -11), at(-18, -9));
  /** Combinator cells: nine columns from the radio (left) to the stop (right), two rows. */
  const cell = (column: number, row: 'A' | 'B') => at(-31 + column * 3, row === 'A' ? -5.5 : -8.5);
  return { at, dir, cell, power };
}

function stop(yard: Yard, s: Station, sends: boolean, reads: 'contents' | 'id' | 'nothing') {
  return yard.generic('train-stop', atStation(s, 0, 2), s.bank.heading as Direction, undefined, (g) => {
    g.useCondition = false;
    g.raw = {
      station: s.stopName,
      manual_trains_limit: 1,
      control_behavior: {
        send_to_train: sends,
        read_from_train: reads === 'contents',
        ...(reads === 'id' ? { read_stopped_train: true, train_stopped_signal: STATION.train } : { read_stopped_train: false })
      }
    };
    // the train is sent only what is on red; what the stop reads from the train goes out on green
    g.inputNetworks = { red: true, green: false };
    g.outputNetworks = { red: false, green: true };
  });
}

/** Where the wires to a stop turn towards the track. */
const stopPost = (yard: Yard, s: Station) => yard.pole(atStation(s, -1.5, -2.5));

/** A chest and an inserter beside each of the four wagons. */
function chestRow(yard: Yard, s: Station, loading: boolean) {
  const dir = s.bank.heading as number;
  const chests: StorageChest[] = [];
  const inserters: GenericEntity[] = [];
  for (let wagon = 0; wagon < 4; wagon++) {
    const a = -10.5 - wagon * 7;
    chests.push(yard.chest(atStation(s, a, -2.5), `${s.id}: ${loading ? 'stock' : s.role === 'dump' ? 'dumped' : 'received'} ${wagon + 1}`));
    // an inserter faces what it picks up from: the chest on its left, or the wagon on its right
    const facing = ((dir + (loading ? 12 : 4)) % 16) as Direction;
    inserters.push(
      yard.generic(
        'fast-inserter',
        atStation(s, a, -1.5),
        facing,
        loading ? `${s.id}: load ${wagon + 1}\nWorks while more than ${wagon} items are still to be loaded, so the four inserters never take too many.` : `${s.id}: unload ${wagon + 1}`,
        (g) => {
          g.raw = { override_stack_size: 1 };
          g.useCondition = loading;
          if (loading) g.condition = { first_signal: STATION.remaining, comparator: '>', constant: wagon };
        }
      )
    );
  }
  return { chests, inserters };
}

/** The two lamps by the stop and the progress timer behind the second one. */
function watchdog(yard: Yard, s: Station, cell: ReturnType<typeof frame>['cell'], dir: Direction, busy: SignalID, limit: number, progress: DeciderCondition[], what: string) {
  const timer = yard.decider(
    cell(7, 'B'),
    dir,
    `${s.id}: stopwatch\nCounts the ticks ${what}. The +1 constant feeds its own input; the count drops back as soon as the condition fails.`,
    [when('green', busy, '>'), ...progress.map(and)],
    [copy(STATION.timer, 'red')]
  );
  const tick = yard.constant(atStation(s, -4.5, -8.5), `${s.id}: +1 per tick`, [[STATION.timer, 1]]);
  const timeout = yard.constant(atStation(s, -4.5, -6.5), `${s.id}: fault after this many ticks\nEdit me. 60 ticks are one second.`, [[STATION.limit, limit]]);
  const jobLamp = yard.lamp(atStation(s, -2.5, -4.5), `${s.id}: lamp, busy`, busy);
  const faultLamp = yard.lamp(atStation(s, -2.5, -6.5), `${s.id}: lamp, FAULT\nThe job made no progress for too long: look at the train and the chests.`, STATION.timer, {
    first_signal: STATION.timer,
    comparator: '≥',
    second_signal: STATION.limit
  });
  yard.net('red', io(tick), output(timer), input(timer));
  return { timer, timeout, jobLamp, faultLamp };
}

/** "This message is for me": my letter is on the radio with my role's number. */
function listener(yard: Yard, p: Point, dir: Direction, role: 1 | 2, marker: SignalID, out: SignalID, label: string) {
  return yard.decider(
    p,
    dir,
    label,
    [when('red', EACH, '>'), and(when('green', EACH, '=', role)), and(when('green', marker, '>'))],
    [one(out)]
  );
}

function provider(yard: Yard, s: Station): BuiltStation2 {
  const id = s.id;
  const { at, dir, cell, power } = frame(yard, s);
  const radar = yard.radar(at(-35.5, -7.5), `${id}: radio\nGreen: the dispatcher talks. Red: stations answer.`);
  const trainStop = stop(yard, s, true, 'contents');
  const post = stopPost(yard, s);
  const { chests, inserters } = chestRow(yard, s, true);
  const letter = yard.constant(at(-32.5, -5.5), `${id}: my letter\nEdit me, and rename the stop to match: it must be [${id}] Load.`, [[V(id), 1]]);

  const called = listener(yard, cell(0, 'A'), dir, 1, RADIO.info, STATION.called, `${id}: polled?\nA poll for a provider shows my letter = 1 together with info.`);
  const reply = yard.decider(
    cell(1, 'A'),
    dir,
    `${id}: answer the poll\nIf polled and free, tell the dispatcher what is in my chests (at least ${SETTINGS_V2.minLoad} of an item).`,
    [when('red', EACH, '≥', SETTINGS_V2.minLoad), and(when('green', STATION.called, '>')), and(when('green', STATION.amount, '=', 0))],
    [copy(EACH, 'red')]
  );
  const ordered = listener(yard, cell(2, 'A'), dir, 1, RADIO.check, STATION.ordered, `${id}: ordered?\nAn order that names me shows my letter = 1 together with check.`);
  const delay = yard.arithmetic(cell(3, 'A'), dir, `${id}: hold the order one tick\nThe order is on the air for one tick only; this copy arrives together with "ordered?".`, math(EACH, '+', 0, EACH, 'green'));
  const write = yard.decider(
    cell(5, 'A'),
    dir,
    `${id}: take the job\nIf the order is mine and I am free, write it into the job memory.`,
    [when('green', STATION.ordered, '>'), and(when('green', STATION.amount, '=', 0))],
    [copy(EVERYTHING, 'red')]
  );
  const hold = yard.decider(
    cell(6, 'A'),
    dir,
    `${id}: JOB MEMORY\nFeeds itself, so the job stays until the load was complete (white flag) and the train has left.`,
    [when('red', STATION.amount, '>'), and(when('red', STATION.done, '=', 0)), or(when('red', STATION.amount, '>')), and(when('green', STATION.loaded, '>'))],
    [copy(EVERYTHING, 'red')]
  );
  const full: DeciderCondition = { first_signal: STATION.loaded, first_signal_networks: GREEN, comparator: '≥', second_signal: STATION.amount, second_signal_networks: RED, compare_type: 'and' };
  const stuck: DeciderCondition = { first_signal: STATION.timer, first_signal_networks: GREEN, comparator: '≥', second_signal: STATION.limit, second_signal_networks: GREEN, compare_type: 'and' };
  const working = [when('red', STATION.amount, '>'), and(when('red', STATION.done, '=', 0))];
  const released = yard.decider(
    cell(7, 'A'),
    dir,
    `${id}: loading done?\nRaises the white flag when the ordered amount is aboard, or when loading stopped for too long and something is aboard.`,
    [...working, full, or(working[0]), ...working.slice(1), stuck, and(when('green', STATION.loaded, '>'))],
    [one(STATION.done)]
  );

  const busy = yard.arithmetic(cell(3, 'B'), dir, `${id}: show the job\nPuts the amount of my job on the status wire (0 means free).`, math(STATION.amount, '+', 0, STATION.amount));
  const remaining = yard.arithmetic(cell(4, 'B'), dir, `${id}: still to load\nOrdered amount minus items aboard; the inserters read it.`, {
    first_signal: STATION.amount,
    first_signal_networks: RED,
    operation: '-',
    second_signal: STATION.loaded,
    second_signal_networks: GREEN,
    output_signal: STATION.remaining
  });
  const loaded = yard.arithmetic(cell(5, 'B'), dir, `${id}: count the cargo\nAdds up everything in the train.`, math(EACH, '+', 0, STATION.loaded, 'green'));
  const before = yard.arithmetic(cell(6, 'B'), dir, `${id}: cargo a tick ago\nA one tick delay, to notice whether loading is moving.`, math(STATION.loaded, '+', 0, STATION.before, 'green'));
  const same: DeciderCondition = { first_signal: STATION.loaded, first_signal_networks: GREEN, comparator: '=', second_signal: STATION.before, second_signal_networks: GREEN };
  const dog = watchdog(yard, s, cell, dir, STATION.amount, SETTINGS_V2.timeout, [same], 'a job has waited without the cargo changing');
  const letters = yard.constant(at(-2.5, -8.5), `${id}: the letters\nOnly station letters may be sent to a train; this list filters them out of the job.`, LETTERS.map((l) => [V(l), 1] as [SignalID, number]));
  const command = yard.decider(
    cell(8, 'A'),
    dir,
    `${id}: send the train\nWhen the flag is up, put the requester's letter (value 2 in the job) on the stop's red wire.`,
    [when('red', EACH, '=', 2), and(when('green', EACH, '>')), and(when('red', STATION.done, '>'))],
    [one(EACH)]
  );

  yard.sign(at(-33.5, -10.5), `RADIO: answers polls and takes orders for provider ${id}`, V('info'));
  yard.sign(at(-16.5, -10.5), `JOB: the memory of the order being served`, V('lock'));
  yard.sign(at(-6.5, -10.5), `TRAIN: counts the cargo, loads the exact amount, sends the train on`, V(id));

  yard.net('green', io(radar), input(called), input(ordered), input(delay));
  yard.net('red', io(radar), output(reply));
  yard.net('red', io(letter), input(called), input(ordered));
  yard.net('red', ...chests.map(io), input(reply));
  yard.net('red', output(delay), input(write));
  yard.net('red', output(write), output(hold), output(released), input(hold), input(released), input(command), input(busy), input(remaining));
  yard.net('green', io(trainStop), io(post), input(loaded));
  yard.net(
    'green',
    output(called),
    input(reply),
    output(ordered),
    input(write),
    input(hold),
    input(released),
    output(busy),
    output(loaded),
    input(before),
    output(before),
    input(remaining),
    output(remaining),
    ...inserters.map(io),
    input(dog.timer),
    output(dog.timer),
    io(dog.timeout),
    io(dog.jobLamp),
    io(dog.faultLamp)
  );
  yard.net('green', io(letters), input(command));
  yard.net('red', output(command), io(post), io(trainStop));
  return {
    station: s,
    stop: trainStop,
    chests,
    inserters,
    settings: { letter, timeout: dog.timeout },
    job: hold,
    watch: { reply, job: hold, loaded, remaining, command, timer: dog.timer },
    jobLamp: dog.jobLamp,
    faultLamp: dog.faultLamp,
    power
  };
}

function requester(yard: Yard, s: Station): BuiltStation2 {
  const id = s.id;
  const { at, dir, cell, power } = frame(yard, s);
  const radar = yard.radar(at(-35.5, -7.5), `${id}: radio\nGreen: the dispatcher talks. Red: stations answer.`);
  const trainStop = stop(yard, s, false, 'id');
  const post = stopPost(yard, s);
  const { chests, inserters } = chestRow(yard, s, false);
  const letter = yard.constant(at(-32.5, -5.5), `${id}: my letter\nEdit me, and rename the stop to match: it must be [${id}] Drop.`, [[V(id), 1]]);
  const wish = SETTINGS_V2.requesters[id];
  const want = yard.constant(at(-31.5, -8.5), `${id}: WHAT TO KEEP IN STOCK\nEdit me: one item and how many of it this station should have.`, wish ? [[I(wish.item), wish.want]] : []);

  const called = listener(yard, cell(0, 'A'), dir, 2, RADIO.info, STATION.called, `${id}: polled?\nA poll for a requester shows my letter = 2 together with info.`);
  const reply = yard.decider(
    cell(1, 'A'),
    dir,
    `${id}: answer the poll\nIf polled and no train is coming, tell the dispatcher what is missing (at least ${SETTINGS_V2.minLoad}).`,
    [when('red', EACH, '≥', SETTINGS_V2.minLoad), and(when('green', STATION.called, '>')), and(when('green', STATION.lock, '=', 0))],
    [copy(EACH, 'red')]
  );
  const ordered = listener(yard, cell(2, 'A'), dir, 2, RADIO.check, STATION.ordered, `${id}: ordered?\nAn order that names me shows my letter = 2 together with check.`);
  const need = yard.arithmetic(cell(1, 'B'), dir, `${id}: what is missing\nTurns the chest contents negative; on the same wire as the wanted amount they add up to the shortfall.`, math(EACH, '*', -1, EACH));
  const write = yard.decider(
    cell(5, 'A'),
    dir,
    `${id}: lock\nA train is on its way: remember it.`,
    [when('green', STATION.ordered, '>'), and(when('green', STATION.lock, '=', 0))],
    [one(STATION.lock)]
  );
  const hold = yard.decider(
    cell(6, 'A'),
    dir,
    `${id}: JOB MEMORY\nStays locked until a train has arrived (white flag) and left again.`,
    [when('red', STATION.lock, '>'), and(when('red', STATION.done, '=', 0)), or(when('red', STATION.lock, '>')), and(when('green', STATION.train, '>'))],
    [copy(EVERYTHING, 'red')]
  );
  const arrived = yard.decider(
    cell(7, 'A'),
    dir,
    `${id}: train arrived?\nRaises the white flag when the stop reads a train.`,
    [when('red', STATION.lock, '>'), and(when('red', STATION.done, '=', 0)), and(when('green', STATION.train, '>'))],
    [one(STATION.done)]
  );
  const busy = yard.arithmetic(cell(3, 'B'), dir, `${id}: show the lock\nPuts the lock on the status wire.`, math(STATION.lock, '+', 0, STATION.lock));
  const dog = watchdog(yard, s, cell, dir, STATION.lock, SETTINGS_V2.requesterTimeout, [], 'since a train was ordered');

  yard.sign(at(-33.5, -10.5), `RADIO: answers polls and takes orders for requester ${id}`, V('info'));
  yard.sign(at(-16.5, -10.5), `JOB: remembers that a train is coming`, V('lock'));
  yard.sign(at(-33.5, -9.5), `WISH: edit the constant beside the radio to ask for goods`, V(id));

  yard.net('green', io(radar), input(called), input(ordered));
  yard.net('red', io(radar), output(reply));
  yard.net('red', io(letter), input(called), input(ordered));
  yard.net('red', ...chests.map(io), input(need));
  yard.net('red', io(want), output(need), input(reply));
  yard.net('red', output(write), output(hold), output(arrived), input(hold), input(arrived), input(busy));
  yard.net(
    'green',
    output(called),
    input(reply),
    output(ordered),
    input(write),
    input(hold),
    input(arrived),
    output(busy),
    io(post),
    io(trainStop),
    input(dog.timer),
    output(dog.timer),
    io(dog.timeout),
    io(dog.jobLamp),
    io(dog.faultLamp)
  );
  return {
    station: s,
    stop: trainStop,
    chests,
    inserters,
    settings: { letter, want, timeout: dog.timeout },
    job: hold,
    watch: { need, reply, job: hold, timer: dog.timer },
    jobLamp: dog.jobLamp,
    faultLamp: dog.faultLamp,
    power
  };
}

function depot(yard: Yard, s: Station, index: number): BuiltStation2 {
  const id = `Depot ${s.id}`;
  const { at, dir, cell, power } = frame(yard, s);
  const radar = yard.radar(at(-35.5, -7.5), `${id}: radio\nGreen: the dispatcher talks. Red: stations answer.`);
  const trainStop = stop(yard, s, true, 'id');
  const post = stopPost(yard, s);
  const bit = yard.constant(at(-32.5, -8.5), `${id}: my bit\nEdit me for a new depot: every depot needs its own power of two (1, 2, 4, 8…).`, [[RADIO.depot, 1 << index]]);

  const reply = yard.decider(
    cell(1, 'A'),
    dir,
    `${id}: "I am free"\nWhen the dispatcher asks, a free depot with a train answers its bit. The bits of all depots add up on the radio.`,
    [when('green', RADIO.ask, '>'), and(when('red', STATION.train, '>')), and(when('red', STATION.amount, '=', 0))],
    [copy(RADIO.depot, 'red')]
  );
  const relay = yard.arithmetic(cell(0, 'B'), dir, `${id}: which train is here`, math(STATION.train, '+', 0, STATION.train, 'green'));
  const mine: DeciderCondition = { first_signal: RADIO.depot, first_signal_networks: GREEN, comparator: '=', second_signal: RADIO.depot, second_signal_networks: RED };
  const write = yard.decider(
    cell(5, 'A'),
    dir,
    `${id}: take the job\nAn order carrying my bit is for me: write it into the job memory.`,
    [mine, and(when('green', RADIO.check, '>')), and(when('red', STATION.amount, '=', 0))],
    [copy(EVERYTHING, 'green')]
  );
  const hold = yard.decider(
    cell(6, 'A'),
    dir,
    `${id}: JOB MEMORY\nKeeps the order until the train has left.`,
    [when('red', STATION.amount, '>'), and(when('red', STATION.done, '=', 0)), or(when('red', STATION.amount, '>')), and(when('green', STATION.train, '>'))],
    [copy(EVERYTHING, 'red')]
  );
  const saw = yard.decider(
    cell(7, 'A'),
    dir,
    `${id}: train has the order?\nRaises the white flag once a job and a train meet.`,
    [when('red', STATION.amount, '>'), and(when('red', STATION.done, '=', 0)), and(when('green', STATION.train, '>'))],
    [one(STATION.done)]
  );
  const busy = yard.arithmetic(cell(3, 'B'), dir, `${id}: show the job\nPuts the job's amount on the identity and status wires (0 means free).`, math(STATION.amount, '+', 0, STATION.amount));
  const dog = watchdog(yard, s, cell, dir, STATION.amount, SETTINGS_V2.timeout, [], 'since the order arrived');
  const letters = yard.constant(at(-2.5, -8.5), `${id}: the letters\nOnly station letters may be sent to a train; this list filters them out of the job.`, LETTERS.map((l) => [V(l), 1] as [SignalID, number]));
  const command = yard.decider(
    cell(8, 'A'),
    dir,
    `${id}: send the train\nPut the provider's letter (value 1 in the job) on the stop's red wire.`,
    [when('red', EACH, '=', 1), and(when('green', EACH, '>'))],
    [one(EACH)]
  );
  // fuel for the locomotive waiting here
  const fuel = yard.chest(at(-3.5, -2.5), `${id}: fuel`);
  yard.generic('fast-inserter', at(-3.5, -1.5), (((s.bank.heading as number) + 12) % 16) as Direction, `${id}: refuel`, (g) => {
    g.raw = { override_stack_size: 1 };
    g.useCondition = false;
  });

  yard.sign(at(-33.5, -10.5), `RADIO: ${id} says when it is free`, V('question-mark'));
  yard.sign(at(-16.5, -10.5), `JOB: remembers the order and hands the provider's letter to the train`, V('lock'));
  yard.sign(at(-6.5, -10.5), `DEPOT: empty trains wait and refuel here`, V(s.id));

  yard.net('green', io(radar), input(reply), input(write));
  yard.net('red', io(radar), output(reply));
  yard.net('red', io(bit), output(relay), output(busy), input(reply), input(write));
  yard.net('red', output(write), output(hold), output(saw), input(hold), input(saw), input(command), input(busy));
  yard.net(
    'green',
    io(trainStop),
    io(post),
    input(relay),
    input(hold),
    input(saw),
    output(busy),
    input(dog.timer),
    output(dog.timer),
    io(dog.timeout),
    io(dog.jobLamp),
    io(dog.faultLamp)
  );
  yard.net('green', io(letters), input(command));
  yard.net('red', output(command), io(post), io(trainStop));
  return {
    station: s,
    stop: trainStop,
    chests: [],
    inserters: [],
    settings: { bit, timeout: dog.timeout },
    job: hold,
    watch: { reply, job: hold, command, fuel, timer: dog.timer },
    jobLamp: dog.jobLamp,
    faultLamp: dog.faultLamp,
    power
  };
}

function dump(yard: Yard, s: Station): BuiltStation2 {
  const { at, power } = frame(yard, s);
  const trainStop = stop(yard, s, false, 'nothing');
  const { chests, inserters } = chestRow(yard, s, false);
  yard.sign(at(-6.5, -10.5), 'DUMP: a train that comes home with cargo empties itself here. No circuit needed.', V('trash-bin'));
  return { station: s, stop: trainStop, chests, inserters, settings: {}, watch: {}, power };
}

// ---------------------------------------------------------------- the dispatcher

/** The dispatcher stands inside the loop; its grid starts here, one row per stage. */
export const OFFICE_AT = { x: 54, y: 70 };

function office(yard: Yard): Office {
  const S = OFFICE_SIGNALS;
  const east = 4 as Direction;
  /** Aisles between the columns hold the substations. */
  const columns = [0, 4, 11, 15, 19, 23, 29, 33, 37, 41, 47];
  const spot = (column: number, row: number) => ({ x: OFFICE_AT.x + columns[column] + 1, y: OFFICE_AT.y + row * 4 + 0.5 });
  const single = (column: number, row: number) => ({ x: spot(column, row).x - 0.5, y: spot(column, row).y });
  const stages: Record<string, BaseEntity[]> = {};
  const rows: string[] = [];
  /** Starts the next row: a name plate (its first word shows on the board), and the list its combinators go into. */
  const stage = (title: string, headline: string, text: string, icon: SignalID) => {
    const row = rows.push(title) - 1;
    yard.sign({ x: OFFICE_AT.x - 2.5, y: OFFICE_AT.y + row * 4 + 0.5 }, `${row} ${headline}: ${text}`, icon);
    const list: BaseEntity[] = (stages[title] = []);
    const keep = <T extends BaseEntity>(e: T) => (list.push(e), e);
    return {
      row,
      constant: (c: number, label: string, filters: [SignalID, number][]) => keep(yard.constant(single(c, row), label, filters)),
      decider: (c: number, label: string, conditions: DeciderCondition[], outputs: Parameters<Yard['decider']>[4]) => keep(yard.decider(spot(c, row), east, label, conditions, outputs)),
      arithmetic: (c: number, label: string, p: Partial<ArithmeticParameters>) => keep(yard.arithmetic(spot(c, row), east, label, p)),
      selector: (c: number, label: string, p: Parameters<Yard['selector']>[3]) => keep(yard.selector(spot(c, row), east, label, p)),
      lamp: (c: number, label: string, signal: SignalID, comparator: Comparator, second: SignalID) =>
        yard.lamp(single(c, row), label, signal, { first_signal: signal, comparator, second_signal: second })
    };
  };

  const radar = yard.radar({ x: OFFICE_AT.x + 1.5, y: OFFICE_AT.y - 2.5 }, 'Dispatcher: radio\nGreen: the dispatcher talks (polls, the depot question, orders). Red: stations answer.');
  yard.sign({ x: OFFICE_AT.x + 4.5, y: OFFICE_AT.y - 2.5 }, 'DISPATCHER: read it from top to bottom. Each row is one step.', V('info'));

  const providerIds = STATIONS_V2.filter((s) => s.role === 'provider').map((s) => s.id);
  const requesterIds = STATIONS_V2.filter((s) => s.role === 'requester').map((s) => s.id);

  // ---- 0 tables and times
  const times = stage('tables', 'TABLES', 'EDIT the two tables on the left. From them follows how long one cycle is.', V('info'));
  const tableP = times.constant(0, 'Providers: letter = number\nEDIT ME when you add a provider: give its letter the next number (1, 2, 3…).', providerIds.map((l, i) => [V(l), i + 1]));
  const tableR = times.constant(1, 'Requesters: letter = number\nEDIT ME when you add a requester: give its letter the next number.', requesterIds.map((l, i) => [V(l), i + 1]));
  const nP = times.selector(2, 'Count the providers', { operation: 'count', count_signal: S.providers });
  const nR = times.selector(3, 'Count the requesters', { operation: 'count', count_signal: S.requesters });
  const stations = times.arithmetic(4, 'Stations to poll\nProviders + requesters.', { first_signal: S.providers, first_signal_networks: RED, operation: '+', second_signal: S.requesters, second_signal_networks: GREEN, output_signal: S.stations });
  const m0 = times.arithmetic(5, `Polling ends at tick\nStations x ${SETTINGS_V2.slot} ticks each.`, math(S.stations, '*', SETTINGS_V2.slot, S.matchStart));
  const period = times.arithmetic(6, `Cycle length\n${SETTINGS_V2.match} ticks after polling ends.`, math(S.matchStart, '+', SETTINGS_V2.match, S.period));
  const askAt = times.arithmetic(7, 'When to ask the depots', math(S.matchStart, '+', SETTINGS_V2.askAfter, S.askAt));
  const orderAt = times.arithmetic(8, 'Tick of the order', math(S.matchStart, '+', SETTINGS_V2.orderAfter, S.orderAt));

  const count = stage('clock', 'CLOCK', 'counts ticks, and says whose turn it is and how far into it', V('hourglass'));
  const plus1 = count.constant(0, 'Dispatcher: +1 per tick', [[S.clock, 1]]);
  const clock = count.decider(1, 'CLOCK\nCounts 0, 1, 2… up to the cycle length, then starts again.', [{ first_signal: S.clock, first_signal_networks: RED, comparator: '<', second_signal: S.period, second_signal_networks: GREEN }], [copy(S.clock, 'red')]);
  const clockOut = count.arithmetic(2, 'Clock for everyone', math(S.clock, '+', 0, S.clock));
  const slot = count.arithmetic(3, `Which turn\nClock / ${SETTINGS_V2.slot}: 0 for the first station, 1 for the next…`, math(S.clock, '/', SETTINGS_V2.slot, S.slot, 'green'));
  const tick = count.arithmetic(4, 'Tick within the turn', math(S.clock, '%', SETTINGS_V2.slot, S.tick, 'green'));
  const rIndex = count.arithmetic(5, 'Which requester\nTurns after the last provider belong to the requesters.', { first_signal: S.slot, first_signal_networks: RED, operation: '-', second_signal: S.providers, second_signal_networks: GREEN, output_signal: S.requesterIndex });
  const pollingLamp = count.lamp(7, 'Lamp: polling\nOn while stations are being asked.', S.clock, '<', S.matchStart);
  const matchingLamp = count.lamp(8, 'Lamp: matching\nOn while the order is being decided.', S.clock, '≥', S.matchStart);

  // ---- 2 poll, and views of the two boards
  const ask = stage('poll', 'POLL', 'asks one station after another. On the right: VIEWS of what the boards below hold.', V('info'));
  const pickP = ask.selector(0, 'Provider of this turn\nTakes line number "turn" of the providers table.', { operation: 'select', select_max: false, index_signal: S.slot });
  const pickR = ask.selector(1, 'Requester of this turn', { operation: 'select', select_max: false, index_signal: S.requesterIndex });
  const window = [and(when('green', S.tick, '≥', 4)), and(when('green', S.tick, '≤', 5))];
  const pollP = ask.decider(2, 'POLL A PROVIDER\nPuts its letter = 1 and info on the radio for two ticks.', [when('red', EACH, '>'), ...window], [one(EACH), one(RADIO.info)]);
  const pollR = ask.decider(3, 'POLL A REQUESTER\nPuts its letter = 2 and info on the radio for two ticks.', [when('red', EACH, '>'), ...window], [{ signal: EACH, copy_count_from_input: false, constant: 2 }, one(RADIO.info)]);

  const demandStrip = ask.arithmetic(5, 'demands: drop the priority', math(EACH, 'AND', (1 << 26) - 1, EACH));
  const demandView = ask.arithmetic(6, 'VIEW: LARGEST DEMANDS\nThe amount wanted of each item, read from the demand board. Nothing depends on it.', math(EACH, '>>', 6, EACH));
  const offerStrip = ask.arithmetic(7, 'offers: drop the priority', math(EACH, 'AND', (1 << 26) - 1, EACH));
  const offerView = ask.arithmetic(8, 'VIEW: BEST OFFERS\nThe amount offered of each item, read from the offer board. Nothing depends on it.', math(EACH, '>>', 6, EACH));

  // ---- 3 and 4: the two boards
  const board = (title: 'offers' | 'demands', pick: BaseEntity, ids: string[], settings: typeof SETTINGS_V2.providers | typeof SETTINGS_V2.requesters, numberSignal: SignalID) => {
    const noun = title === 'offers' ? 'offer' : 'demand';
    const who = title === 'offers' ? 'provider' : 'requester';
    const row = stage(`${noun} board`, noun.toUpperCase(), `EDIT priorities on the left. Keeps, for every item, the best ${who}: priority first, then the largest amount`, title === 'offers' ? S.stock : S.need);
    const prio = row.constant(0, `${who === 'provider' ? 'Provider' : 'Requester'} priorities: letter = 1 to 31\nEDIT ME. The higher number ${who === 'provider' ? 'is asked to deliver first' : 'is served first, however long others have waited'}.`, ids.map((l) => [V(l), settings[l]?.priority ?? 1]));
    const number = row.arithmetic(1, `${noun}: ${who} number\nThe table line of the station whose turn it is.`, math(EACH, '+', 0, numberSignal));
    const look = row.decider(2, `${noun}: its priority`, [when('green', EACH, '>'), and(when('red', EACH, '>'))], [copy(EACH, 'green')]);
    const shift = row.arithmetic(3, `${noun}: priority x 2^26\nMoves the priority into the high part of the number.`, math(EACH, '*', 1 << 26, numberSignal));
    const gate = row.decider(4, `${noun}: take the answer\nLets the station's reply in while it is that station's turn.`, [when('red', EACH, '>'), and(when('green', numberSignal, '>'))], [copy(EACH, 'red')]);
    const times64 = row.arithmetic(5, `${noun}: amount x 64\nMakes room for the station number below the amount.`, math(EACH, '*', 64, EACH));
    const pack = row.arithmetic(6, `${noun}: pack the entry\npriority x 2^26 + amount x 64 + station number, in one value per item.`, { first_signal: EACH, first_signal_networks: RED, operation: '+', second_signal: numberSignal, second_signal_networks: GREEN, output_signal: EACH });
    const higher = row.decider(7, `${noun} board: new entry wins\nKeeps the new value of an item if it is larger than the stored one.`, [{ first_signal: EACH, first_signal_networks: RED, comparator: '>', second_signal: EACH, second_signal_networks: GREEN }], [copy(EACH, 'red')]);
    const keep = row.decider(
      8,
      `${noun.toUpperCase()} BOARD\nThe memory: keeps the stored value unless a larger one arrives. One signal per item.`,
      [{ first_signal: EACH, first_signal_networks: GREEN, comparator: '≥', second_signal: EACH, second_signal_networks: RED }, and(when('green', EACH, '>'))],
      [copy(EACH, 'green')]
    );
    const wipeGate = row.decider(9, `${noun} board: new cycle`, [when('red', S.clock, '=', 1)], [copy(EVERYTHING, 'green')]);
    const wipe = row.arithmetic(10, `${noun} board: wipe\nSubtracts the whole board from itself at tick 1, so old news is forgotten.`, math(EACH, '*', -1, EACH));
    return { pick, prio, number, look, shift, gate, times: times64, pack, higher, keep, wipeGate, wipe };
  };
  const offer = board('offers', pickP, providerIds, SETTINGS_V2.providers, S.providerNumber);
  const demand = board('demands', pickR, requesterIds, SETTINGS_V2.requesters, S.requesterNumber);

  // ---- 5 choose the item
  const choose = stage('choose the item', 'CHOOSE', 'wanted AND offered; highest priority first, then the one waiting longest', V('hourglass'));
  const allow = choose.constant(0, 'Allowed items (optional)\nEDIT ME if you like. Leave empty to trade everything; otherwise list the items to trade, each = 1.', []);
  const match = choose.decider(1, 'Wanted and offered\nKeeps the demands whose item somebody offers.', [when('red', EACH, '>'), and(when('green', EACH, '>'))], [copy(EACH, 'red')]);
  const allowCount = choose.selector(2, 'Is there an allow list?\nCounts its lines.', { operation: 'count', count_signal: S.allowCount });
  const allowed = choose.decider(
    3,
    'Allowed items only\nPasses everything while the allow list is empty.',
    [when('red', EACH, '>'), and(when('green', EACH, '>')), or(when('red', EACH, '>')), and(when('green', S.allowCount, '=', 0))],
    [copy(EACH, 'red')]
  );
  const oneMore = choose.decider(4, 'One more cycle of waiting\nOnce a cycle, each matched item gains 1.', [when('red', EACH, '>'), and({ first_signal: S.clock, first_signal_networks: GREEN, comparator: '=', second_signal: S.matchStart, second_signal_networks: GREEN })], [one(EACH)]);
  const waiting = choose.decider(5, 'WAITING TIMES\nThe memory: cycles each item has waited. An item that gets an order starts again from 0.', [when('red', EACH, '>'), and(when('green', EACH, '=', 0))], [copy(EACH, 'red')]);
  const priority = choose.arithmetic(6, 'Priority of the demand', math(EACH, '>>', 26, EACH));
  const priorityUp = choose.arithmetic(7, 'Priority x 2^20\nSo priority always outranks waiting time.', math(EACH, '*', 1 << 20, EACH));
  const score = choose.decider(8, 'Score\nPriority plus waiting time, for the matched items only.', [when('red', EACH, '>'), and(when('green', EACH, '>'))], [copy(EACH, 'green')]);
  const chosen = choose.selector(9, 'CHOSEN ITEM\nThe highest score wins.', { operation: 'select', select_max: true, index_constant: 0 });
  const flag = choose.decider(10, 'The item alone, as 1', [when('red', EACH, '>')], [one(EACH)]);

  // ---- 6 find the stations
  const find = stage('find the stations', 'FIND', 'reads the chosen item on both boards and turns station numbers into letters', V('map-marker'));
  const lookup = (c: number, who: 'provider' | 'requester', numberSignal: SignalID) => {
    const get = find.decider(c, `${who}: entry of the item`, [when('red', EACH, '>'), and(when('green', EACH, '>'))], [copy(EACH, 'red')]);
    const strip = find.arithmetic(c + 1, `${who}: drop the priority`, math(EACH, 'AND', (1 << 26) - 1, EACH));
    const number = find.arithmetic(c + 2, `${who}: station number\nThe lowest 6 bits.`, math(EACH, 'AND', 63, numberSignal));
    const toLetter = find.decider(c + 3, `${who.toUpperCase()} LETTER\nThe table line whose value equals that number.`, [{ first_signal: EACH, first_signal_networks: GREEN, comparator: '=', second_signal: numberSignal, second_signal_networks: RED }], [one(EACH)]);
    return { get, strip, number, letter: toLetter };
  };
  const from = lookup(0, 'provider', S.providerNumber);
  const to = lookup(4, 'requester', S.requesterNumber);
  const requesterTwo = find.arithmetic(8, 'Requester letter = 2\nThe order marks the provider with 1 and the requester with 2.', math(EACH, '*', 2, EACH));

  // ---- 7 amount
  const how = stage('amount', 'AMOUNT', 'the smallest of: what is offered, what is wanted, what a train holds, the load limit', V('output'));
  const fromAmount = how.arithmetic(0, 'Offered amount', math(EACH, '>>', 6, S.stock));
  const toAmount = how.arithmetic(1, 'Wanted amount', math(EACH, '>>', 6, S.need));
  const stack = how.selector(2, 'Stack size of the item', { operation: 'stack-size' });
  const capacity = how.arithmetic(3, `What a train holds\nStack size x ${SETTINGS_V2.trainSlots} slots.`, math(EACH, '*', SETTINGS_V2.trainSlots, S.capacity));
  const loadLimit = how.constant(4, 'Largest load per trip\nEDIT ME.', [[S.limit, SETTINGS_V2.loadLimit]]);
  const least = how.selector(5, 'Smallest of the four', { operation: 'select', select_max: false, index_constant: 0 });
  const amount = how.arithmetic(6, 'AMOUNT of the order', math(EACH, '+', 0, RADIO.amount));

  // ---- 8 depot and order
  const send = stage('order', 'ORDER', 'picks a free depot and sends the order, one tick long. Switch orders on and off here.', V('check'));
  const askDepots = send.decider(0, '"Which depots are free?"\nAsks on the radio from a few ticks after polling until the cycle ends.', [{ first_signal: S.clock, first_signal_networks: GREEN, comparator: '≥', second_signal: S.askAt, second_signal_networks: GREEN }, and(when('green', S.askAt, '>'))], [one(RADIO.ask)]);
  const negated = send.arithmetic(1, 'Depot bits, negated', math(RADIO.depot, '*', -1, S.negated));
  const oneDepot = send.arithmetic(2, 'ONE FREE DEPOT\nbits AND -bits keeps just the lowest bit.', { first_signal: RADIO.depot, first_signal_networks: RED, operation: 'AND', second_signal: S.negated, second_signal_networks: GREEN, output_signal: RADIO.depot });
  const enabled = send.constant(3, 'Orders on\nSWITCH ME off to pause new orders; trains under way finish their job.', [[S.enabled, 1]]);
  const ready = (): DeciderCondition[] => [
    { first_signal: S.clock, first_signal_networks: GREEN, comparator: '=', second_signal: S.orderAt, second_signal_networks: GREEN },
    and(when('green', S.need, '>')),
    and(when('green', S.stock, '>')),
    and(when('green', RADIO.depot, '>')),
    and(when('green', S.enabled, '>'))
  ];
  const order = send.decider(4, 'SEND THE ORDER\nProvider letter = 1, requester letter = 2, amount, depot bit and check.', ready(), [copy(EVERYTHING, 'red'), one(RADIO.check)]);
  const served = send.decider(5, 'Served\nThe item that got an order starts waiting from 0 again.', ready(), [copy(EVERYTHING, 'red')]);

  const lastWrite = send.decider(6, 'last order: take a new one', [when('green', RADIO.check, '>')], [copy(EVERYTHING, 'green')]);
  const lastKeep = send.decider(7, 'VIEW: LAST ORDER\nProvider letter = 1, requester letter = 2, amount and depot bit of the latest order. Nothing depends on it.', [when('green', RADIO.check, '=', 0)], [copy(EVERYTHING, 'red')]);

  // substations in the aisles
  const power: PowerSpot[] = [];
  for (const x of [9, 27, 45].map((dx) => OFFICE_AT.x + dx)) {
    const poles = [7, 25].map((dy) => yard.substation({ x, y: OFFICE_AT.y + dy }).position);
    yard.reserve({ x: x - 1, y: OFFICE_AT.y + 15 }, { x: x + 1, y: OFFICE_AT.y + 17 });
    power.push({ source: { x, y: OFFICE_AT.y + 16 }, poles });
  }

  const IN = input, OUT = output, IO = io;
  // relay poles line up half way between two rows
  yard.lane = (t) => (((t.y - OFFICE_AT.y) % 4) + 4) % 4 === 2;
  // tables
  yard.net('green', IO(tableP), IN(nP), IN(pickP), IN(from.letter));
  yard.net('green', IO(tableR), IN(nR), IN(pickR), IN(to.letter));
  yard.net('green', IO(offer.prio), IN(offer.look));
  yard.net('green', IO(demand.prio), IN(demand.look));
  // times and clock
  yard.net('red', OUT(nP), IN(stations));
  yard.net('green', OUT(nP), IN(rIndex));
  yard.net('green', OUT(nR), IN(stations));
  yard.net('red', OUT(stations), IN(m0));
  yard.net('red', OUT(m0), IN(period), IN(askAt), IN(orderAt));
  yard.net('green', OUT(period), IN(clock));
  yard.net('red', IO(plus1), OUT(clock), IN(clock), IN(clockOut));
  yard.net('red', OUT(clockOut), IN(offer.wipeGate), IN(demand.wipeGate));
  // the timing wire: the clock, the moments derived from the tables and what the order waits for
  const timing: End[] = [
    OUT(clockOut), IN(slot), IN(tick), IO(pollingLamp), IO(matchingLamp), OUT(m0), OUT(askAt), IN(oneMore), IN(askDepots),
    OUT(orderAt), IN(order), IN(served), IO(enabled), OUT(fromAmount), OUT(toAmount), OUT(oneDepot)
  ];
  yard.net('green', ...timing);
  yard.net('red', OUT(slot), IN(rIndex), IN(pickP));
  yard.net('green', OUT(tick), IN(pollP), IN(pollR));
  yard.net('red', OUT(rIndex), IN(pickR));
  yard.net('red', OUT(pickP), IN(pollP), IN(offer.number), IN(offer.look));
  yard.net('red', OUT(pickR), IN(pollR), IN(demand.number), IN(demand.look));
  // boards
  for (const b of [offer, demand]) {
    yard.net('red', OUT(b.look), IN(b.shift));
    yard.net('green', OUT(b.number), OUT(b.shift), IN(b.gate), IN(b.pack));
    yard.net('red', OUT(b.gate), IN(b.times));
    yard.net('red', OUT(b.times), IN(b.pack));
    yard.net('red', OUT(b.pack), IN(b.higher), IN(b.keep));
    yard.net('red', OUT(b.wipeGate), IN(b.wipe));
  }
  // the boards feed back on green and are read on red
  yard.net('green', OUT(offer.higher), OUT(offer.keep), OUT(offer.wipe), IN(offer.higher), IN(offer.keep), IN(offer.wipeGate), IN(match));
  yard.net('green', OUT(demand.higher), OUT(demand.keep), OUT(demand.wipe), IN(demand.higher), IN(demand.keep), IN(demand.wipeGate));
  yard.net('red', OUT(offer.higher), OUT(offer.keep), OUT(offer.wipe), IN(from.get), IN(offerStrip));
  yard.net('red', OUT(demand.higher), OUT(demand.keep), OUT(demand.wipe), IN(match), IN(to.get), IN(demandStrip));
  // choosing the item
  yard.net('red', IO(allow), IN(allowCount));
  yard.net('green', IO(allow), OUT(allowCount), IN(allowed));
  yard.net('red', OUT(match), IN(allowed));
  yard.net('red', OUT(allowed), IN(oneMore), IN(priority), IN(score));
  yard.net('red', OUT(oneMore), OUT(waiting), IN(waiting));
  yard.net('green', OUT(served), IN(waiting));
  yard.net('red', OUT(priority), IN(priorityUp));
  yard.net('green', OUT(waiting), OUT(priorityUp), IN(score));
  yard.net('red', OUT(score), IN(chosen));
  yard.net('red', OUT(chosen), IN(flag));
  yard.net('green', OUT(flag), IN(from.get), IN(to.get));
  yard.net('red', OUT(flag), IN(stack), IN(served));
  // stations and amount
  for (const l of [from, to]) {
    yard.net('red', OUT(l.get), IN(l.strip), IN(l.number));
    yard.net('red', OUT(l.number), IN(l.letter));
  }
  yard.net('red', OUT(from.strip), IN(fromAmount));
  yard.net('red', OUT(to.strip), IN(toAmount));
  yard.net('red', OUT(to.letter), IN(requesterTwo));
  yard.net('red', OUT(stack), IN(capacity));
  yard.net('red', OUT(fromAmount), OUT(toAmount), OUT(capacity), IO(loadLimit), IN(least));
  yard.net('red', OUT(least), IN(amount));
  // the order
  yard.net('red', OUT(from.letter), OUT(requesterTwo), OUT(amount), OUT(oneDepot), IN(order));
  yard.net('green', OUT(negated), IN(oneDepot));
  // views
  yard.net('red', OUT(offerStrip), IN(offerView));
  yard.net('red', OUT(demandStrip), IN(demandView));
  yard.net('red', OUT(lastWrite), OUT(lastKeep), IN(lastKeep));
  // the radio
  yard.net('green', IO(radar), OUT(pollP), OUT(pollR), OUT(askDepots), OUT(order), IN(lastWrite), IN(lastKeep));
  yard.net('red', IO(radar), IN(offer.gate), IN(demand.gate), IN(negated), IN(oneDepot));
  yard.lane = undefined;

  return {
    radar,
    landmark: plus1,
    settings: { providers: tableP, requesters: tableR, providerPriority: offer.prio as ConstantCombinator, requesterPriority: demand.prio as ConstantCombinator, loadLimit, allow, enabled },
    watch: { clock: clockOut, offers: offer.keep, demands: demand.keep, offerView, demandView, waiting, chosen, amount, order, lastOrder: lastKeep },
    power,
    stages
  };
}

// ---------------------------------------------------------------- the whole system

/** A locomotive and four wagons at each depot, all with the shared schedule. */
function addTrains(world: SimulationWorld, stations: Record<string, BuiltStation2>): number[] {
  const locomotives: number[] = [];
  const connections: { stock: number; front?: number; back?: number }[] = [];
  for (const depot of Object.values(stations).filter((s) => s.station.role === 'depot')) {
    const cars = [0, 1, 2, 3, 4].map((i) => {
      const car = new GenericEntity(world.getNextEntityId(), i ? 'cargo-wagon' : 'locomotive', atStation(depot.station, -3 - 7 * i, 0), depot.station.bank.heading as Direction);
      car.raw = { orientation: depot.station.bank.heading / 16 };
      world.addEntity(car);
      return car.id;
    });
    cars.forEach((id, i) => connections.push({ stock: id, ...(i ? { front: cars[i - 1] } : {}), ...(i < 4 ? { back: cars[i + 1] } : {}) }));
    locomotives.push(cars[0]);
  }
  world.trains.data = {
    schedules: [{ locomotives, schedule: { group: TRAIN_GROUP, records: [DEPOT_RECORD], interrupts: INTERRUPTS } }],
    stock_connections: connections
  };
  return locomotives;
}

/** What each provider chest holds at the start. */
export function startStock(stations: Record<string, BuiltStation2>, stock = SETTINGS_V2.providers) {
  return Object.entries(stock).flatMap(([id, { item, stock: count }]) =>
    stations[id].chests.map((chest, i) => ({ chest, item, count: Math.floor(count / 4) + (i < count % 4 ? 1 : 0) }))
  );
}

/**
 * Builds the system into an empty world. With `trains` it is ready to run in the simulator: stocked
 * provider chests and three trains waiting at the depots.
 */
export function buildDispatcher2(world: SimulationWorld, options: { trains?: boolean } = {}): Dispatcher2 {
  const yard = new Yard(world);
  const dispatcher = office(yard);
  let depots = 0;
  const stations: Record<string, BuiltStation2> = {};
  for (const s of STATIONS_V2) {
    stations[s.id] = s.role === 'provider' ? provider(yard, s) : s.role === 'requester' ? requester(yard, s) : s.role === 'depot' ? depot(yard, s, depots++) : dump(yard, s);
  }
  let trains: number[] = [];
  if (options.trains) {
    for (const { chest, item, count } of startStock(stations)) chest.inventory = count ? [{ signal: I(item), count }] : [];
    trains = addTrains(world, stations);
  }
  world.resetSimulation();
  return { office: dispatcher, stations, trains };
}
