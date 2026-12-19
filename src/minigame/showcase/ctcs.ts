/**
 * The Cidorz Train Concurrent System (CTCS) by cid0rz, https://github.com/cid0rz/CTCS-Cidorz-Train-Concurrent-System
 * (MIT): the sequel to the CTS. Nobody is polled one by one: every requester that needs something
 * picks a communication channel at random, collisions are resolved by trying again, all the
 * requests go out at once, every provider filters them down to the ones it can serve and bids for
 * one, and the depot sends a train for each order from the slot that listens to the order's channel.
 *
 * The six programs are the author's, as published: the board is built here in code, with its own
 * wiring. The repository's mock-up is wired and has programs for the stations' second fCPU (the part
 * that loads and unloads); this board does not use them and does that work with combinators.
 * What is the author's and what was added: docs/fcpu-showcases-authorship.md.
 *
 * Reading the wires: red is the common bus; green is private to a station: its data, what a depot
 * slot says to its stop, and the departures it counts. A second red wire, "restart" (green here),
 * carries the white pulse that the depot sends when a whole round has been dispatched.
 */
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { BaseEntity, Direction } from '../../core/entities/base-entity.js';
import { ConstantCombinator } from '../../core/entities/constant-combinator.js';
import { DeciderCombinator } from '../../core/entities/decider-combinator.js';
import { ArithmeticCombinator } from '../../core/entities/arithmetic-combinator.js';
import { createEntity } from '../../core/entities/factory.js';
import { GenericEntity } from '../../core/entities/passive.js';
import type { Interrupt, ScheduleRecord } from '../../core/trains/schedule.js';
import type { FcpuEntity } from '../../plugins/fcpu/entity.js';
import { SignalID } from '../../core/types/signal.js';
import { I, V, ANYTHING } from '../builder.js';
import { StorageChest } from '../../core/entities/storage-chest.js';
import { Yard, input, output, io, when, and, copy, one, math } from './yard.js';
import { Point, Station, atStation } from './rail-layout.js';
import { coverWithPower, demoLayout, inFrame, reserveRails } from './rail-demo.js';
import { DESTINATION, Maker, STATION_NUMBER, vanilla } from './cts.js';
import MAIN from '../../../showcases/ctcs/programs/CCMain-S.asm?raw';
import KEY from '../../../showcases/ctcs/programs/CCKey-S.asm?raw';
import REQUESTER from '../../../showcases/ctcs/programs/CCREQ.asm?raw';
import PROVIDER from '../../../showcases/ctcs/programs/CCPROV.asm?raw';
import DEPOT from '../../../showcases/ctcs/programs/DEPOTMAIN.asm?raw';
import STATION from '../../../showcases/ctcs/programs/D-Station.asm?raw';

/** The programs, as published. */
export const PROGRAMS = { MAIN, KEY, REQUESTER, PROVIDER, DEPOT, STATION };

/**
 * Lines of the programs that are timed one tick or a few ticks short for the mod's version here,
 * and are changed on the board (each says why). The mod's vector instructions take four to six
 * ticks (a move four, arithmetic five, a filter six, measured in the game), and a pulse of one
 * tick is read only by the instruction that runs on that very tick, so a station that waits `slp 8`
 * for a pulse that comes on the ninth tick reads nothing.
 */
export interface Retiming {
  program: 'MAIN' | 'KEY' | 'REQUESTER' | 'PROVIDER';
  from: string;
  to: string;
  why: string;
}
export const RETIMINGS: Retiming[] = [
  { program: 'KEY', from: 'slp 8\nxmov mem2 red', to: 'slp 9\nxmov mem2 red', why: 'the requesters’ first pulse is on the wire on the eleventh tick after yellow, one after the channel server looked' },
  { program: 'PROVIDER', from: 'slp 9\nxmov mem2 red', to: 'slp 10\nxmov mem2 red', why: 'the same pulse, for the providers (they look one tick after the server, which does not matter once both see it)' },
  { program: 'KEY', from: 'slp 58', to: 'slp 80', why: 'a provider needs about 78 ticks to filter the requests with the vector instructions before the second yellow pulse arrives' },
  { program: 'KEY', from: ':confirm\nslp 10', to: ':confirm\nslp 13', why: 'a provider needs a few ticks more than that to work out the number of trains before green arrives' }
];
/**
 * Lines the board adds. Combinators stand here for the second fCPU of a station, the one that
 * would load and unload, so the two main programs are made to say, after a booking, what a few
 * combinators need for that: how many trains are on their way (N), and for a provider also which
 * requester they are for (R) and how much each one is to load (Q). Said once, on the second to fourth
 * outputs, after everybody has finished reading the common wire.
 */
