import { BaseEntity, Direction, SimulationContext } from './base-entity.js';
import { CURSOR_ITEMS } from '../types/game-data.js';
import { SignalID, SignalMap, createSignalMap, addKey, mergeSignals, normalizeSignal, parseSignalKey, signalKey, sortedKeys } from '../types/signal.js';

export interface InventoryItem {
  signal: SignalID;
  count: number;
}

export const CHEST_NAMES = [
  'wooden-chest',
  'iron-chest',
  'steel-chest',
  'storage-chest',
  'passive-provider-chest',
  'active-provider-chest',
  'buffer-chest',
  'requester-chest'
];

/** Chests that ask the logistic network for items. */
export const REQUESTING_CHESTS = ['requester-chest', 'buffer-chest'];

/** Ticks from the moment something is missing to its delivery, unless the chest says otherwise: 10 seconds. */
export const DEFAULT_DELIVERY_TICKS = 600;

const CURSOR = new Set(CURSOR_ITEMS);
/** Whether robots can bring an item: not the wires, remotes and tools that only live in the cursor. */
export const deliverable = (name: string | undefined): boolean => !!name && !CURSOR.has(name);

/** One request of a chest: how much of an item it wants to hold. */
export interface ChestRequest {
  signal: SignalID;
  count: number;
}

/** What a chest remembers between ticks, for time travel. */
interface ChestState {
  held?: InventoryItem[];
  ordered?: number;
}

/**
 * A container whose contents are always read onto connected wires (Factorio 2.0 behaviour).
 * Contents are edited by hand in the simulator to act as a test stimulus.
 *
 * Requester and buffer chests also ask for items, as robots would bring them: once something is
 * missing, the delivery comes after the chest's delivery time and brings what is missing then, taken
 * from the provider, storage and buffer chests on the board (or from nowhere, with unlimited supply).
 * Until something can be found, the order waits. What they ask for is the sum of their request sections plus, when the circuit
 * sets the requests, the positive item signals on their wire.
 */
export class StorageChest extends BaseEntity {
  readonly kind = 'chest' as const;
  public inventory: InventoryItem[];
  /** Blueprint fields the simulator does not model (request filters...), preserved for export. */
  public raw: Record<string, any> = {};
  /** What is inside once inserters have moved items; `inventory` is what a reset starts with. */
  public held?: InventoryItem[];
  /** Ticks between something going missing and its delivery; the default when not set. */
  public deliveryTicks?: number;
  /** The tick at which the delivery now on its way was ordered. */
  public ordered?: number;
  /** Deliveries come from nowhere, as many as asked: for testing circuits without a network. */
  public unlimited?: boolean;
  /**
   * Takes what can be found of `want` from the chests that supply this one, and returns it. Set when
   * the board is bound; unset, nothing comes.
   */
  public supply?: (want: SignalMap) => SignalMap;

  constructor(id: number, position: { x: number; y: number }, direction: Direction = 0, inventory: InventoryItem[] = [], name = 'steel-chest') {
    super(id, name, position, direction);
    this.inventory = inventory;
    this.commitOutputs();
  }

  get isStaticSource(): boolean {
    return true;
  }

  public contents(): InventoryItem[] {
    return this.held ?? this.inventory;
  }

  public getEmittedSignals(): SignalMap {
    const map = createSignalMap();
    for (const item of this.contents()) {
      if (!item?.signal || item.count <= 0) continue;
      addKey(map, signalKey(item.signal), item.count);
    }
    return map;
  }

  /** Whether the chest puts its contents on the wire (a setting of the game's chests, on by default). */
  public get sendsContents(): boolean {
    return this.raw.control_behavior?.read_contents !== false;
  }

  /** Whether the circuit sets what the chest requests. */
  public get requestsFromCircuit(): boolean {
    return REQUESTING_CHESTS.includes(this.name) && this.raw.control_behavior?.set_requests === true;
  }

  public get requests(): boolean {
    return REQUESTING_CHESTS.includes(this.name);
  }

  public commitOutputs(): void {
    this.writeSource(this.sendsContents ? this.getEmittedSignals() : createSignalMap());
  }

  public resetSimulationState(): void {
    super.resetSimulationState();
    this.held = undefined;
    this.ordered = undefined;
    this.manual = undefined;
    this.commitOutputs();
  }

  /** What the request sections ask for, worked out once per edit: it is asked every tick. */
  private manual?: SignalMap;

  public settingsChanged(): void {
    this.manual = undefined;
  }

  /** The request filters themselves, so that a window can change them in place. */
  public requestFilters(): any[] {
    return this.sectionFilters().map(({ filter }) => filter).filter((f) => normalizeSignal({ type: 'item', name: f?.name }));
  }

  /** Asks for an item: it goes into the first section, which is made if the chest has none. */
  public addRequest(signal: SignalID, count: number): void {
    const filters = (this.raw.request_filters ??= {});
    const sections: any[] = (filters.sections ??= []);
    if (!sections.length) sections.push({ index: 1, filters: [] });
    const list: any[] = (sections[0].filters ??= []);
    list.push({ index: list.length + 1, name: signal.name, quality: signal.quality ?? 'normal', comparator: '=', count });
    this.manual = undefined;
  }

