/**
 * Trains without rails: they follow the schedules of the board's blueprint from stop to stop,
 * each trip taking a time in proportion to its distance, while inserters (inserters.ts) move items
 * between chests and the wagons of a standing train. There is no track, so no signals, blocks,
 * collisions or fuel.
 *
 * Everything that moves is kept here, apart from the configuration: a reset puts the trains back
 * where the blueprint has them and the chests back to their set contents.
 */
import type { SimulationWorld } from '../engine/simulation-world.js';
import type { SimulationContext } from '../entities/base-entity.js';
import { GenericEntity } from '../entities/passive.js';
import { dirVector } from '../geometry.js';
import { WAGON_SLOTS, slotsUsed, stackSize } from './inserters.js';
import { SignalID, SignalMap, addKey, addSignals, normalizeSignal, signalKey } from '../types/signal.js';
import { RailData, Schedule, ScheduleRecord, TrainSight, bind, evaluateConditions, stationLabel, unknownConditions } from './schedule.js';

export interface TrainSettings {
  enabled: boolean;
  /** Tiles a train covers per second, counted along the straight line between two stops. */
  speed: number;
}

/**
 * The default speed is what the trains of the rail dispatcher demo average in the game (4 wagons,
 * nuclear fuel, loops of 150 to 300 tiles, waiting at signals included).
 */
export const DEFAULT_TRAIN_SETTINGS: TrainSettings = { enabled: true, speed: 20 };

export const ROLLING_STOCK = new Set(['locomotive', 'cargo-wagon', 'fluid-wagon', 'artillery-wagon']);
/** Distance between the centres of two coupled cars, and from a stop back to its first car. */
const CAR_LENGTH = 7;
const FIRST_CAR = 3;
/** The track runs this far to the left of a train stop. */
const STOP_OFFSET = 2;
export interface Point {
  x: number;
  y: number;
}

/** A train as the blueprint describes it. */
export interface Train {
  /** 1, 2…: also the ID its stops report. */
  number: number;
  /** Entity ids and names, front first. */
  cars: { id: number; name: string }[];
  schedule: Schedule;
  group?: string;
  /** Where the blueprint has its front car. */
  home: Point & { facing: Point };
}

/**
 * waiting: standing at a stop until its conditions are met. full / no-path: done there, but no
 * stop of the next name can take it, or none exists. moving: between stops. idle: no schedule.
 */
export type TrainStatus = 'waiting' | 'moving' | 'full' | 'no-path' | 'idle';

export interface TrainState {
  status: TrainStatus;
  /** The stop it stands at. */
  stop?: number;
  /** While moving: where it comes from, where it goes and how far along it is. */
  from?: number;
  target?: number;
  left: number;
  duration: number;
  /** Next or current entry of the schedule. */
  index: number;
  /** Stops added by an interrupt, which come before the schedule goes on. */
  added: { record: ScheduleRecord; interrupt: string }[];
  waited: number;
  idle: number;
  /** What each car holds (nothing for locomotives). */
  cargo: SignalMap[];
}

/** A train as the board draws it, simulated or reported by the game. */
export interface TrainMark {
  /** What a click selects: the leading car on the board, or the game's train in the live view. */
  ref: { car: number } | { live: number };
  /** Shown on its round tag. */
  number: number;
  /** Its cars where they are; none while a simulated train travels. */
  cars: { x: number; y: number; /** Turns clockwise from north. */ orientation: number; name: string; cargo: SignalMap }[];
  /** Where the tag goes. */
  at: Point;
  moving: boolean;
  /** The straight line a travelling simulated train is covering. */
  route?: { from: Point; to: Point };
}

export type TrainPlace =
  | { moving: false; cars: Point[]; facing: Point }
  | { moving: true; from: Point; to: Point; at: Point };

export interface TrainSnapshot {
  trains: TrainState[];
  stops: [number, SignalMap][];
}

const isStop = (e: unknown): e is GenericEntity => e instanceof GenericEntity && e.name === 'train-stop';
const stationName = (stop: GenericEntity): string => String(stop.raw.station ?? '');
const copyState = (s: TrainState): TrainState => ({ ...s, added: [...s.added], cargo: s.cargo.map((c) => ({ ...c })) });