export const ADDITIONS: Retiming[] = [
  {
    program: 'MAIN',
    from: 'clr out\n:send_dict',
    to: 'mov out1 0\n:send_dict',
    why: 'in the game this clr takes two ticks longer from the second round on, and the dictionary then lands on top of the channel list: requesters bid with goods for channels and the rounds jam (measured; a scalar write always takes one tick)'
  },
  {
    program: 'KEY',
    from: 'mov out1 [virtual-signal=signal-white]',
    to: 'mov out1 1[virtual-signal=signal-white]',
    why: 'a round in which nobody asks is meant to end with white, but a signal written without a count is zero, which is nothing on the wire: every station would wait for ever'
  },
  {
    program: 'PROVIDER',
    from: 'mov mem2@7 0',
    to: 'nop ; was: mov mem2@7 0',
    why: 'a memory cell takes a signal, not the bare number 0: the mod stops the fCPU with an error and it never bids again (and r7, just overwritten by the dice, no longer says which cell)'
  },
  {
    program: 'PROVIDER',
    from: 'xmov mem1 red\nidx r3 m1 r8',
    to: 'xmov mem1 red\nfid r9 mem1 r8\nidx r3 m1 r8',
    why: 'the size of a stack of the goods, looked up in the dictionary'
  },
  {
    program: 'PROVIDER',
    from: 'div r1 r3',
    to: 'div r1 r9',
    why: 'the program divides the items by r3, the place of the goods in the list, where its comment says number of stacks: the mod numbers that place 1, which would book 20 trains for 3000 wood'
  },
  {
    program: 'PROVIDER',
    from: ':wait_for_trains',
    to: [
      'mod r2 r7 1000',
      'mul r2 1000',
      'div r2 r1',
      'ceil r2',
      'sst r2 [virtual-signal=signal-Q]',
      'mod r3 r7 1000000',
      'div r3 1000',
      'floor r3',
      'sst r3 [virtual-signal=signal-R]',
      'mov r6 r1',
      'sst r6 [virtual-signal=signal-N]',
      'mov out2 r3',
      'mov out3 r2',
      'mov out4 r6',
      'clr out',
      ':wait_for_trains'
    ].join('\n'),
    why: 'the provider says which requester it serves (R), how much each train takes (Q) and how many trains come (N)'
  },
  {
    program: 'REQUESTER',
    from: ':wait_for_trains',
    to: ['mov r6 r7', 'sst r6 [virtual-signal=signal-N]', 'mov out2 r6', 'clr out', ':wait_for_trains'].join('\n'),
    why: 'the requester says how many trains are coming (N), so that it asks for nothing more while they are on the way'
  }
];
const retimed = (name: Retiming['program'], text: string): string =>
  [...RETIMINGS, ...ADDITIONS].filter((r) => r.program === name).reduce((t, r) => {
    if (!t.includes(r.from)) throw new Error(`${name} has no ${JSON.stringify(r.from)}`);
    return t.replace(r.from, r.to);
  }, text);
/** The programs as they run on the board. */
export const PROGRAMS_RUN = {
  MAIN: vanilla(retimed('MAIN', MAIN)),
  KEY: vanilla(retimed('KEY', KEY)),
  REQUESTER: vanilla(retimed('REQUESTER', REQUESTER)),
  PROVIDER: vanilla(retimed('PROVIDER', PROVIDER)),
  DEPOT: vanilla(DEPOT),
  STATION: vanilla(STATION)
};

// ---------------------------------------------------------------- settings

export const SETTINGS_CTCS = {
  /** Locomotives and wagons of a train: the same everywhere, as the author asks. */
  locomotives: 1,
  wagons: 4,
  /** The channels the requesters may talk on, as signals. */
  channels: ['signal-1', 'signal-2', 'signal-3', 'signal-4'],
  /** What each requester lacks (the programs ask in thousands, and only for wood). */
  requesters: { 1: 1000, 2: 2000 } as Record<number, number>,
  /** What each provider has in stock. */
  providers: { 7: 6000, 8: 4000 } as Record<number, number>,
  /** Changes every random draw of the run (which channel a requester tries, which order a provider bids for). */
  seed: 15,
  /** Stack sizes the depot tells everybody; the position of the goods in this list is how the stations name them. */
  dictionary: { 'wooden-chest': 50, 'stone-brick': 100, concrete: 100, landfill: 100, wood: 10, coal: 50, stone: 50, 'iron-ore': 50, 'copper-ore': 50 } as Record<string, number>
};

