/**
 * Showcase: a rail logistics dispatcher built from combinators, for 1-4 trains on the one-way
 * loop of rail-layout.ts. This file places everything that belongs to the circuit; the railway,
 * the power sources and the trains are added in the game (tools/factorio/showcase).
 *
 * One cycle takes SLOT ticks per item:
 *   1. the dispatcher asks over radar (green) who has, or needs, the item;
 *   2. free stations answer on radar (red) on their own letter: stock positive, need negative;
 *   3. the dispatcher remembers the answers, asks the depots who has a free train,
 *      picks the biggest need, the biggest stock and a depot, and broadcasts one order;
 *   4. the three stations named in the order keep it until their train has left.
 * Trains get their destinations from the stops: the depot sends the provider's letter, the
 * provider sends the requester's letter once the load is complete.
 */
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { BaseEntity, Direction, NetworkSelection } from '../../core/entities/base-entity.js';
import { ConstantCombinator } from '../../core/entities/constant-combinator.js';
import { ArithmeticCombinator, ArithmeticParameters } from '../../core/entities/arithmetic-combinator.js';
import { DeciderCombinator, DeciderCondition, DeciderOutput } from '../../core/entities/decider-combinator.js';
import { SelectorCombinator, SelectorParameters } from '../../core/entities/selector-combinator.js';
import { SmallLamp } from '../../core/entities/small-lamp.js';
import { StorageChest } from '../../core/entities/storage-chest.js';
import { GenericEntity, PowerPole, Radar } from '../../core/entities/passive.js';
import { DisplayPanel } from '../../core/entities/display-panel.js';
import { connectorFor, TerminalKind, WireColor } from '../../core/graph/connector.js';
import { canReach } from '../../core/wire-reach.js';
import { footprintFor } from '../../core/geometry.js';
import { SignalID } from '../../core/types/signal.js';
import { Comparator } from '../../core/math/conditions.js';
import { I, V, EACH, EVERYTHING } from '../builder.js';
import { atStation, Point, Station, STATIONS } from './rail-layout.js';

export const ITEMS = ['iron-plate', 'copper-plate'];

export const SETTINGS = {
  /** Ticks spent on one item before the next one. */
  slot: 60,
  /** Stations stay silent about less than this. */
  minLoad: 10,
  /** Largest load of one trip (the four wagons together). */
  maxLoad: 80,
  /** What each requester wants to have in its chests. */
  targets: { W: { 'iron-plate': 120 }, X: { 'copper-plate': 80 }, Y: { 'iron-plate': 40, 'copper-plate': 0 } } as Record<string, Record<string, number>>,
  /** What the provider chests start with, in all four together. */
  stock: { A: { item: 'iron-plate', count: 120 }, B: { item: 'copper-plate', count: 200 }, C: { item: 'iron-plate', count: 240 } } as Record<
    string,
    { item: string; count: number }
  >
};

/** Dispatcher clock windows within a slot, in ticks. */
export const TIMING = { query: [1, 14], capture: 10, depotQuery: [16, 30], depotCapture: 26, match: [32, 50], order: 46 };

// signals that are not station names
const CLOCK = V('T');
const AMOUNT = V('N'); // load of an order; above zero while a provider or depot has a job
const STOCK = V('S');
const NEED = V('Q');
const DEPOT_READY = V('G');
const LOADED = V('M');
const RELEASED = V('F');
const BUSY = V('K');
const ASK_DEPOTS = V('D');
const LIMIT = V('L');
export const TRAIN_ID = V('I');

const PROVIDERS = STATIONS.filter((s) => s.role === 'provider');
const REQUESTERS = STATIONS.filter((s) => s.role === 'requester');

/** One end of a wire: a combinator's input or output side, or the single side of anything else. */
interface End {
  e: BaseEntity;
  side: TerminalKind;
}
const input = (e: BaseEntity): End => ({ e, side: 'input' });
const output = (e: BaseEntity): End => ({ e, side: 'output' });
const io = (e: BaseEntity): End => ({ e, side: 'io' });

type Tile = { x: number; y: number };