/** Centre of the `car`th car (0 is the front) of a train standing at a stop. */
export function carPosition(stop: GenericEntity, car: number): Point {
  const ahead = dirVector(stop.direction);
  const right = { x: -ahead.y, y: ahead.x };
  const back = FIRST_CAR + CAR_LENGTH * car;
  return {
    x: stop.position.x - right.x * STOP_OFFSET - ahead.x * back,
    y: stop.position.y - right.y * STOP_OFFSET - ahead.y * back
  };
}

export class TrainSystem {
  public settings: TrainSettings = { ...DEFAULT_TRAIN_SETTINGS };
  /** The schedules and couplings of the loaded blueprint. */
  public data: RailData = {};
  public trains: Train[] = [];
  public states: TrainState[] = [];
  private stops: GenericEntity[] = [];

  constructor(private world: SimulationWorld) {}

  /** Whether trains are simulated on this board. */
  get active(): boolean {
    return this.settings.enabled && this.trains.length > 0 && !this.world.live;
  }

  /** The cars drawn where the trains are, instead of where the blueprint has them. */
  public carIds(): Set<number> {
    if (this.world.live && this.world.liveTrains) {
      return new Set(Array.from(this.world.entities.values()).filter((e) => ROLLING_STOCK.has(e.name)).map((e) => e.id));
    }
    return new Set(this.active ? this.trains.flatMap((t) => t.cars.map((c) => c.id)) : []);
  }

  /** Every train to be drawn now. */
  public marks(): TrainMark[] {
    if (this.world.live) {
      return (this.world.liveTrains ?? []).map((t) => ({
        ref: { live: t.id },
        number: t.id,
        cars: t.cars,
        at: t.cars[0],
        moving: t.moving
      }));
    }
    if (!this.active) return [];
    return this.trains.map((train, n) => {
      const place = this.place(n);
      const ref = { car: train.cars[0].id };
      if (place.moving) return { ref, number: train.number, cars: [], at: place.at, moving: true, route: { from: place.from, to: place.to } };
      const orientation = (Math.atan2(place.facing.x, -place.facing.y) / (Math.PI * 2) + 1) % 1;
      const cars = place.cars.map((c, i) => ({ ...c, orientation, name: train.cars[i].name, cargo: this.states[n].cargo[i] }));
      return { ref, number: train.number, cars, at: place.cars[0], moving: false };
    });
  }

  public getStop(id: number | undefined): GenericEntity | undefined {
    const e = id === undefined ? undefined : this.world.getEntity(id);
    return isStop(e) ? e : undefined;
  }

  /** The entry of its schedule a train is serving or heading for. */
  public record(n: number): ScheduleRecord | undefined {
    return this.states[n].added[0]?.record ?? this.trains[n].schedule.records?.[this.states[n].index];
  }

  /** Condition types in the schedules that the simulator cannot answer. */
  public unsupported(): string[] {
    return [...new Set(this.trains.flatMap((t) => unknownConditions(t.schedule)))];
  }

  public cargo(n: number): SignalMap {
    const total: SignalMap = {};
    for (const car of this.states[n].cargo) addSignals(total, car);
    return total;
  }

  // ------------------------------------------------------------------ schedules

  /** The index of the train a car belongs to, or -1. */
  public trainOf(car: number): number {
    return this.trains.findIndex((t) => t.cars.some((c) => c.id === car));
  }

  /**
   * The schedule a car's train runs, as the blueprint keeps it, for editing. One schedule may be
   * shared by several locomotives: a change to it changes all their trains.
   */
  public scheduleOf(car: number): { schedule: Schedule; locomotives: number[]; trains: number[] } | undefined {
    const train = this.trains[this.trainOf(car)];
    const cars = train ? train.cars.map((c) => c.id) : [car];
    const entry = this.data.schedules?.find((s) => s.locomotives?.some((id) => cars.includes(id)));
    if (!entry) return undefined;
    entry.schedule ??= {};
    const numbers = (entry.locomotives ?? []).map((id) => this.trainOf(id) + 1).filter((n) => n > 0);
    return { schedule: entry.schedule, locomotives: entry.locomotives, trains: [...new Set(numbers)].sort((a, b) => a - b) };
  }