export const TRAIN_GROUP = 'CTCS';

/** What a station's builder hands to a design that adds to it, in the coordinates of its track. */
export interface StationParts {
  yard: Yard;
  n: number;
  id: string;
  item: string;
  chests: StorageChest[];
  inserters: GenericEntity[];
}

/** What can differ between two boards of the same system: the stations, their goods and what is built around them. */
export interface CtcsDesign {
  providers: Record<number, { item: string; stock: number }>;
  requesters: Record<number, { item: string; want: number }>;
  dictionary: Record<string, number>;
  seed: number;
  /** Where the servers' cells start on the map; beside the last requester's track when unset. */
  servers?: Point;
  /**
   * The number each good goes by, when the stations carry different ones: the mod's `idx` numbers the
   * goods in the order a station first looks them up, not by their place in the dictionary, so each
   * station's program is given its number instead of looking it up.
   */
  numbers?: Record<string, number>;
  /** Long wires go over big electric poles. */
  longRange?: boolean;
  provider?: (p: StationParts) => void;
  /** `ask` says what the requester lacks; the ends returned join the private net its condition reads in red. */
  requester?: (p: StationParts & { ask: DeciderCombinator }) => ReturnType<typeof io>[];
  /** Whatever stands apart from the stations; the returned ends give white pulses that start the rounds. Replaces the start switch. */
  finish?: (yard: Yard) => ReturnType<typeof io>[];
}

export const DESIGN_CTCS: CtcsDesign = {
  providers: Object.fromEntries(Object.entries(SETTINGS_CTCS.providers).map(([n, stock]) => [n, { item: 'wood', stock }])),
  requesters: Object.fromEntries(Object.entries(SETTINGS_CTCS.requesters).map(([n, want]) => [n, { item: 'wood', want }])),
  dictionary: SETTINGS_CTCS.dictionary,
  seed: SETTINGS_CTCS.seed
};

// ---------------------------------------------------------------- trains

const anything = () => ({ type: 'circuit', condition: { first_signal: ANYTHING, comparator: '>', constant: 0 } });
const PARAMETER = V('signal-parameter');
const picked = () => ({ type: 'circuit', compare_type: 'and' as const, condition: { first_signal: PARAMETER, comparator: '>', constant: 0 } });
const WILDCARD = '[virtual-signal=signal-signal-parameter]';

export const DEPOT_RECORD: ScheduleRecord = { station: 'Depot', wait_conditions: [anything()] };
/**
 * A train at its depot slot is told a provider: it goes there and waits until it is told a requester,
 * which happens when it is loaded; there it waits until it is empty, and then goes home.
 */
export const INTERRUPTS: Interrupt[] = [
  {
    name: 'CTCS: fetch',
    inside_interrupt: false,
    conditions: [{ type: 'at_station', station: 'Depot', compare_type: 'and' }, picked()],
    targets: [{ station: `${WILDCARD} Provider`, wait_conditions: [anything()] }]
  },
  {
    name: 'CTCS: deliver',
    inside_interrupt: false,
    conditions: [{ type: 'item_count', compare_type: 'and', condition: { first_signal: V('item-parameter'), comparator: '>', constant: 0 } }, picked()],
    targets: [{ station: `${WILDCARD} Requester`, wait_conditions: [{ type: 'empty' }] }]
  }
];

// ---------------------------------------------------------------- the board

const GREEN_ONLY = { red: false, green: true };
const RED_ONLY = { red: true, green: false };

/**
 * Cells of a station's circuit, in the coordinates of its track: columns three tiles apart, rows
 * two (the neighbouring track is fourteen tiles away).
 */
const cells = {
  big: (col: number, row = 0): Point => ({ x: -38 + 3 * col, y: -6 - 2 * row }),
  small: (col: number, row = 0): Point => ({ x: -38.5 + 3 * col, y: -6 - 2 * row }),
  one: (col: number, row = 0): Point => ({ x: -38.5 + 3 * col, y: -6.5 - 2 * row })
};