class Yard {
  private taken = new Set<string>();
  private used = new Map<string, string>();
  constructor(public world: SimulationWorld) {}

  private add<T extends BaseEntity>(e: T, label?: string): T {
    const f = footprintFor(e.name, e.direction);
    for (let dx = 0; dx < f.w; dx++)
      for (let dy = 0; dy < f.h; dy++) {
        const key = `${Math.floor(e.position.x - f.w / 2 + 0.5) + dx},${Math.floor(e.position.y - f.h / 2 + 0.5) + dy}`;
        if (this.taken.has(key)) throw new Error(`two entities on tile ${key} (${e.name} ${label ?? ''})`);
        this.taken.add(key);
      }
    if (label) e.customName = label;
    this.world.addEntity(e);
    return e;
  }
  private id() {
    return this.world.getNextEntityId();
  }
  occupied(t: Tile) {
    return this.taken.has(`${t.x},${t.y}`);
  }

  decider(p: Point, dir: Direction, label: string, conditions: DeciderCondition[], outputs: DeciderOutput[]) {
    return this.add(new DeciderCombinator(this.id(), p, dir, { conditions, outputs }), label);
  }
  arithmetic(p: Point, dir: Direction, label: string, params: Partial<ArithmeticParameters>) {
    return this.add(new ArithmeticCombinator(this.id(), p, dir, params), label);
  }
  selector(p: Point, dir: Direction, label: string, params: Partial<SelectorParameters>) {
    return this.add(new SelectorCombinator(this.id(), p, dir, params), label);
  }
  constant(p: Point, label: string, filters: [SignalID, number][]) {
    return this.add(new ConstantCombinator(this.id(), p, 0, [{ enabled: true, filters: filters.map(([signal, count]) => ({ signal, count })) }]), label);
  }
  radar(p: Point, label: string) {
    return this.add(new Radar(this.id(), p), label);
  }
  substation(p: Point) {
    return this.add(new PowerPole(this.id(), p, 0, 'substation'));
  }
  pole(p: Point) {
    return this.add(new PowerPole(this.id(), p));
  }
  lamp(p: Point, label: string, signal: SignalID) {
    const lamp = new SmallLamp(this.id(), p, 0, { first_signal: signal, comparator: '>', constant: 0 });
    lamp.circuitEnableDisable = true;
    return this.add(lamp, label);
  }
  /** A name plate: an icon on the panel, the text when pointed at. */
  sign(p: Point, text: string, icon: SignalID) {
    const panel = new DisplayPanel(this.id(), p, 0);
    panel.staticText = text;
    panel.staticIcon = icon;
    return this.add(panel);
  }
  chest(p: Point, label: string) {
    return this.add(new StorageChest(this.id(), p, 0, []), label);
  }
  generic(name: string, p: Point, dir: Direction, label: string | undefined, setup: (g: GenericEntity) => void) {
    const g = new GenericEntity(this.id(), name, p, dir);
    setup(g);
    return this.add(g, label);
  }

  /** Joins the ends into one network, shortest wires first, with relay poles where they are too far apart. */
  net(color: WireColor, ...ends: End[]) {
    for (const end of ends) {
      const key = `${end.e.id}:${end.side}:${color}`;
      if (this.used.has(key)) throw new Error(`${end.e.customName ?? end.e.name} ${end.side} ${color} is wired into two networks`);
      this.used.set(key, key);
    }
    const joined: End[] = [ends[0]];
    const rest = ends.slice(1);
    const gap = (a: End, b: End) => Math.hypot(a.e.position.x - b.e.position.x, a.e.position.y - b.e.position.y);
    while (rest.length) {
      let best: [number, number, number] = [Infinity, 0, 0];
      rest.forEach((r, i) => joined.forEach((j, k) => gap(j, r) < best[0] && (best = [gap(j, r), i, k])));
      const next = rest.splice(best[1], 1)[0];
      let from = joined[best[2]];
      let guard = 0;
      while (!canReach(from.e, next.e)) {
        const relay = io(this.pole(this.freeToward(from.e.position, next.e.position, 7)));
        this.wire(color, from, relay);
        joined.push(relay);
        from = relay;
        if (++guard > 20) throw new Error('cannot string a wire across');
      }
      this.wire(color, from, next);
      joined.push(next);
    }
  }
  private wire(color: WireColor, a: End, b: End) {
    this.world.addWire(a.e.id, connectorFor(a.side, color), b.e.id, connectorFor(b.side, color), color);
  }
  private freeToward(from: Point, to: Point, step: number): Point {
    const d = Math.hypot(to.x - from.x, to.y - from.y);
    for (let back = step; back > 2; back -= 0.5) {
      const x = Math.floor(from.x + ((to.x - from.x) * back) / d);
      const y = Math.floor(from.y + ((to.y - from.y) * back) / d);
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]])
        if (!this.occupied({ x: x + dx, y: y + dy })) return { x: x + dx + 0.5, y: y + dy + 0.5 };
    }
    throw new Error('no room for a relay pole');
  }
}