  /** Gives a locomotive an empty schedule of its own, which makes it (and what is coupled) a train. */
  public addSchedule(locomotive: number): void {
    if (this.world.getEntity(locomotive)?.name !== 'locomotive' || this.scheduleOf(locomotive)) return;
    (this.data.schedules ??= []).push({ locomotives: [locomotive], schedule: { records: [] } });
  }

  // ------------------------------------------------------------------ for showing them

  /**
   * Where to draw a train: its cars, front first, while it stands; while it travels, one point on
   * the straight line from where it left to where it is going.
   */
  public place(n: number): TrainPlace {
    const train = this.trains[n];
    const state = this.states[n];
    const home = train.home;
    if (state.status === 'moving') {
      const left = this.getStop(state.from);
      const target = this.getStop(state.target);
      const from = left ? carPosition(left, 0) : { x: home.x, y: home.y };
      const to = target ? carPosition(target, 0) : from;
      const done = 1 - state.left / state.duration;
      return { moving: true, from, to, at: { x: from.x + (to.x - from.x) * done, y: from.y + (to.y - from.y) * done } };
    }
    const stop = this.getStop(state.stop);
    const facing = stop ? dirVector(stop.direction) : home.facing;
    const cars = train.cars.map((_, i) =>
      stop ? carPosition(stop, i) : { x: home.x - facing.x * CAR_LENGTH * i, y: home.y - facing.y * CAR_LENGTH * i }
    );
    return { moving: false, cars, facing };
  }

  /** What a train is doing, in words. */
  public describe(n: number): string {
    const state = this.states[n];
    const name = (id: number | undefined) => {
      const stop = this.getStop(id);
      return stop ? stationLabel(stationName(stop)) || 'an unnamed stop' : 'nowhere';
    };
    const wanted = stationLabel(this.record(n)?.station ?? '');
    switch (state.status) {
      case 'moving':
        return `To ${name(state.target)}, ${state.left} ticks to go`;
      case 'waiting':
        return `Waiting at ${name(state.stop)}`;
      case 'full':
        return `At ${name(state.stop)}: no room at ${wanted}`;
      case 'no-path':
        return `No stop is called ${wanted}`;
      default:
        return 'No schedule';
    }
  }

  // ------------------------------------------------------------------ setting up

  /** Puts everything back as the blueprint and the chests' settings have it. */
  public reset(): void {
    this.trains = [];
    this.states = [];
    this.sync();
  }

  /**
   * Follows changes to the board. Trains keep their place and cargo, except before the first tick,
   * when they start where the blueprint has them.
   */
  public sync(): void {
    const had = new Map(this.trains.map((t, i) => [t.cars[0].id, this.states[i]]));
    this.trains = this.data.schedules?.length ? this.findTrains() : [];
    this.stops = Array.from(this.world.entities.values()).filter(isStop);
    this.states = this.trains.map((t) => {
      const state = this.world.currentTick > 0 ? had.get(t.cars[0].id) : undefined;
      return state && state.cargo.length === t.cars.length ? state : this.startState(t);
    });
    this.states.forEach((state, n) => {
      if (state.stop !== undefined && !this.getStop(state.stop)) state.stop = undefined;
      if (state.status === 'moving' && !this.getStop(state.target)) state.status = 'no-path';
      // the schedule may have been edited
      const count = this.trains[n].schedule.records?.length ?? 0;
      if (state.index >= count) state.index = 0;
      if (!count && !state.added.length) {
        if (state.status !== 'moving') state.status = 'idle';
      } else if (state.status === 'idle') state.status = 'no-path'; // it looks for its stop on the next tick
    });
    this.markStops();
    this.writeStops();
  }