export interface Ctcs {
  main: FcpuEntity;
  key: FcpuEntity;
  depot: FcpuEntity;
  requesters: Record<number, FcpuEntity>;
  providers: Record<number, FcpuEntity>;
  /** One fCPU, one stop and one counter for each channel. */
  slots: { channel: string; fcpu: FcpuEntity; stop: GenericEntity; counter: DeciderCombinator }[];
  providerStops: Record<number, GenericEntity>;
  requesterStops: Record<number, GenericEntity>;
  /** The goods: what each provider and each requester has in its chests. */
  chests: Record<number, StorageChest[]>;
  trains: number[];
  /** The layout, for the tool that lays the railway in the game. */
  layout: ReturnType<typeof demoLayout>['layout'];
  /** Where each station stands on the railway. */
  tracks: Station[];
}

function fcpu(yard: Yard, p: Point, label: string, program: string, seed: number, running = true): FcpuEntity {
  const cpu = createEntity('fcpu', yard.nextId(), p, 0) as FcpuEntity;
  // the processors draw random numbers (channels, bids): each from its own sequence, the same on every run
  cpu.raw = { ...cpu.raw, tags: { fcpu: { s: seed * 1000 + cpu.id, r: running } } };
  cpu.setProgram(program);
  return yard.place(cpu, label);
}

/** The column of a track's cells where the servers start: past the stop, clear of the stations'. */
const SERVERS = 14;

/** A stop beside its track (the frame's y is 2), facing along it. */
function stop(yard: Yard, name: string, label: string, cargo = false): GenericEntity {
  return yard.generic('train-stop', { x: 0, y: 2 }, 4, label, (g) => {
    g.useCondition = false;
    g.raw = {
      station: name,
      manual_trains_limit: 1,
      control_behavior: { send_to_train: true, read_from_train: cargo, read_stopped_train: true, train_stopped_signal: V('T') }
    };
    // what the stop is sent comes in on green; what it reads from its train goes out on red
    g.inputNetworks = GREEN_ONLY;
    g.outputNetworks = RED_ONLY;
  });
}