// ---- short forms of conditions and outputs
const RED: NetworkSelection = { red: true, green: false };
const GREEN: NetworkSelection = { red: false, green: true };
const on = (color: WireColor) => (color === 'red' ? RED : GREEN);
const when = (color: WireColor, signal: SignalID, comparator: Comparator, constant = 0): DeciderCondition => ({
  first_signal: signal,
  first_signal_networks: on(color),
  comparator,
  constant
});
const and = (c: DeciderCondition): DeciderCondition => ({ ...c, compare_type: 'and' });
const or = (c: DeciderCondition): DeciderCondition => ({ ...c, compare_type: 'or' });
const copy = (signal: SignalID, color: WireColor): DeciderOutput => ({ signal, copy_count_from_input: true, networks: on(color) });
const one = (signal: SignalID): DeciderOutput => ({ signal, copy_count_from_input: false, constant: 1 });
const math = (first: SignalID, operation: ArithmeticParameters['operation'], second: number, out: SignalID, from: WireColor = 'red'): Partial<ArithmeticParameters> => ({
  first_signal: first,
  first_signal_networks: on(from),
  operation,
  second_constant: second,
  output_signal: out
});

export interface BuiltStation {
  station: Station;
  stop: GenericEntity;
  chests: StorageChest[];
  inserters: GenericEntity[];
  /** The constant combinator holding a requester's targets. */
  target?: ConstantCombinator;
  /** The combinator whose output is the station's job memory. */
  job: DeciderCombinator;
  power: PowerSpot;
}

/** Where a power source belongs, and the two substations it feeds (to be joined by copper wire). */
export interface PowerSpot {
  source: Point;
  poles: [Point, Point];
}

export interface Dispatcher {
  stations: Record<string, BuiltStation>;
  radar: Radar;
  /** The dispatcher's memory: one combinator per item whose input shows the remembered answers. */
  memory: Record<string, { stock: DeciderCombinator; need: DeciderCombinator }>;
  orderGate: DeciderCombinator;
  /** The constant that drives the clock; marks where the circuit is. */
  landmark: ConstantCombinator;
  power: PowerSpot;
}

// ---------------------------------------------------------------- stations

/** Where a station's parts go: `a` along the track from the stop, `b` to the right of the track. */
function stationFrame(yard: Yard, s: Station) {
  const at = (a: number, b: number) => atStation(s, a, b);
  const dir = s.bank.heading as Direction;
  /** Combinator cells: columns count back from the stop, rows count away from the track. */
  const cell = (column: number, row: number) => at(-6 - column * 3, -4.5 - row * 2);
  return { at, dir, cell, radar: yard.radar(at(-27.5, -7.5), `${s.id}: radar`) };
}

function trainStop(yard: Yard, s: Station, read: 'contents' | 'id', sends: boolean) {
  return yard.generic('train-stop', atStation(s, 0, 2), s.bank.heading as Direction, undefined, (g) => {
    g.useCondition = false;
    g.raw = {
      station: s.stopName,
      manual_trains_limit: 1,
      control_behavior: {
        send_to_train: sends,
        read_from_train: read === 'contents',
        ...(read === 'id' ? { read_stopped_train: true, train_stopped_signal: TRAIN_ID } : { read_stopped_train: false })
      }
    };
    // the train is sent only what is on red; what the stop reads from the train goes out on green
    g.inputNetworks = { red: true, green: false };
    g.outputNetworks = { red: false, green: true };
  });
}