  private findTrains(): Train[] {
    const world = this.world;
    const car = (id: number) => {
      const e = world.getEntity(id);
      return e && ROLLING_STOCK.has(e.name) ? (e as GenericEntity) : undefined;
    };
    const coupled = new Map<number, Set<number>>();
    const couple = (a: number, b: number | undefined) => {
      if (b === undefined || !car(a) || !car(b)) return;
      for (const [from, to] of [[a, b], [b, a]]) (coupled.get(from) ?? coupled.set(from, new Set()).get(from)!).add(to);
    };
    for (const c of this.data.stock_connections ?? []) {
      couple(c.stock, c.front);
      couple(c.stock, c.back);
    }

    const facing = (e: GenericEntity): Point => {
      const turn = Number(e.raw.orientation ?? e.direction / 16) * Math.PI * 2;
      return { x: Math.round(Math.sin(turn)), y: Math.round(-Math.cos(turn)) };
    };
    const taken = new Set<number>();
    const trains: Train[] = [];
    for (const entry of this.data.schedules ?? []) {
      for (const loco of entry.locomotives ?? []) {
        if (!car(loco) || taken.has(loco)) continue;
        const members = [loco];
        for (let i = 0; i < members.length; i++) {
          for (const next of coupled.get(members[i]) ?? []) if (!members.includes(next)) members.push(next);
        }
        // the front is a locomotive at an end of the train with the rest behind it
        const ends = members.filter((id) => (coupled.get(id)?.size ?? 0) <= 1);
        const leads = (id: number) => {
          const me = car(id)!;
          const next = car([...(coupled.get(id) ?? [])][0]);
          if (me.name !== 'locomotive') return false;
          if (!next) return true;
          const ahead = facing(me);
          return (next.position.x - me.position.x) * ahead.x + (next.position.y - me.position.y) * ahead.y < 0;
        };
        const front = ends.find(leads) ?? loco;
        const order = [front];
        for (let i = 0; i < order.length; i++) {
          for (const next of coupled.get(order[i]) ?? []) if (!order.includes(next)) order.push(next);
        }
        order.forEach((id) => taken.add(id));
        const head = car(front)!;
        trains.push({
          number: trains.length + 1,
          cars: order.map((id) => ({ id, name: car(id)!.name })),
          schedule: entry.schedule ?? {},
          group: entry.schedule?.group ?? entry.group,
          home: { ...head.position, facing: facing(head) }
        });
      }
    }
    return trains;
  }

  private startState(train: Train): TrainState {
    const records = train.schedule.records ?? [];
    const off = (stop: GenericEntity) => {
      const slot = carPosition(stop, 0);
      const ahead = dirVector(stop.direction);
      if (ahead.x !== train.home.facing.x || ahead.y !== train.home.facing.y) return Infinity;
      return Math.hypot(slot.x - train.home.x, slot.y - train.home.y);
    };
    const near = this.stops.filter((s) => off(s) <= CAR_LENGTH / 2).sort((a, b) => off(a) - off(b))[0];
    const index = Math.max(0, near ? records.findIndex((r) => r.station === stationName(near)) : 0);
    const status: TrainStatus = !records.length ? 'idle' : near && records[index].station === stationName(near) ? 'waiting' : 'no-path';
    return { status, stop: near?.id, left: 0, duration: 0, index, added: [], waited: 0, idle: 0, cargo: train.cars.map(() => ({})) };
  }

  private markStops(): void {
    for (const stop of this.stops) {
      stop.driven = this.active;
      if (!this.active) stop.trainSignals = {};
    }
  }

  // ------------------------------------------------------------------ stops

  /** Trains standing at a stop or on their way to it. */
  public trainsAt(stop: number, except?: number): number {
    return this.states.filter((s, n) => n !== except && (s.status === 'moving' ? s.target : s.stop) === stop).length;
  }

  public limit(stop: GenericEntity): number {
    const fromWire = stop.controlValues.trains_limit_signal;
    // the game takes a missing or negative signal as 0; without a wire the manual value counts
    if (fromWire !== undefined && this.isWired(stop)) return Math.max(0, fromWire);
    return stop.raw.manual_trains_limit ?? Infinity;
  }

