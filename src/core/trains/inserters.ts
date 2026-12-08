/**
 * Inserters that move items: between two chests, and between a chest and a cargo wagon of a train
 * standing at a stop. Nothing else is moved (belts, machines, the ground).
 *
 * As measured in the game (2.1, no research, normal quality): the hand waits over the pickup side,
 * takes its items the tick they are there, drops them half a swing later and is back after the
 * other half. It takes from the last slot that holds something it may move (here: the item added
 * last). Freshly built, it first has to turn to the pickup side. An inserter whose condition
 * is off stops where it is. Without a train, one that loads wagons takes its items and waits.
 */
import type { SimulationWorld } from '../engine/simulation-world.js';
import { GenericEntity } from '../entities/passive.js';
import { StorageChest } from '../entities/storage-chest.js';
import { bounds, dirVector } from '../geometry.js';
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
  items: SignalMap;
  slots: number;
  /** Writes `items` back. */
  done(): void;
}

export class InserterSystem {
  public links: InserterLink[] = [];
  private hands = new Map<number, Hand>();
  /** Inserters at a train that a train served this tick. */
  private served = new Set<number>();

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
      // an inserter's direction points at where it picks up
      const reach = INSERTERS[inserter.name].reach ?? 1;
      const to = dirVector(inserter.direction);
      const from = end({ x: inserter.position.x + to.x * reach, y: inserter.position.y + to.y * reach });
      const into = end({ x: inserter.position.x - to.x * reach, y: inserter.position.y - to.y * reach });
      // something to take from and somewhere to put it, and not from one wagon into another
      if (from && into && ('chest' in from || 'chest' in into)) this.links.push({ inserter, from, to: into });
    }
    for (const id of [...this.hands.keys()]) if (!this.links.some((l) => l.inserter.id === id)) this.hands.delete(id);
    const moved = new Set(this.links.flatMap((l) => [l.from, l.to]).flatMap((e) => ('chest' in e ? [e.chest] : [])));
    for (const chest of chests) chest.driven = moved.has(chest) || chest.requests;
  }

  /** One tick of every inserter that no standing train served this tick. */
  public step(tick: number): void {
    const place = (e: InserterEnd) => () => ('chest' in e ? this.chestPlace(e.chest) : undefined);
    for (const link of this.links) if (!this.served.has(link.inserter.id)) this.swing(link, tick, place(link.from), place(link.to));
    this.served.clear();
  }

  /** One tick of the inserters at the `n`th train, standing at `stop`. True if items moved. */
  public serve(stop: number, n: number, tick: number): boolean {
    const train = this.world.trains.trains[n];
    const cargo = this.world.trains.states[n].cargo;
    let moved = false;
    for (const link of this.links) {
      const wagon = [link.from, link.to].find((e): e is { stop: number; car: number } => 'stop' in e && e.stop === stop);
      if (!wagon || train.cars[wagon.car]?.name !== 'cargo-wagon') continue;
      this.served.add(link.inserter.id);
      const place = (e: InserterEnd) => (): Place => ('chest' in e ? this.chestPlace(e.chest) : { items: cargo[wagon.car], slots: WAGON_SLOTS, done: () => {} });
      if (this.swing(link, tick, place(link.from), place(link.to))) moved = true;
    }
    return moved;
  }

  private chestPlace(chest: StorageChest): Place {
    const items: SignalMap = {};
    for (const item of chest.contents()) if (item.signal && item.count > 0) addKey(items, signalKey(item.signal), item.count);
    return {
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
    const key = 'key' in hand ? hand.key : Object.keys(from.items).reverse().find((k) => from.items[k] > 0 && allows(inserter, k) && fits(k));
    if (!key || !(from.items[key] > 0)) return false;
    const have = 'key' in hand ? hand.count : 0;
    const take = Math.min(size - have, from.items[key]);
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
  }

  /** Where an inserter's hand is, for showing it. */
  public handOf(id: number): Hand | undefined {
    return this.hands.get(id);
  }
}