/** A power source goes between these two substations; it is added in the game. */
function substations(yard: Yard, s: Station): PowerSpot {
  const poles = [yard.substation(atStation(s, -24, -10)), yard.substation(atStation(s, -6, -10))];
  return { source: atStation(s, -15, -10), poles: [poles[0].position, poles[1].position] };
}

function chestRow(yard: Yard, s: Station, loading: boolean) {
  const dir = s.bank.heading as number;
  const chests: StorageChest[] = [];
  const inserters: GenericEntity[] = [];
  for (let wagon = 0; wagon < 4; wagon++) {
    const a = -10.5 - wagon * 7;
    chests.push(yard.chest(atStation(s, a, -2.5), `${s.id}: ${loading ? 'stock' : 'received'} ${wagon + 1}`));
    // an inserter faces what it picks up from: the chest on its left, or the wagon on its right
    const facing = ((dir + (loading ? 12 : 4)) % 16) as Direction;
    inserters.push(
      yard.generic('fast-inserter', atStation(s, a, -1.5), facing, `${s.id}: ${loading ? 'load' : 'unload'} ${wagon + 1}`, (g) => {
        g.raw = { override_stack_size: 1 };
        g.useCondition = loading;
        if (loading) g.condition = { first_signal: LOADED, comparator: '<', second_signal: AMOUNT, constant: 0 };
      })
    );
  }
  return { chests, inserters };
}

function provider(yard: Yard, s: Station): BuiltStation {
  const L = V(s.id);
  const { cell, dir, radar } = stationFrame(yard, s);
  const power = substations(yard, s);
  const stop = trainStop(yard, s, 'contents', true);
  const { chests, inserters } = chestRow(yard, s, true);

  const loaded = yard.arithmetic(cell(0, 1), dir, `${s.id}: M = items in the train`, math(EACH, '+', 0, LOADED, 'green'));
  const write = yard.decider(cell(1, 0), dir, `${s.id}: take an order naming ${s.id}`, [when('green', L, '>'), and(when('red', AMOUNT, '=', 0))], [copy(EVERYTHING, 'green')]);
  const hold = yard.decider(
    cell(2, 0),
    dir,
    `${s.id}: keep the job until the loaded train has left`,
    [when('red', AMOUNT, '>'), and(when('red', RELEASED, '=', 0)), or(when('red', AMOUNT, '>')), and(when('green', LOADED, '>'))],
    [copy(EVERYTHING, 'red')]
  );
  const complete: DeciderCondition = { first_signal: LOADED, first_signal_networks: GREEN, comparator: '≥', second_signal: AMOUNT, second_signal_networks: RED, compare_type: 'and' };
  const released = yard.decider(cell(3, 0), dir, `${s.id}: note that the load was complete`, [when('red', AMOUNT, '>'), complete], [one(RELEASED)]);
  const command = yard.decider(cell(1, 1), dir, `${s.id}: load complete: pick the requester`, [when('red', EACH, '<'), and(when('red', AMOUNT, '>')), complete], [copy(EACH, 'red')]);
  const negate = yard.arithmetic(cell(0, 0), dir, `${s.id}: send the requester to the train`, math(EACH, '*', -1, EACH));
  const flag = yard.arithmetic(cell(2, 1), dir, `${s.id}: busy, and the amount for the inserters`, math(AMOUNT, '+', 0, AMOUNT));
  const reply = yard.decider(
    cell(5, 0),
    dir,
    `${s.id}: asked and free: my stock of that item`,
    [when('green', EACH, '>'), and(when('red', EACH, '≥', SETTINGS.minLoad)), and(when('red', AMOUNT, '=', 0))],
    [copy(EACH, 'red')]
  );
  const label = yard.arithmetic(cell(4, 0), dir, `${s.id}: answer on signal ${s.id}`, math(EACH, '+', 0, L));
  const lamp = yard.lamp(atStation(s, -1.5, -4.5), `${s.id}: has a job`, AMOUNT);
  yard.sign(atStation(s, -1.5, -6.5), `Provider ${s.id}: loads what is in its four chests (one item per provider)`, L);

  yard.net('green', io(radar), input(write), input(reply));
  yard.net('red', io(radar), output(label));
  // the stock network: what is in the four chests, plus the amount while there is a job
  yard.net('red', ...chests.map(io), input(reply), output(flag));
  yard.net('red', output(reply), input(label));
  // the job network
  yard.net('red', output(write), output(hold), output(released), input(write), input(hold), input(released), input(command), input(flag));
  // what the train carries
  yard.net('green', io(stop), input(loaded));
  // items loaded (and the amount wanted), read by the inserters and the deciders
  yard.net('green', output(loaded), output(flag), input(hold), input(released), input(command), io(lamp), ...inserters.map(io));
  yard.net('red', output(command), input(negate));
  yard.net('red', output(negate), io(stop));
  return { station: s, stop, chests, inserters, job: hold, power };
}