  public priority(stop: GenericEntity): number {
    const fromWire = stop.controlValues.priority_signal;
    if (fromWire !== undefined && this.isWired(stop)) return Math.min(255, Math.max(0, fromWire));
    return stop.raw.priority ?? 50;
  }

  private isWired(stop: GenericEntity): boolean {
    const ids = stop.inputConnectorIds();
    return [ids.red, ids.green].some((id) => this.world.wireGraph.getNetworkForNode(stop.id, id) !== undefined);
  }

  /** The stop of that name a train would go to now. */
  private pickStop(station: string, n: number, from: Point): { stop?: GenericEntity; exists: boolean } {
    const named = this.stops.filter((s) => stationName(s) === station);
    const open = named.filter((s) => s.conditionMet && this.trainsAt(s.id, n) < this.limit(s));
    const distance = (s: GenericEntity) => Math.hypot(s.position.x - from.x, s.position.y - from.y);
    const here = this.states[n].stop;
    const stop = open.sort(
      (a, b) => Number(b.id === here) - Number(a.id === here) || this.priority(b) - this.priority(a) || distance(a) - distance(b) || a.id - b.id
    )[0];
    return { stop, exists: named.length > 0 };
  }

  /** Ticks a train needs to get from one point to another. */
  public travelTicks(from: Point, to: Point): number {
    const speed = this.settings.speed > 0 ? this.settings.speed : DEFAULT_TRAIN_SETTINGS.speed;
    return Math.max(1, Math.round((Math.hypot(to.x - from.x, to.y - from.y) / speed) * 60));
  }

  /** What every stop reports onto its wires about the trains. */
  private writeStops(): void {
    if (!this.active) return;
    for (const stop of this.stops) {
      const behaviour = stop.raw.control_behavior ?? {};
      const out: SignalMap = {};
      const n = this.states.findIndex((s) => s.stop === stop.id && s.status !== 'moving');
      const signal = (raw: unknown, fallback: string): SignalID => normalizeSignal(raw) ?? { type: 'virtual', name: fallback };
      if (n >= 0 && behaviour.read_from_train) addSignals(out, this.cargo(n));
      if (n >= 0 && behaviour.read_stopped_train) addKey(out, signalKey(signal(behaviour.train_stopped_signal, 'signal-T')), this.trains[n].number);
      if (behaviour.read_trains_count) addKey(out, signalKey(signal(behaviour.trains_count_signal, 'signal-C')), this.trainsAt(stop.id));
      stop.trainSignals = out;
    }
  }

  // ------------------------------------------------------------------ one tick

  /** Moves every train on by one tick, after the circuit has read the networks of the last one. */
  public step(ctx: SimulationContext): void {
    if (!this.active) return;
    this.states.forEach((state, n) => {
      if (state.status === 'idle') return;
      if (state.status === 'moving') {
        if (--state.left > 0) return;
        Object.assign(state, { status: 'waiting', stop: state.target, from: undefined, target: undefined, waited: 0, idle: 0 });
        return;
      }
      state.waited++;
      state.idle++;
      if (state.stop !== undefined && this.world.inserters.serve(state.stop, n, ctx.tick)) state.idle = 0;
      if (state.status === 'waiting') {
        const sight = this.sight(n, ctx);
        // a record without conditions has nothing to wait for
        const conditions = this.record(n)?.wait_conditions;
        if (conditions?.length && !evaluateConditions(conditions, sight).met) return;
        this.leave(n, sight);
      }
      this.head(n);
    });
    this.writeStops();
  }

  private sight(n: number, ctx: SimulationContext): TrainSight {
    const state = this.states[n];
    const stop = this.getStop(state.stop);
    const wagons = this.trains[n].cars.map((c, i) => ({ c, items: state.cargo[i] })).filter((w) => w.c.name === 'cargo-wagon');
    return {
      signals: stop && stop.raw.control_behavior?.send_to_train !== false ? stop.readMerged(ctx) : {},
      cargo: this.cargo(n),
      full: wagons.length > 0 && wagons.every((w) => slotsUsed(w.items) >= WAGON_SLOTS && Object.keys(w.items).every((k) => w.items[k] % stackSize(k) === 0)),
      waited: state.waited,
      idle: state.idle,
      at: stop && stationName(stop),
      available: (station) => !!this.pickStop(station, n, stop?.position ?? this.trains[n].home).stop
    };
  }

