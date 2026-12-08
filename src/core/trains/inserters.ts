/**
 * Inserters that move items: between two chests, and between a chest and a cargo wagon of a train
 * standing at a stop. Nothing else is moved (belts, machines, the ground).
 *
 * As measured in the game (2.1, no research, normal quality): an inserter's direction points at its
 * pickup side. The hand waits there, takes items from the tick after they arrive, drops them half a
 * swing later and is back after the other half. The newest inserter moves first in a tick, so of
 * two drops into one chest in the same tick, the older inserter's lies on top. It takes from the last slot that holds something it may move (here: the item added
 * last). Freshly built, it first has to turn to the pickup side. An inserter whose condition
 * is off stops where it is. Without a train, one that loads wagons takes its items and waits.
 */
import type { SimulationWorld } from '../engine/simulation-world.js';
import { GenericEntity } from '../entities/passive.js';
import { StorageChest } from '../entities/storage-chest.js';
import { bounds, dirVector, inserterEnds } from '../geometry.js';
import { SignalMap, addKey, parseSignalKey, signalKey } from '../types/signal.js';
import { ITEM_STACK_SIZES } from '../types/signal-catalog.js';

/**
 * Measured in the game: ticks of a whole swing and from pickup to drop, the tick of the first
 * pickup after the board starts, and items per hand without research. A stack inserter only
 * swings with a full hand of one item.
 */
export const INSERTERS: Record<string, { swing: number; half: number; first: number; hand: number; reach?: number; fill?: boolean }> = {
  'burner-inserter': { swing: 76, half: 38, first: 7, hand: 1 },
  inserter: { swing: 70, half: 35, first: 7, hand: 1 },
  'long-handed-inserter': { swing: 48, half: 24, first: 4, hand: 1, reach: 2 },
  'fast-inserter': { swing: 24, half: 12, first: 2, hand: 1 },
  'bulk-inserter': { swing: 24, half: 12, first: 0, hand: 1 },
  'stack-inserter': { swing: 24, half: 12, first: 0, hand: 5, fill: true }
};
export const WAGON_SLOTS = 40;
const CHEST_SLOTS: Record<string, number> = { 'wooden-chest': 16, 'iron-chest': 32 };

export const stackSize = (key: string) => ITEM_STACK_SIZES[parseSignalKey(key).name] ?? 100;
export const slotsUsed = (items: SignalMap) => Object.keys(items).reduce((n, key) => n + Math.ceil(items[key] / stackSize(key)), 0);

/** How many more of an item fit into a container with this many slots. */
export function room(items: SignalMap, key: string, slots: number): number {
  const size = stackSize(key);
  const partly = (size - ((items[key] ?? 0) % size)) % size;
  return partly + Math.max(0, slots - slotsUsed(items)) * size;
}

/** Whether an inserter's filters let an item through. */
export function allows(inserter: GenericEntity, key: string): boolean {
  const filters: any[] = inserter.raw.use_filters ? inserter.raw.filters ?? [] : [];
  if (!filters.length) return true;
  const { name, quality } = parseSignalKey(key);
  const listed = filters.some((f) => f?.name === name && (!f.quality || f.quality === (quality ?? 'normal')));
  return inserter.raw.filter_mode === 'blacklist' ? !listed : listed;
}

interface Point {
  x: number;
  y: number;
}

/** One end of an inserter: a chest, or the place of a train's `car`th car at a stop. */
export type InserterEnd = { chest: StorageChest } | { stop: number; car: number };

export interface InserterLink {
  inserter: GenericEntity;
  from: InserterEnd;
  to: InserterEnd;
}

/**
 * Where an inserter's hand is: over the pickup side from `ready` on, or carrying items that it drops
 * at `drop` (a stack inserter still filling its hand has no `drop`). Replaced, never edited.
 */
export type Hand = { ready: number } | { key: string; count: number; drop?: number };

/** The hands of the inserters that have moved, by entity id. */
export type InserterSnapshot = [number, Hand][];

/** What one end holds and how much room it has, while a swing is being worked out. */
interface Place {
  /** The chest or wagon, the same object every tick. */
  owner: object;
  items: SignalMap;
  slots: number;
  /** Writes `items` back. */
  done(): void;
}

/** Where robots take what a requester or buffer chest asks for, in the order they look. */
const REQUESTER_SOURCES = ['active-provider-chest', 'buffer-chest', 'passive-provider-chest', 'storage-chest'];
const BUFFER_SOURCES = ['active-provider-chest', 'passive-provider-chest', 'storage-chest'];

/** Takes what can be found of `want` from the chests, in their order, and returns what was taken. */
function takeFrom(sources: StorageChest[], want: SignalMap): SignalMap {
  const got: SignalMap = {};
  const left = { ...want };
  for (const chest of sources) {
    const items: SignalMap = {};
    let changed = false;
    for (const item of chest.contents()) if (item.signal && item.count > 0) addKey(items, signalKey(item.signal), item.count);
    for (const key of Object.keys(left)) {
      const n = Math.min(left[key], items[key] ?? 0);
      if (n <= 0) continue;
      items[key] -= n;
      left[key] -= n;
      got[key] = (got[key] ?? 0) + n;
      changed = true;
    }
    // `held` is replaced, never edited, so snapshots can share it
    if (changed) chest.held = Object.keys(items).filter((k) => items[k] > 0).map((k) => ({ signal: parseSignalKey(k), count: items[k] }));
  }
  return got;
}