function requester(yard: Yard, s: Station): BuiltStation {
  const R = V(s.id);
  const { cell, dir, radar } = stationFrame(yard, s);
  const power = substations(yard, s);
  const stop = trainStop(yard, s, 'id', false);
  const { chests, inserters } = chestRow(yard, s, false);

  const wanted = Object.entries(SETTINGS.targets[s.id] ?? {}).map(([item, count]) => [I(item), count] as [SignalID, number]);
  const target = yard.constant(atStation(s, -3.5, -7.5), `${s.id}: how much to keep in stock (edit me)`, wanted);
  const have = yard.arithmetic(cell(0, 0), dir, `${s.id}: minus what is here`, math(EACH, '*', -1, EACH));
  const write = yard.decider(cell(1, 0), dir, `${s.id}: an order names ${s.id}`, [when('green', R, '<'), and(when('red', BUSY, '=', 0))], [one(BUSY)]);
  const hold = yard.decider(
    cell(2, 0),
    dir,
    `${s.id}: a train is coming, until it has left`,
    [when('red', BUSY, '>'), and(when('red', RELEASED, '=', 0)), or(when('red', BUSY, '>')), and(when('green', TRAIN_ID, '>'))],
    [copy(EVERYTHING, 'red')]
  );
  const arrived = yard.decider(cell(3, 0), dir, `${s.id}: note that the train arrived`, [when('red', BUSY, '>'), and(when('green', TRAIN_ID, '>'))], [one(RELEASED)]);
  const flag = yard.arithmetic(cell(1, 1), dir, `${s.id}: busy`, math(BUSY, '+', 0, BUSY));
  const reply = yard.decider(
    cell(5, 0),
    dir,
    `${s.id}: asked and free: how much is missing`,
    [when('green', EACH, '>'), and(when('red', EACH, '≥', SETTINGS.minLoad)), and(when('red', BUSY, '=', 0))],
    [copy(EACH, 'red')]
  );
  const label = yard.arithmetic(cell(4, 0), dir, `${s.id}: answer on signal ${s.id}, negative`, math(EACH, '*', -1, R));
  const lamp = yard.lamp(atStation(s, -1.5, -4.5), `${s.id}: a train is coming`, BUSY);
  yard.sign(atStation(s, -1.5, -6.5), `Requester ${s.id}: edit the constant behind this panel to ask for goods`, R);

  yard.net('green', io(radar), input(write), input(reply));
  yard.net('red', io(radar), output(label));
  yard.net('red', ...chests.map(io), input(have));
  // missing = wanted - here
  yard.net('red', io(target), output(have), input(reply), output(flag));
  yard.net('red', output(reply), input(label));
  yard.net('red', output(write), output(hold), output(arrived), input(write), input(hold), input(arrived), input(flag), io(lamp));
  yard.net('green', io(stop), input(hold), input(arrived));
  return { station: s, stop, chests, inserters, target, job: hold, power };
}