  /** The conditions are met: move the schedule on, letting an interrupt step in. */
  private leave(n: number, sight: TrainSight): void {
    const state = this.states[n];
    const schedule = this.trains[n].schedule;
    const count = schedule.records?.length ?? 0;
    const busy = state.added[0]?.interrupt;
    if (busy !== undefined) state.added.shift();
    else if (count) state.index = (state.index + 1) % count;
    for (const interrupt of schedule.interrupts ?? []) {
      // while stops of an interrupt remain, only one that allows it may cut in
      if (state.added.length && !interrupt.inside_interrupt) continue;
      const result = evaluateConditions(interrupt.conditions, sight);
      if (!result.met || !interrupt.targets?.length) continue;
      state.added.unshift(...interrupt.targets.map((t) => ({ record: bind(t, result.found), interrupt: interrupt.name })));
      break;
    }
    state.status = 'full';
  }

  /** Sets off for the current record as soon as a stop of that name can take the train. */
  private head(n: number): void {
    const state = this.states[n];
    const station = this.record(n)?.station;
    if (station === undefined) {
      state.status = 'idle';
      return;
    }
    const here = this.getStop(state.stop);
    const { stop, exists } = this.pickStop(station, n, here?.position ?? this.trains[n].home);
    if (!stop) {
      state.status = exists ? 'full' : 'no-path';
      return;
    }
    if (stop.id === state.stop) {
      // already there: stay, and start waiting anew
      Object.assign(state, { status: 'waiting', waited: 0 });
      return;
    }
    const from = here ? carPosition(here, 0) : this.trains[n].home;
    const duration = this.travelTicks(from, carPosition(stop, 0));
    Object.assign(state, { status: 'moving', from: state.stop, target: stop.id, stop: undefined, left: duration, duration });
  }

  // ------------------------------------------------------------------ time travel

  public snapshot(): TrainSnapshot | undefined {
    if (!this.active) return undefined;
    return {
      trains: this.states.map(copyState),
      stops: this.stops.map((s) => [s.id, s.trainSignals])
    };
  }

  public restore(snapshot: TrainSnapshot | undefined): void {
    if (!snapshot || !this.active) return;
    if (snapshot.trains.length === this.states.length) this.states = snapshot.trains.map(copyState);
    for (const [id, signals] of snapshot.stops) {
      const stop = this.getStop(id);
      if (stop) stop.trainSignals = signals;
    }
  }
}


/** Which blueprint train data is worth keeping. */
export function railDataOf(bp: Record<string, unknown>): RailData {
  const data: RailData = {};
  if (Array.isArray(bp.schedules)) data.schedules = structuredClone(bp.schedules) as RailData['schedules'];
  if (Array.isArray(bp.stock_connections)) data.stock_connections = structuredClone(bp.stock_connections) as RailData['stock_connections'];
  return data;
}

/** Train data for a blueprint whose entities were renumbered; what refers to nothing is dropped. */
export function renumberRailData(data: RailData, numberOf: Map<number, number>): RailData {
  const out: RailData = {};
  const schedules = (data.schedules ?? [])
    .map((s) => ({ ...s, locomotives: (s.locomotives ?? []).filter((id) => numberOf.has(id)).map((id) => numberOf.get(id)!) }))
    .filter((s) => s.locomotives.length);
  const couplings = (data.stock_connections ?? [])
    .filter((c) => numberOf.has(c.stock))
    .map((c) => {
      const link: { stock: number; front?: number; back?: number } = { stock: numberOf.get(c.stock)! };
      if (c.front !== undefined && numberOf.has(c.front)) link.front = numberOf.get(c.front)!;
      if (c.back !== undefined && numberOf.has(c.back)) link.back = numberOf.get(c.back)!;
      return link;
    });
  if (schedules.length) out.schedules = schedules;
  if (couplings.length) out.stock_connections = couplings;
  return out;
}