export class InserterSystem {
  public links: InserterLink[] = [];
  private hands = new Map<number, Hand>();
  /** Inserters at a train that a train served this tick. */
  private served = new Set<number>();
  /** What each chest or wagon was given this tick: it cannot be taken before the next. */
  private fresh = new Map<object, SignalMap>();
  private freshTick = -1;

  constructor(
    private world: SimulationWorld,
    /** The place of a train's car at a stop, from the train system. */
    private carAt: (stop: GenericEntity, car: number) => Point
  ) {}

  public reset(): void {
    this.hands.clear();
    this.bind();
  }

  /** Finds what each inserter takes from and gives to. Chests that change are marked as driven. */
  public bind(): void {
    const entities = Array.from(this.world.entities.values());
    const chests = entities.filter((e): e is StorageChest => e instanceof StorageChest);
    const stops = entities.filter((e): e is GenericEntity => e instanceof GenericEntity && e.name === 'train-stop');
    const trains = this.world.trains.active ? this.world.trains.trains : [];
    const cars = Math.max(0, ...trains.map((t) => t.cars.length));
    // chests by the tiles they cover, so that a large board is bound quickly
    const byTile = new Map<string, StorageChest>();
    for (const c of chests) {
      const b = bounds(c);
      for (let x = Math.floor(b.x0); x < Math.ceil(b.x1); x++) for (let y = Math.floor(b.y0); y < Math.ceil(b.y1); y++) byTile.set(`${x},${y}`, c);
    }
    const end = (p: Point): InserterEnd | undefined => {
      const chest = byTile.get(`${Math.floor(p.x)},${Math.floor(p.y)}`);
      if (chest) return { chest };
      for (const stop of stops) {
        const ahead = dirVector(stop.direction);
        for (let car = 0; car < cars; car++) {
          const c = this.carAt(stop, car);
          const along = (p.x - c.x) * ahead.x + (p.y - c.y) * ahead.y;
          const across = (p.x - c.x) * -ahead.y + (p.y - c.y) * ahead.x;
          if (Math.abs(along) <= 3 && Math.abs(across) <= 1) return { stop: stop.id, car };
        }
      }
      return undefined;
    };
    this.links = [];
    for (const inserter of entities) {
      if (!(inserter instanceof GenericEntity) || !(inserter.name in INSERTERS)) continue;
      const reach = INSERTERS[inserter.name].reach ?? 1;
      const { pickup, drop } = inserterEnds(inserter.direction);
      const from = end({ x: inserter.position.x + pickup.x * reach, y: inserter.position.y + pickup.y * reach });
      const into = end({ x: inserter.position.x + drop.x * reach, y: inserter.position.y + drop.y * reach });
      // something to take from and somewhere to put it, and not from one wagon into another
      if (from && into && ('chest' in from || 'chest' in into)) this.links.push({ inserter, from, to: into });
    }
    for (const id of [...this.hands.keys()]) if (!this.links.some((l) => l.inserter.id === id)) this.hands.delete(id);
    const moved = new Set(this.links.flatMap((l) => [l.from, l.to]).flatMap((e) => ('chest' in e ? [e.chest] : [])));
    // requests are taken from the chests of the logistic network: the board stands for one network
    for (const chest of chests) {
      chest.supply = undefined;
      if (!chest.requests || chest.unlimited) continue;
      const kinds = chest.name === 'buffer-chest' ? BUFFER_SOURCES : REQUESTER_SOURCES;
      const far = (c: StorageChest) => Math.abs(c.position.x - chest.position.x) + Math.abs(c.position.y - chest.position.y);
      // passive providers and storage chests rank alike: the nearest goes first
      const rank = (c: StorageChest) => (c.name === 'storage-chest' ? kinds.indexOf('passive-provider-chest') : kinds.indexOf(c.name));
      const sources = chests.filter((c) => c !== chest && kinds.includes(c.name)).sort((a, b) => rank(a) - rank(b) || far(a) - far(b));
      if (!sources.length) continue;
      for (const c of sources) moved.add(c);
      chest.supply = (want) => takeFrom(sources, want);
    }
    for (const chest of chests) chest.driven = moved.has(chest) || chest.requests;
  }

  /** One tick of every inserter that no standing train served this tick. */
  public step(tick: number): void {
    const place = (e: InserterEnd) => () => ('chest' in e ? this.chestPlace(e.chest) : undefined);
    // the game moves the newest inserter first: it decides which of two drops in one tick lies on top
    for (let i = this.links.length - 1; i >= 0; i--) {
      const link = this.links[i];
      if (!this.served.has(link.inserter.id)) this.swing(link, tick, place(link.from), place(link.to));
    }
    this.served.clear();
  }