function depot(yard: Yard, s: Station): BuiltStation {
  const d = V(s.id);
  const { cell, dir, radar } = stationFrame(yard, s);
  const power = substations(yard, s);
  const stop = trainStop(yard, s, 'id', true);

  const relay = yard.arithmetic(cell(0, 0), dir, `Depot ${s.id}: which train is here`, math(TRAIN_ID, '+', 0, TRAIN_ID, 'green'));
  const write = yard.decider(cell(1, 0), dir, `Depot ${s.id}: take an order naming this depot`, [when('green', d, '>'), and(when('red', AMOUNT, '=', 0))], [copy(EVERYTHING, 'green')]);
  const hold = yard.decider(
    cell(2, 0),
    dir,
    `Depot ${s.id}: keep the order until the train has left`,
    [when('red', AMOUNT, '>'), and(when('red', RELEASED, '=', 0)), or(when('red', AMOUNT, '>')), and(when('green', TRAIN_ID, '>'))],
    [copy(EVERYTHING, 'red')]
  );
  const saw = yard.decider(cell(3, 0), dir, `Depot ${s.id}: the order reached a train`, [when('red', AMOUNT, '>'), and(when('green', TRAIN_ID, '>'))], [one(RELEASED)]);
  const mask = yard.constant(atStation(s, -3.5, -7.5), `Depot ${s.id}: the provider letters`, PROVIDERS.map((p) => [V(p.id), 1] as [SignalID, number]));
  const command = yard.decider(cell(1, 1), dir, `Depot ${s.id}: send the provider to the train`, [when('red', EACH, '>'), and(when('green', EACH, '>'))], [copy(EACH, 'red')]);
  const flag = yard.arithmetic(cell(2, 1), dir, `Depot ${s.id}: busy`, math(AMOUNT, '+', 0, BUSY));
  const reply = yard.decider(cell(4, 0), dir, `Depot ${s.id}: asked, free and a train waits`, [when('green', ASK_DEPOTS, '>'), and(when('red', TRAIN_ID, '>')), and(when('red', BUSY, '=', 0))], [one(d)]);
  const lamp = yard.lamp(atStation(s, -1.5, -4.5), `Depot ${s.id}: sending its train`, AMOUNT);
  yard.sign(atStation(s, -1.5, -6.5), `Depot ${s.id}: empty trains wait here for an order`, d);

  yard.net('green', io(radar), input(write), input(reply));
  yard.net('red', io(radar), output(reply));
  yard.net('green', io(stop), input(relay), input(hold), input(saw));
  yard.net('red', output(relay), output(flag), input(reply));
  yard.net('red', output(write), output(hold), output(saw), input(write), input(hold), input(saw), input(command), input(flag), io(lamp));
  yard.net('green', io(mask), input(command));
  yard.net('red', output(command), io(stop));
  return { station: s, stop, chests: [], inserters: [], job: hold, power };
}

// ---------------------------------------------------------------- dispatcher

/** The dispatcher stands inside the loop; its grid starts here. */
const OFFICE = { x: 50, y: 56 };

