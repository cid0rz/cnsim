/**
 * The Cidorz Train Concurrent System (CTCS) by cid0rz, https://github.com/cid0rz/CTCS-Cidorz-Train-Concurrent-System
 * (MIT): the sequel to the CTS. Nobody is polled one by one: every requester that needs something
 * picks a communication channel at random, collisions are resolved by trying again, all the
 * requests go out at once, every provider filters them down to the ones it can serve and bids for
 * one, and the depot sends a train for each order from the slot that listens to the order's channel.
 *
 * The six programs are the author's, as published: the board is built here in code. The repository
 * ships a mock-up without wires and no programs for the stations' second fCPU (the part that loads
 * and unloads), so the board wires what the programs say: one red bus that every main fCPU
 * listens and speaks on, a private green wire for each station's data, and one fCPU for each
 * channel at the depot, with the trains of the CTS showcase's kind (vanilla stops and interrupts
 * in place of Smarter Trains).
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
import { Yard, input, output, io, when, and, one, math } from './yard.js';
import { Point, Station, atStation } from './rail-layout.js';
import { coverWithPower, demoLayout, inFrame, reserveRails } from './rail-demo.js';
import { DESTINATION, STATION_NUMBER, vanilla } from './cts.js';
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
  program: 'KEY' | 'REQUESTER' | 'PROVIDER';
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
const retimed = (name: Retiming['program'], text: string): string =>
  RETIMINGS.filter((r) => r.program === name).reduce((t, r) => {
    if (!t.includes(r.from)) throw new Error(`${name} has no ${JSON.stringify(r.from)}`);
    return t.replace(r.from, r.to);
  }, text);
/** The programs as they run on the board. */
export const PROGRAMS_RUN = {
  MAIN: vanilla(MAIN),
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
  seed: 7,
  /** Stack sizes the depot tells everybody; the position of the goods in this list is how the stations name them. */
  dictionary: { 'wooden-chest': 50, 'stone-brick': 100, concrete: 100, landfill: 100, wood: 10, coal: 50, stone: 50, 'iron-ore': 50, 'copper-ore': 50 } as Record<string, number>
};

export const TRAIN_GROUP = 'CTCS';

// ---------------------------------------------------------------- trains

const anything = () => ({ type: 'circuit', condition: { first_signal: ANYTHING, comparator: '>', constant: 0 } });
const PARAMETER = V('signal-parameter');
const picked = () => ({ type: 'circuit', compare_type: 'and' as const, condition: { first_signal: PARAMETER, comparator: '>', constant: 0 } });
const WILDCARD = '[virtual-signal=signal-signal-parameter]';