  /** One tick of the inserters at the `n`th train, standing at `stop`. True if items moved. */
  public serve(stop: number, n: number, tick: number): boolean {
    const train = this.world.trains.trains[n];
    const cargo = this.world.trains.states[n].cargo;
    let moved = false;
    for (let i = this.links.length - 1; i >= 0; i--) {
      const link = this.links[i];
      const wagon = [link.from, link.to].find((e): e is { stop: number; car: number } => 'stop' in e && e.stop === stop);
      if (!wagon || train.cars[wagon.car]?.name !== 'cargo-wagon') continue;
      this.served.add(link.inserter.id);
      const place = (e: InserterEnd) => (): Place => ('chest' in e ? this.chestPlace(e.chest) : { owner: cargo[wagon.car], items: cargo[wagon.car], slots: WAGON_SLOTS, done: () => {} });
      if (this.swing(link, tick, place(link.from), place(link.to))) moved = true;
    }
    return moved;
  }

  private chestPlace(chest: StorageChest): Place {
    const items: SignalMap = {};
    for (const item of chest.contents()) if (item.signal && item.count > 0) addKey(items, signalKey(item.signal), item.count);
    return {
      owner: chest,
      items,
      slots: CHEST_SLOTS[chest.name] ?? 48,
      // `held` is replaced on every change, never edited, so snapshots can share it
      done: () => (chest.held = Object.keys(items).filter((k) => items[k] > 0).map((k) => ({ signal: parseSignalKey(k), count: items[k] })))
    };
  }

  /** The items an inserter takes in one hand: its kind's, or less if it is told so. */
  private handSize(inserter: GenericEntity): number {
    const base = INSERTERS[inserter.name].hand;
    const set = inserter.controlValues.stack_control_input_signal;
    const asked = set !== undefined && set > 0 ? set : inserter.raw.override_stack_size;
    return asked > 0 ? Math.min(base, asked) : base;
  }

  /**
   * One tick of one inserter. `fromPlace` or `toPlace` gives nothing when it is a wagon place with no train.
   * True if it took or gave items.
   */
  private swing(link: InserterLink, tick: number, fromPlace: () => Place | undefined, toPlace: () => Place | undefined): boolean {
    const { inserter } = link;
    if (this.freshTick !== tick) {
      this.fresh.clear();
      this.freshTick = tick;
    }
    const spec = INSERTERS[inserter.name];
    const id = inserter.id;
    let hand: Hand = this.hands.get(id) ?? { ready: spec.first };
    if (!inserter.conditionMet) {
      // it stops where it is
      if ('ready' in hand && hand.ready > tick) this.hands.set(id, { ready: hand.ready + 1 });
      else if ('key' in hand && hand.drop !== undefined && hand.drop > tick) this.hands.set(id, { ...hand, drop: hand.drop + 1 });
      return false;
    }
    // the places are only looked at when the hand is where it can act: most ticks it is swinging
    if ('key' in hand && hand.drop !== undefined) {
      if (tick < hand.drop) return false;
      const to = toPlace();
      if (!to) return false;
      const put = Math.min(hand.count, room(to.items, hand.key, to.slots));
      if (put <= 0) return false;
      addKey(to.items, hand.key, put);
      to.done();
      // what is dropped can be taken from the next tick on, as in the game
      const fresh = this.fresh.get(to.owner) ?? {};
      fresh[hand.key] = (fresh[hand.key] ?? 0) + put;
      this.fresh.set(to.owner, fresh);
      this.hands.set(id, put < hand.count ? { ...hand, count: hand.count - put } : { ready: tick + spec.swing - spec.half });
      return true;
    }
    if ('ready' in hand && tick < hand.ready) return false;
    const from = fromPlace();
    if (!from) return false;
    const to = toPlace();
    const size = this.handSize(inserter);
    // from the last slot, as the game does; only what the other side has room for, unless that is a wagon still to come
    const fits = (k: string) => !to || room(to.items, k, to.slots) > 0;
    const dropped = this.fresh.get(from.owner);
    const there = (k: string) => (from.items[k] ?? 0) - (dropped?.[k] ?? 0);
    const key = 'key' in hand ? hand.key : Object.keys(from.items).reverse().find((k) => there(k) > 0 && allows(inserter, k) && fits(k));
    if (!key || !(there(key) > 0)) return false;
    const have = 'key' in hand ? hand.count : 0;
    const take = Math.min(size - have, there(key));
    addKey(from.items, key, -take);
    from.done();
    const count = have + take;
    this.hands.set(id, spec.fill && count < size ? { key, count } : { key, count, drop: tick + spec.half });
    return true;
  }

  public snapshot(): InserterSnapshot | undefined {
    return this.hands.size ? Array.from(this.hands) : undefined;
  }

  public restore(snapshot: InserterSnapshot | undefined): void {
    this.hands = new Map(snapshot ?? []);
    this.fresh.clear();
    this.freshTick = -1;
  }

  /** Where an inserter's hand is, for showing it. */
  public handOf(id: number): Hand | undefined {
    return this.hands.get(id);
  }
}