function dispatcher(yard: Yard): Omit<Dispatcher, 'stations'> {
  const east = 4 as Direction;
  /** Cells are 3 tiles wide and 2 tall, with an aisle for the power poles after the third column. */
  const cell = (column: number, row: number) => ({ x: OFFICE.x + column * 3 + (column >= 3 ? 3 : 0) + 1, y: OFFICE.y + row * 2 + 0.5 });
  const period = SETTINGS.slot * ITEMS.length;
  const during = (windows: number[][]): DeciderCondition[] =>
    windows.flatMap(([from, to]) => [or(when('green', CLOCK, '≥', from)), and(when('green', CLOCK, '≤', to))]);
  const window = ([from, to]: number[], k: number) => [from + k * SETTINGS.slot, to + k * SETTINGS.slot];
  const slots = ITEMS.map((_, k) => k);

  const radar = yard.radar({ x: OFFICE.x + 4.5, y: OFFICE.y - 3.5 }, 'Dispatcher: radar');
  // a power source goes between these two substations; it is added in the game
  const poles = [5, 17].map((dy) => yard.substation({ x: OFFICE.x + 10, y: OFFICE.y + dy }));
  const power: PowerSpot = { source: { x: OFFICE.x + 10, y: OFFICE.y + 11 }, poles: [poles[0].position, poles[1].position] };

  yard.sign({ x: OFFICE.x + 1.5, y: OFFICE.y - 1.5 }, `Dispatcher: asks the stations, remembers stock and need, matches them and broadcasts orders`, CLOCK);
  const tick = yard.constant({ x: OFFICE.x + 0.5, y: OFFICE.y + 0.5 }, 'Dispatcher: +1 per tick', [[CLOCK, 1]]);
  const clock = yard.decider(cell(1, 0), east, `Dispatcher: clock 0..${period - 1}`, [when('red', CLOCK, '<', period)], [copy(CLOCK, 'red')]);
  const copyClock = yard.arithmetic(cell(2, 0), east, 'Dispatcher: clock for everyone', math(CLOCK, '+', 0, CLOCK));

  const ask = slots.map((k) => yard.decider(cell(k, 1), east, `Dispatcher: who has or needs ${ITEMS[k]}?`, during([window(TIMING.query, k)]), [one(I(ITEMS[k]))]));
  const askDepots = yard.decider(cell(2, 1), east, 'Dispatcher: which depot has a train?', during(slots.map((k) => window(TIMING.depotQuery, k))), [one(ASK_DEPOTS)]);

  const supply = yard.decider(cell(0, 2), east, 'Dispatcher: positive answers = stock', [when('red', EACH, '>')], [copy(EACH, 'red')]);
  const demand = yard.decider(cell(1, 2), east, 'Dispatcher: negative answers = need', [when('red', EACH, '<')], [copy(EACH, 'red')]);

  const register = (column: number, row: number, label: string, capture: number[]) => {
    const write = yard.decider(cell(column, row), east, `${label}: remember`, capture.flatMap((t) => [or(when('green', CLOCK, '=', t))]), [copy(EVERYTHING, 'red')]);
    const keep = yard.decider(cell(column + 1, row), east, `${label}: keep`, capture.map((t) => and(when('green', CLOCK, '≠', t))), [copy(EVERYTHING, 'red')]);
    return { write, keep };
  };
  const stockMemory = slots.map((k) => register(k * 2, 3, `Stock of ${ITEMS[k]}`, [TIMING.capture + k * SETTINGS.slot]));
  const needMemory = slots.map((k) => register(k * 2, 4, `Need of ${ITEMS[k]}`, [TIMING.capture + k * SETTINGS.slot]));
  const depotMemory = register(4, 5, 'Depots with a free train', slots.map((k) => TIMING.depotCapture + k * SETTINGS.slot));

  const stockGate = slots.map((k) => yard.decider(cell(k, 6), east, `Dispatcher: look up stock of ${ITEMS[k]}`, during([window(TIMING.match, k)]), [copy(EVERYTHING, 'red')]));
  const needGate = slots.map((k) => yard.decider(cell(k + 2, 6), east, `Dispatcher: look up need of ${ITEMS[k]}`, during([window(TIMING.match, k)]), [copy(EVERYTHING, 'red')]));

  const pickProvider = yard.selector(cell(0, 7), east, 'Match: provider with the most', { operation: 'select', select_max: true, index_constant: 0 });
  const pickRequester = yard.selector(cell(1, 7), east, 'Match: requester missing the most', { operation: 'select', select_max: false, index_constant: 0 });
  const pickDepot = yard.selector(cell(2, 7), east, 'Match: a depot', { operation: 'select', select_max: true, index_constant: 0 });

  const providerOne = yard.decider(cell(0, 8), east, 'Order: provider = +1', [when('red', EACH, '>')], [one(EACH)]);
  const requesterOne = yard.decider(cell(1, 8), east, 'Order: requester marked', [when('red', EACH, '<')], [one(EACH)]);
  const requesterMinus = yard.arithmetic(cell(2, 8), east, 'Order: requester = -1', math(EACH, '*', -1, EACH));

  const stockValue = yard.arithmetic(cell(3, 7), east, 'Amount: stock S', math(EACH, '+', 0, STOCK));
  const needValue = yard.arithmetic(cell(4, 7), east, 'Amount: need Q', math(EACH, '*', -1, NEED));
  const limit = yard.constant({ x: cell(5, 7).x - 0.5, y: cell(5, 7).y }, 'Largest load per trip L (edit me)', [[LIMIT, SETTINGS.maxLoad]]);
  const least = yard.selector(cell(4, 8), east, 'Amount: smallest of S, Q, L', { operation: 'select', select_max: false, index_constant: 0 });
  const amount = yard.arithmetic(cell(3, 8), east, 'Order: amount N', math(EACH, '+', 0, AMOUNT));
  const depotThere = yard.arithmetic(cell(3, 9), east, 'Order: G if a depot is ready', math(EACH, '+', 0, DEPOT_READY, 'green'));

  const orderGate = yard.decider(
    cell(1, 9),
    east,
    'Order: broadcast once when all three are found',
    slots.flatMap((k) => [
      or(when('green', CLOCK, '=', TIMING.order + k * SETTINGS.slot)),
      and(when('green', STOCK, '>')),
      and(when('green', NEED, '>')),
      and(when('green', DEPOT_READY, '>'))
    ]),
    [copy(EVERYTHING, 'red')]
  );

  // radar bus
  yard.net('green', io(radar), ...ask.map(output), output(askDepots), output(orderGate));
  yard.net('red', io(radar), input(supply), input(demand), input(depotMemory.write));
  // clock, and the three flags the order needs
  yard.net('red', io(tick), output(clock), input(clock), input(copyClock));
  yard.net(
    'green',
    output(copyClock),
    ...ask.map(input),
    input(askDepots),
    ...[...stockMemory, ...needMemory, depotMemory].flatMap((r) => [input(r.write), input(r.keep)]),
    ...stockGate.map(input),
    ...needGate.map(input),
    input(orderGate),
    output(stockValue),
    output(needValue),
    output(depotThere)
  );
  // memories
  yard.net('red', output(supply), ...stockMemory.map((r) => input(r.write)));
  yard.net('red', output(demand), ...needMemory.map((r) => input(r.write)));
  stockMemory.forEach((r, k) => yard.net('red', output(r.write), output(r.keep), input(r.keep), input(stockGate[k])));
  needMemory.forEach((r, k) => yard.net('red', output(r.write), output(r.keep), input(r.keep), input(needGate[k])));
  yard.net('red', output(depotMemory.write), output(depotMemory.keep), input(depotMemory.keep), input(pickDepot));
  // matching
  yard.net('red', ...stockGate.map(output), input(pickProvider));
  yard.net('red', ...needGate.map(output), input(pickRequester));
  yard.net('red', output(pickProvider), input(providerOne), input(stockValue));
  yard.net('red', output(pickRequester), input(requesterOne), input(needValue));
  yard.net('red', output(requesterOne), input(requesterMinus));
  yard.net('red', output(stockValue), output(needValue), io(limit), input(least));
  yard.net('red', output(least), input(amount));
  yard.net('green', output(pickDepot), input(depotThere));
  // the order message: provider, requester, depot, amount
  yard.net('red', output(providerOne), output(requesterMinus), output(pickDepot), output(amount), input(orderGate));

  return {
    radar,
    orderGate,
    landmark: tick,
    power,
    memory: Object.fromEntries(ITEMS.map((item, k) => [item, { stock: stockMemory[k].keep, need: needMemory[k].keep }]))
  };
}

/** Builds the whole circuit into an empty world. */
export function buildDispatcher(world: SimulationWorld): Dispatcher {
  const yard = new Yard(world);
  const office = dispatcher(yard);
  const stations: Record<string, BuiltStation> = {};
  for (const s of STATIONS) {
    const make = s.role === 'provider' ? provider : s.role === 'requester' ? requester : depot;
    stations[s.id] = make(yard, s);
  }
  world.resetSimulation();
  return { ...office, stations };
}

export const PROVIDER_IDS = PROVIDERS.map((s) => s.id);
export const REQUESTER_IDS = REQUESTERS.map((s) => s.id);