  public removeRequest(filter: any): void {
    for (const section of this.raw.request_filters?.sections ?? []) {
      const at = (section.filters ?? []).indexOf(filter);
      if (at >= 0) section.filters.splice(at, 1);
    }
    this.manual = undefined;
  }

  /** The two circuit settings of the game's chests; the default of each is left out of the blueprint. */
  public setCircuit(setting: 'set_requests' | 'read_contents', on: boolean): void {
    const behaviour = { ...(this.raw.control_behavior ?? {}) };
    if (setting === 'read_contents' && on) delete behaviour.read_contents;
    else behaviour[setting] = on;
    this.raw.control_behavior = behaviour;
    this.commitOutputs();
  }

  /** The filters of the request sections that count, with their section's multiplier. */
  private sectionFilters(): { filter: any; section: any }[] {
    const sections: any[] = this.raw.request_filters?.sections ?? [];
    return sections.filter((s) => s && s.active !== false).flatMap((section) => (section.filters ?? []).map((filter: any) => ({ filter, section })));
  }

  /** What the request sections ask for, as the list the chest's window edits. */
  public requestList(): ChestRequest[] {
    return this.sectionFilters().flatMap(({ filter }) => {
      const signal = normalizeSignal({ type: 'item', name: filter?.name, quality: filter?.quality });
      return signal && filter.count > 0 ? [{ signal, count: filter.count }] : [];
    });
  }

  /** Every item the chest wants to hold now, by signal key. Not to be changed: it may be kept. */
  public wanted(ctx?: SimulationContext): SignalMap {
    if (!this.requests) return createSignalMap();
    if (!this.manual) {
      this.manual = createSignalMap();
      for (const { filter, section } of this.sectionFilters()) {
        const signal = normalizeSignal({ type: 'item', name: filter?.name, quality: filter?.quality });
        if (signal && filter.count > 0 && deliverable(signal.name)) addKey(this.manual, signalKey(signal), filter.count * (section.multiplier ?? 1));
      }
    }
    if (!(ctx && this.requestsFromCircuit)) return this.manual;
    const want = { ...this.manual };
    const { red, green } = this.readInputs(ctx);
    const wire = mergeSignals(red, green);
    // only items count, only what is above zero, and only what robots can carry
    for (const key of Object.keys(wire)) {
      if (!(wire[key] > 0)) continue;
      const signal = parseSignalKey(key);
      if (signal.type === 'item' && deliverable(signal.name)) addKey(want, key, wire[key]);
    }
    return want;
  }

  /** What is missing from the chest now, by signal key. */
  public missing(ctx?: SimulationContext): SignalMap {
    const want = this.wanted(ctx);
    const short = createSignalMap();
    let asked = false;
    for (const _ in want) {
      asked = true;
      break;
    }
    if (!asked) return short;
    const have = createSignalMap();
    for (const item of this.contents()) if (item?.signal && item.count > 0) addKey(have, signalKey(item.signal), item.count);
    for (const key of Object.keys(want)) if (want[key] > (have[key] ?? 0)) short[key] = want[key] - (have[key] ?? 0);
    return short;
  }

  /** Orders what is missing, and takes the delivery in when its time has come. */
  public evaluate(ctx: SimulationContext): void {
    if (!this.requests) return;
    const short = this.missing(ctx);
    if (!Object.keys(short).length) {
      this.ordered = undefined;
      return;
    }
    if (this.ordered === undefined) this.ordered = ctx.tick;
    if (ctx.tick - this.ordered < (this.deliveryTicks ?? DEFAULT_DELIVERY_TICKS)) return;
    const got = this.unlimited ? short : (this.supply?.(short) ?? {});
    // nothing to be found: the order waits
    if (!Object.keys(got).length) return;
    const now = createSignalMap();
    for (const item of this.contents()) if (item?.signal && item.count > 0) addKey(now, signalKey(item.signal), item.count);
    for (const key of Object.keys(got)) addKey(now, key, got[key]);
    // `held` is replaced, never edited, so snapshots can share it
    this.held = sortedKeys(now).map((key) => ({ signal: parseSignalKey(key), count: now[key] }));
    this.ordered = undefined;
  }

  /** The state saved last, given again while nothing changed: history keeps one object for many ticks. */
  private saved: ChestState = {};

  public saveState(): ChestState {
    if (this.saved.held !== this.held || this.saved.ordered !== this.ordered) this.saved = { held: this.held, ordered: this.ordered };
    return this.saved;
  }

  public loadState(state: unknown): void {
    const s = state as ChestState | undefined;
    this.held = s?.held;
    this.ordered = s?.ordered;
  }

  public ownSignals(): SignalMap {
    return this.liveOutput ?? this.getEmittedSignals();
  }

  public summary(): string {
    const total = Object.values(this.ownSignals()).reduce((a, n) => a + n, 0);
    const text = total > 0 ? `${total} items` : 'empty';
    return this.ordered !== undefined ? `${text}, delivery on its way` : text;
  }
}