export const DEPOT_RECORD: ScheduleRecord = { station: 'Depot', wait_conditions: [anything()] };
/** What a train does when its depot slot has been told a provider: go there, stand a while (the loading the author has not written yet), come back. */
export const LOADING_TICKS = 180;
export const INTERRUPTS: Interrupt[] = [
  {
    name: 'CTCS: fetch',
    inside_interrupt: false,
    conditions: [{ type: 'at_station', station: 'Depot', compare_type: 'and' }, picked()],
    targets: [{ station: `${WILDCARD} Provider`, wait_conditions: [{ type: 'time', ticks: LOADING_TICKS }] }]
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

/** A stop beside its track (the frame's y is 2), facing along it. */
function stop(yard: Yard, name: string, label: string): GenericEntity {
  return yard.generic('train-stop', { x: 0, y: 2 }, 4, label, (g) => {
    g.useCondition = false;
    g.raw = {
      station: name,
      manual_trains_limit: 1,
      control_behavior: { send_to_train: true, read_from_train: false, read_stopped_train: true, train_stopped_signal: V('T') }
    };
    // what the stop is sent comes in on green; what it reads from its train goes out on red
    g.inputNetworks = GREEN_ONLY;
    g.outputNetworks = RED_ONLY;
  });
}

export function buildCtcs(world: SimulationWorld, seed = SETTINGS_CTCS.seed, programs: Partial<typeof PROGRAMS_RUN> = {}): Ctcs {
  const RUN = { ...PROGRAMS_RUN, ...programs };
  const yard = new Yard(world);
  const channels = SETTINGS_CTCS.channels;
  const requesterNumbers = Object.keys(SETTINGS_CTCS.requesters).map(Number);
  const providerNumbers = Object.keys(SETTINGS_CTCS.providers).map(Number);
  const { layout, stations: tracks } = demoLayout(
    { providers: providerNumbers.length, requesters: 0, depots: channels.length },
    { provider: (i) => `[virtual-signal=signal-${providerNumbers[i]}] Provider`, requester: () => 'Requester', depot: 'Depot' }
  );
  reserveRails(yard, layout);
  const trackOf = (role: Station['role'], i: number) => tracks.filter((t) => t.role === role)[i];
  // the requesters and the servers have no station of their own: they stand beside the requesters' track, which no train stops at
  const homeTrack: Station = { id: 'servers', role: 'requester', stopName: '', bank: layout.banks[1], track: 0 };

  /** The wire everybody talks on, the restart wire (and the departures' sum), as lists of ends to join at the end. */
  const bus: ReturnType<typeof io>[] = [];
  const restart: ReturnType<typeof io>[] = [];
  const sum: ReturnType<typeof io>[] = [];
  const talk = (cpu: FcpuEntity) => bus.push(input(cpu), output(cpu));
  /**
   * The run signal for a halted fCPU, from the restart wire. `late` ticks of delay hold it back:
   * the server's main fCPU must not start before the others have reached their wait for grey.
   */
  const restarter = (cpu: FcpuEntity, at: Point, id: string, data: BaseEntity[], late: { at: Point; step: number }[] = []) => {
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
    yard.net('green', input(cpu), output(toRun), ...data.map((e) => io(e)));
  };

  // ---- the servers and the requesters, on the requesters' track
  const req = (k: number) => (col: number) => 3 * k + col; // the columns of requester k, on the first row
  const requesters: Record<number, FcpuEntity> = {};
  const servers = inFrame(yard, homeTrack, () => {
    const main = fcpu(yard, cells.big(0, 1), 'Server: main\nStarts every round: one tick of grey, then the dictionary of stack sizes.', RUN.MAIN, seed, false);
    const dictionary = yard.constant(cells.one(2, 1), 'Server: stack sizes\nThe dictionary: how many of an item fit in a stack. The stations name goods by their position in this list.', Object.entries(SETTINGS_CTCS.dictionary).map(([n, v]) => [I(n), v] as [SignalID, number]));
    talk(main);
    restarter(main, cells.small(1, 1), 'Server: main', [dictionary], [0, 1, 2, 3].map((k) => ({ at: cells.small(k, 3), step: k })));

    const key = fcpu(yard, cells.big(3, 1), 'Server: channels\nSends the list of channels, lets the requesters bid for them (pink), and when nobody collides lets them speak (yellow).', RUN.KEY, seed);
    const channelList = yard.constant(cells.one(4, 1), 'Server: the channels\nThe channels the requesters may use, one signal each.', channels.map((n) => [V(n.replace('signal-', '')), 1] as [SignalID, number]));
    talk(key);
    yard.net('green', input(key), io(channelList));

    const depot = fcpu(yard, cells.big(6, 1), 'Depot: main\nCounts the trains the providers have booked and, when every one has left, sends white: the next round.', RUN.DEPOT, seed);
    bus.push(input(depot));
    sum.push(input(depot));
    restart.push(output(depot));

    // the power-on pulse: the stations that begin halted start when it comes (a start switch does the same by hand)
    const clock = yard.constant(cells.one(0, 2), 'Power-on\nAlways one: the start pulse is made from it.', [[V('A'), 1]]);
    const s1 = yard.arithmetic(cells.small(1, 2), 0, 'Power-on: delay', math(V('A'), '*', 1, V('A'), 'red'));
    const start = yard.decider(
      cells.small(2, 2),
      0,
      'Power-on: start pulse\nOne tick of white on the restart wire right after the board starts: the requesters and providers begin halted (line 2) and wait for it.',
      [when('red', V('A'), '>', 0), and(when('green', V('A'), '=', 0))],
      [one(V('white'))]
    );
    yard.net('red', io(clock), input(s1), input(start));
    yard.net('green', output(s1), input(start));
    restart.push(output(start));
    // in the game there is no power-on pulse to count on: this switch, turned on for a moment, starts the round
    // (however long it stays on, the pulse is one tick: a longer one would be copied to the common wire with the dictionary)
    const button = yard.constant(cells.one(3, 2), 'Start switch\nOff. Turn it on for a moment to start every station (the simulator starts them itself).', [[V('B'), 1]]);
    button.enabled = false;
    const b1 = yard.arithmetic(cells.small(4, 2), 0, 'Start switch: delay', math(V('B'), '*', 1, V('B'), 'red'));
    const edge = yard.decider(cells.small(5, 2), 0, 'Start switch: pulse\nOne tick of white when the switch goes on.', [when('red', V('B'), '>', 0), and(when('green', V('B'), '=', 0))], [one(V('white'))]);
    yard.net('red', io(button), input(b1), input(edge));
    yard.net('green', output(b1), input(edge));
    restart.push(output(edge));

    // requesters
    requesterNumbers.forEach((n, k) => {
      const col = req(k);
      const id = `Requester ${n}`;
      const cpu = fcpu(yard, cells.big(col(0), 0), `${id}: fCPU\nWhen it lacks 1000 or more of wood it asks for a channel, then for the goods, and waits for a provider to answer.`, RUN.REQUESTER, seed);
      const settings = yard.constant(cells.one(col(2), 0), `${id}: its data\nStation number ${n}, the locomotives and wagons its trains need, and how much wood it lacks. Edit me.`, [
        [STATION_NUMBER, n],
        [V('L'), SETTINGS_CTCS.locomotives],
        [V('W'), SETTINGS_CTCS.wagons],
        [I('wood'), SETTINGS_CTCS.requesters[n]]
      ]);
      talk(cpu);
      restarter(cpu, cells.small(col(1), 0), id, [settings]);
      requesters[n] = cpu;
    });
    return { main, key, depot };
  });

  // ---- providers, each on its own track
  const providers: Record<number, FcpuEntity> = {};
  const providerStops: Record<number, GenericEntity> = {};
  providerNumbers.forEach((n, i) => {
    const track = trackOf('provider', i);
    inFrame(yard, track, () => {
      const id = `Provider ${n}`;
      const cpu = fcpu(yard, cells.big(0), `${id}: fCPU\nListens to all the requests at once, keeps those it can fill with its trains, bids for one at random and answers it.`, RUN.PROVIDER, seed);
      const settings = yard.constant(cells.one(2), `${id}: its data\nStation number ${n}, its trains, and the wood it has. Edit me.`, [
        [STATION_NUMBER, n],
        [V('L'), SETTINGS_CTCS.locomotives],
        [V('W'), SETTINGS_CTCS.wagons],
        [I('wood'), SETTINGS_CTCS.providers[n]]
      ]);
      talk(cpu);
      restarter(cpu, cells.small(1), id, [settings]);
      providers[n] = cpu;
      providerStops[n] = stop(yard, track.stopName, `${id}: train stop\nNamed after its number: [${n}] Provider. The trains come here to load (the loading is not in the repository yet: they wait a moment).`);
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
  return { ...servers, requesters, providers, slots, providerStops, trains: locomotives, layout, tracks };
}