export function buildCtcs(world: SimulationWorld, seed?: number, programs: Partial<typeof PROGRAMS_RUN> = {}, design: CtcsDesign = DESIGN_CTCS): Ctcs {
  seed ??= design.seed;
  const RUN = { ...PROGRAMS_RUN, ...programs };
  const numbered = (program: string, line: string, item: string) => {
    const text = program.replace('[item=wood]', `[item=${item}]`);
    if (!design.numbers) return text;
    if (!text.includes(line)) throw new Error(`no ${line} in the program`);
    return text.replace(line, `mov r3 ${design.numbers[item]} ; was: ${line} (the number of ${item})`);
  };
  const yard = new Yard(world);
  yard.longRange = !!design.longRange;
  const channels = SETTINGS_CTCS.channels;
  const requesterNumbers = Object.keys(design.requesters).map(Number);
  const providerNumbers = Object.keys(design.providers).map(Number);
  const { layout, stations: tracks } = demoLayout(
    { providers: providerNumbers.length, requesters: requesterNumbers.length, depots: channels.length },
    { provider: (i) => `[virtual-signal=signal-${providerNumbers[i]}] Provider`, requester: (i) => `[virtual-signal=signal-${requesterNumbers[i]}] Requester`, depot: 'Depot' }
  );
  reserveRails(yard, layout);
  const trackOf = (role: Station['role'], i: number) => tracks.filter((t) => t.role === role)[i];
  const maker = new Maker(yard);
  const chests: Record<number, StorageChest[]> = {};

  /** The wire everybody talks on, the restart wire (and the departures' sum), as lists of ends to join at the end. */
  const bus: ReturnType<typeof io>[] = [];
  const restart: ReturnType<typeof io>[] = [];
  const sum: ReturnType<typeof io>[] = [];
  const talk = (cpu: FcpuEntity) => bus.push(input(cpu), output(cpu));
  /**
   * The run signal for a halted fCPU, from the restart wire. `late` ticks of delay hold it back:
   * the server's main fCPU must not start before the others have reached their wait for grey.
   */
  const restarter = (cpu: FcpuEntity, at: Point, id: string, data: BaseEntity[], late: { at: Point; step: number }[] = [], fed: ReturnType<typeof output>[] = []) => {
    const toRun = yard.arithmetic(at, 0, `${id}: start\nWhite on the restart wire becomes the run signal that wakes this halted fCPU.`, math(V('white'), '*', 1, V('fcpu-run'), 'green'));
    let from: ReturnType<typeof output> | undefined;
    late.forEach((d, i) => {
      const hold = yard.arithmetic(d.at, 0, `${id}: start, held back ${i + 1}\nOne tick of delay on the white pulse: the server's main fCPU starts a few ticks after the stations, which need that long to reach their wait for grey.`, math(V('white'), '*', 1, V('white'), 'green'));
      if (from) yard.net('green', from, input(hold));
      else restart.push(input(hold));
      from = output(hold);
    });
    if (from) yard.net('green', from, input(toRun));
    else restart.push(input(toRun));
    yard.net('green', input(cpu), output(toRun), ...data.map((e) => io(e)), ...fed);
  };

  // ---- the servers, beside the outer track of the requesters, beyond its stop
  const requesters: Record<number, FcpuEntity> = {};
  const requesterStops: Record<number, GenericEntity> = {};
  const inServers = <T,>(build: () => T): T => {
    const map = design.servers;
    if (!map) return inFrame(yard, trackOf('requester', requesterNumbers.length - 1), build);
    const before = yard.frame;
    // the same cells as beside a track, moved to the control room
    yard.frame = { at: (p) => ({ x: p.x - cells.big(SERVERS).x + map.x, y: p.y - cells.big(SERVERS).y + map.y }), dir: (d) => d };
    try {
      return build();
    } finally {
      yard.frame = before;
    }
  };
  const servers = inServers(() => {
    const at = { big: (col: number, row = 0) => cells.big(col + SERVERS, row), small: (col: number, row = 0) => cells.small(col + SERVERS, row), one: (col: number, row = 0) => cells.one(col + SERVERS, row) };
    const main = fcpu(yard, at.big(0, 1), 'Server: main\nStarts every round: one tick of grey, then the dictionary of stack sizes.', RUN.MAIN, seed, false);
    const dictionary = yard.constant(at.one(2, 1), 'Server: stack sizes\nThe dictionary: how many of an item fit in a stack. The stations name goods by their position in this list.', Object.entries(design.dictionary).map(([n, v]) => [I(n), v] as [SignalID, number]));
    talk(main);
    restarter(main, at.small(1, 1), 'Server: main', [dictionary], [0, 1, 2, 3].map((k) => ({ at: at.small(k, 3), step: k })));

    const key = fcpu(yard, at.big(3, 1), 'Server: channels\nSends the list of channels, lets the requesters bid for them (pink), and when nobody collides lets them speak (yellow).', RUN.KEY, seed);
    const channelList = yard.constant(at.one(4, 1), 'Server: the channels\nThe channels the requesters may use, one signal each.', channels.map((n) => [V(n.replace('signal-', '')), 1] as [SignalID, number]));
    talk(key);
    yard.net('green', input(key), io(channelList));

    const depot = fcpu(yard, at.big(6, 1), 'Depot: main\nCounts the trains the providers have booked and, when every one has left, sends white: the next round.', RUN.DEPOT, seed);
    bus.push(input(depot));
    sum.push(input(depot));
    restart.push(output(depot));

    // the power-on pulse: the stations that begin halted start when it comes (a start switch does the same by hand)
    const clock = yard.constant(at.one(0, 2), 'Power-on\nAlways one: the start pulse is made from it.', [[V('A'), 1]]);
    const s1 = yard.arithmetic(at.small(1, 2), 0, 'Power-on: delay', math(V('A'), '*', 1, V('A'), 'red'));
    const start = yard.decider(
      at.small(2, 2),
      0,
      'Power-on: start pulse\nOne tick of white on the restart wire right after the board starts: the requesters and providers begin halted (line 2) and wait for it.',
      [when('red', V('A'), '>', 0), and(when('green', V('A'), '=', 0))],
      [one(V('white'))]
    );
    yard.net('red', io(clock), input(s1), input(start));
    yard.net('green', output(s1), input(start));
    restart.push(output(start));
    if (!design.finish) {
      // in the game there is no power-on pulse to count on: this switch, turned on for a moment, starts the round
      // (however long it stays on, the pulse is one tick: a longer one would be copied to the common wire with the dictionary)
      const button = yard.constant(at.one(3, 2), 'Start switch\nOff. Turn it on for a moment to start every station (the simulator starts them itself).', [[V('B'), 1]]);
      button.enabled = false;
      const b1 = yard.arithmetic(at.small(4, 2), 0, 'Start switch: delay', math(V('B'), '*', 1, V('B'), 'red'));
      const edge = yard.decider(at.small(5, 2), 0, 'Start switch: pulse\nOne tick of white when the switch goes on.', [when('red', V('B'), '>', 0), and(when('green', V('B'), '=', 0))], [one(V('white'))]);
      yard.net('red', io(button), input(b1), input(edge));
      yard.net('green', output(b1), input(edge));
      restart.push(output(edge));
    }

    return { main, key, depot };
  });

  // ---- a train's departures, taken off what a station still expects, and the count of those on the way
  const expected = (frame: (col: number) => Point, id: string, train: ReturnType<typeof io>[]) => {
    const gone = maker.departure((k) => frame(k), id);
    const less = yard.arithmetic(frame(2), 0, `${id}: one less\nA train has left: one fewer on the way.`, math(DESTINATION, '*', -1, V('N'), 'red'));
    const pending = yard.arithmetic(frame(3), 0, `${id}: trains on the way\nFeeds itself: the booking adds its trains (N), each departure takes one away.`, { ...math(V('N'), '+', 0, V('N')), first_signal_networks: { red: true, green: true } });
    yard.net('red', ...train, input(gone.delay), input(gone.pulse));
    yard.net('green', output(gone.delay), input(gone.pulse));
    yard.net('red', output(gone.pulse), input(less));
    return { less, pending };
  };
  /** Keeps a number the fCPU says once until it says another. */
  const memory = (holdAt: Point, loadAt: Point, id: string, signal: SignalID, what: string) => {
    const hold = yard.decider(holdAt, 0, `${id}: ${what}\nKept in a loop until the fCPU says a new one.`, [when('green', signal, '=', 0)], [copy(signal, 'red')]);
    const load = yard.arithmetic(loadAt, 0, `${id}: ${what}, new\nPuts what the fCPU says into the loop.`, math(signal, '+', 0, signal, 'green'));
    yard.net('red', output(hold), output(load), input(hold));
    return { hold, load };
  };

  // ---- requesters, each on its own track
  requesterNumbers.forEach((n, i) => {
    const track = trackOf('requester', i);
    inFrame(yard, track, () => {
      const id = `Requester ${n}`;
      const { item, want: wanted } = design.requesters[n];
      const cpu = fcpu(yard, cells.big(0), `${id}: fCPU\nWhen it lacks 1000 or more of ${item} it asks for a channel, then for the goods, and waits for a provider to answer.`, numbered(RUN.REQUESTER, 'idx r3 mem1 r6', item), seed);
      const settings = yard.constant(cells.one(2), `${id}: its data\nStation number ${n}, and the locomotives and wagons its trains need. Edit me.`, [
        [STATION_NUMBER, n],
        [V('L'), SETTINGS_CTCS.locomotives],
        [V('W'), SETTINGS_CTCS.wagons]
      ]);
      talk(cpu);
      requesters[n] = cpu;
      const stopHere = stop(yard, track.stopName, `${id}: train stop\nNamed after its number: [${n}] Requester. The trains unload here and leave when empty.`);
      requesterStops[n] = stopHere;
      const post = yard.pole({ x: -1.5, y: -2.5 });
      const row = maker.chestRow(id, false);
      chests[n] = row.chests;
      const want = yard.constant(cells.one(3), `${id}: what it wants\nHow much ${item} it wants to keep in its chests. Edit me.`, [[I(item), wanted]]);
      const missing = yard.arithmetic(cells.small(4), 0, `${id}: what is in the chests\nThe contents, negated: added to what it wants, it leaves what it lacks.`, math(I(item), '*', -1, I(item), 'red'));
      const ask = yard.decider(cells.small(5), 0, `${id}: what it asks for\nWhat it lacks, said only while no train is on the way: the goods are not asked for twice.`, [when('red', V('N'), '=', 0)], [copy(I(item), 'green')]);
      const { less, pending } = expected((k) => cells.small(6 + k), id, [io(stopHere), io(post)]);
      yard.net('red', ...row.chests.map(io), input(missing));
      yard.net('green', io(want), output(missing), input(ask));
      restarter(cpu, cells.small(1), id, [settings], [], [output(ask)]);
      yard.net('green', output(cpu), input(pending));
      const added = design.requester?.({ yard, n, id, item, chests: row.chests, inserters: row.inserters, ask }) ?? [];
      yard.net('red', output(pending), input(pending), output(less), input(ask), ...added);
    });
  });

  // ---- providers, each on its own track
  const providers: Record<number, FcpuEntity> = {};
  const providerStops: Record<number, GenericEntity> = {};
  providerNumbers.forEach((n, i) => {
    const track = trackOf('provider', i);
    inFrame(yard, track, () => {
      const id = `Provider ${n}`;
      const { item, stock: total } = design.providers[n];
      const cpu = fcpu(yard, cells.big(0), `${id}: fCPU\nListens to all the requests at once, keeps those it can fill with its trains, bids for one at random and answers it.`, numbered(RUN.PROVIDER, 'idx r3 m1 r8', item), seed);
      const settings = yard.constant(cells.one(2), `${id}: its data\nStation number ${n}, and the locomotives and wagons its trains have. Edit me.\nThe 1 ${item} keeps that signal there while nothing is offered: the program looks ${item} up by the type of what it read, and the mod stops the fCPU on a reading that is not there.`, [
        [STATION_NUMBER, n],
        [V('L'), SETTINGS_CTCS.locomotives],
        [V('W'), SETTINGS_CTCS.wagons],
        [I(item), 1]
      ]);
      talk(cpu);
      providers[n] = cpu;
      const stopHere = stop(yard, track.stopName, `${id}: train stop\nNamed after its number: [${n}] Provider. It reads the cargo of the train, and is told the requester when the load is complete.`, true);
      providerStops[n] = stopHere;
      const post = yard.pole({ x: -1.5, y: -2.5 });
      const row = maker.chestRow(id, true, (g) => {
        g.useCondition = true;
        g.condition = { first_signal: V('H'), comparator: '>', constant: 0 };
      });
      chests[n] = row.chests;
      row.chests.forEach((chest, k) => (chest.inventory = [{ signal: I(item), count: Math.floor(total / row.chests.length) + (k < total % row.chests.length ? 1 : 0) }]));
      const stock = yard.decider(cells.small(12 + Math.max(2, requesterNumbers.length)), 0, `${id}: what it offers\nWhat is in the chests, said only while no booked train is still to leave: it is not offered twice.`, [when('green', V('N'), '=', 0)], [copy(I(item), 'red')]);
      const to = memory(cells.small(7), cells.small(8), id, V('R'), 'requester (R)');
      const quota = memory(cells.small(9), cells.small(10), id, V('Q'), 'load of a train (Q)');
      const below = { first_signal: I(item), first_signal_networks: { red: true, green: false }, comparator: '<' as const, second_signal: V('Q'), second_signal_networks: { red: false, green: true } };
      const load = yard.decider(cells.small(11), 0, `${id}: load\nThe inserters work (H) while a booked train stands here with less than its load.`, [when('green', V('N'), '>', 0), and(when('red', V('T'), '>', 0)), and(below)], [one(V('H'))]);
      const release = requesterNumbers.map((r, k) =>
        yard.decider(
          cells.small(12 + k),
          0,
          `${id}: go to requester ${r}\nThe load is complete and R = ${r}: the stop is told [${r}], the icon in the name of [${r}] Requester, and the train leaves.`,
          [when('green', V('R'), '=', r), and(when('green', V('N'), '>', 0)), and(when('red', V('T'), '>', 0)), and({ ...below, comparator: '≥' as const })],
          [one(V(String(r)))]
        )
      );
      const { less, pending } = expected((k) => cells.small(3 + k), id, [io(stopHere), io(post), input(load), ...release.map(input)]);
      yard.net('red', ...row.chests.map(io), input(stock));
      restarter(cpu, cells.small(1), id, [settings], [], [output(stock)]);
      yard.net('green', output(cpu), input(pending), input(to.hold), input(to.load), input(quota.hold), input(quota.load));
      yard.net('red', output(pending), input(pending), output(less));
      yard.net('green', output(pending), output(to.hold), output(to.load), output(quota.hold), output(quota.load), input(stock), input(load), ...release.map(input));
      yard.net('green', output(load), ...row.inserters.map(io));
      yard.net('green', io(stopHere), io(post), ...release.map(output));
      design.provider?.({ yard, n, id, item, chests: row.chests, inserters: row.inserters });
    });
  });

  // ---- the depot's stations, one for each channel, each on a track of its own
  const slots: Ctcs['slots'] = [];
  channels.forEach((channel, k) => {
    inFrame(yard, trackOf('depot', k), () => {
      const id = `Depot station ${k + 1}`;
      const cpu = fcpu(yard, cells.big(0), `${id}: fCPU\nListens to channel ${k + 1}; when a provider books an order there it asks for one train at a time, naming the provider (P).`, RUN.STATION.replace('mov r1 mem1[1]', `mov r1 mem1[${k + 1}]`), seed);
      bus.push(input(cpu));
      const slotStop = stop(yard, 'Depot', `${id}: train stop\nA slot of the depot: its trains wait here. It is told where to send a train only while this station asks (P).`);
      const post = yard.pole({ x: -1.5, y: -2.5 });
      const decoders = providerNumbers.map((p, j) =>
        yard.decider(
          cells.small(1 + j),
          0,
          `${id}: provider ${p} is the destination?\nThe station says P = a number; the interrupt needs an icon: this turns P = ${p} into [${p}], the icon in the name of the stop [${p}] Provider.`,
          [when('green', V('P'), '=', p)],
          [one(V(String(p)))]
        )
      );
      const delay = yard.arithmetic(cells.small(4), 0, `${id}: delay\nThe train's number, one tick later, on green.`, math(V('T'), '*', 1, V('T'), 'red'));
      const pulse = yard.decider(
        cells.small(5),
        0,
        `${id}: departure pulse\nThe train was there a tick ago (green) and is not there now (red): one tick of destination = 1, as Smarter Trains' stops give when a train leaves.`,
        [when('green', V('T'), '>', 0), and(when('red', V('T'), '=', 0))],
        [one(DESTINATION)]
      );
      const counter = yard.decider(
        cells.small(6),
        0,
        `${id}: departures\nCounts the trains that have left this slot in the round; the white pulse (a new round) clears it.`,
        [when('green', V('white'), '=', 0)],
        [{ signal: DESTINATION, copy_count_from_input: true, networks: { red: true, green: false } }]
      );
      // what the station says (P) goes to the decoders only; the stop is told the icon alone, as the interrupt's wildcard takes the first signal it sees
      yard.net('green', output(cpu), ...decoders.map((d) => input(d)));
      yard.net('green', io(slotStop), io(post), ...decoders.map((d) => output(d)));
      yard.net('red', io(slotStop), io(post), input(delay), input(pulse));
      yard.net('green', output(delay), input(pulse));
      // a departure: the station sees it (green), the counter keeps it (red feedback), the depot adds the counters up (green)
      yard.net('green', output(pulse), input(cpu));
      yard.net('red', output(pulse), output(counter), input(counter));
      restart.push(input(counter));
      sum.push(output(counter));
      slots.push({ channel, fcpu: cpu, stop: slotStop, counter });
    });
  });

  // (built after every fCPU, so that their numbers, and with them their dice, do not depend on it)
  inServers(() => {
    const idle = yard.arithmetic(cells.small(SERVERS + 5, 1), 0, 'Server: a round with no requests\nThe channel server says white when nobody asks: this puts it on the restart wire, so that the next round begins.', math(V('white'), '*', 1, V('white'), 'green'));
    yard.net('green', output(servers.key), input(idle));
    restart.push(output(idle));
  });

  restart.push(...(design.finish?.(yard) ?? []));

  yard.net('red', ...bus);
  yard.net('green', ...restart);
  yard.net('green', ...sum);

  // trains: one in every depot slot, a locomotive and its wagons behind the stop
  const locomotives: number[] = [];
  const connections: { stock: number; front?: number; back?: number }[] = [];
  tracks
    .filter((t) => t.role === 'depot')
    .forEach((t) => {
      const heading = t.bank.heading as Direction;
      const cars: BaseEntity[] = [];
      for (let i = 0; i < SETTINGS_CTCS.locomotives + SETTINGS_CTCS.wagons; i++) {
        const car = new GenericEntity(world.getNextEntityId(), i < SETTINGS_CTCS.locomotives ? 'locomotive' : 'cargo-wagon', atStation(t, -3 - 7 * i, 0), heading);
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
  return { ...servers, requesters, providers, slots, providerStops, requesterStops, chests, trains: locomotives, layout, tracks };
}
