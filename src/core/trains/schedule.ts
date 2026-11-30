/**
 * Train schedules as blueprints keep them, and the questions a train asks of them: is this wait
 * condition met, does this interrupt apply, which station name does a wildcard stand for.
 */
import { SignalID, SignalMap, getSignal, normalizeSignal, parseSignalKey, sortedKeys } from '../types/signal.js';
import { CircuitCondition, evaluateCircuitCondition, evaluateComparator, normalizeComparator } from '../math/conditions.js';

export interface WaitCondition {
  type: string;
  /** How this condition joins the one before; "and" binds tighter than "or", as in the game. */
  compare_type?: 'and' | 'or';
  ticks?: number;
  station?: string;
  condition?: any;
}

export interface ScheduleRecord {
  station?: string;
  wait_conditions?: WaitCondition[];
  [key: string]: any;
}

export interface Interrupt {
  name: string;
  conditions?: WaitCondition[];
  targets?: ScheduleRecord[];
  inside_interrupt?: boolean;
}

export interface Schedule {
  records?: ScheduleRecord[];
  interrupts?: Interrupt[];
  group?: string;
}

/** The train parts of a blueprint, referring to entities by their numbers. */
export interface RailData {
  schedules?: { locomotives: number[]; schedule?: Schedule; group?: string }[];
  stock_connections?: { stock: number; front?: number; back?: number }[];
}

/** What a train can see when it asks whether a condition holds. */
export interface TrainSight {
  /** What the stop it stands at sends it; empty away from a stop. */
  signals: SignalMap;
  /** Everything in its wagons. */
  cargo: SignalMap;
  full: boolean;
  /** Ticks since it arrived. */
  waited: number;
  /** Ticks since its cargo last changed. */
  idle: number;
  /** Name of the stop it stands at. */
  at?: string;
  /** Whether a stop of that name could take this train now. */
  available(station: string): boolean;
}

/** Condition types the simulator answers; others count as not met. */
const KNOWN = new Set([
  'circuit', 'item_count', 'fluid_count', 'empty', 'not_empty', 'full', 'time', 'inactivity',
  'at_station', 'not_at_station', 'specific_destination_full', 'specific_destination_not_full'
]);

export function unknownConditions(schedule: Schedule): string[] {
  const all = [
    ...(schedule.records ?? []).flatMap((r) => r.wait_conditions ?? []),
    ...(schedule.interrupts ?? []).flatMap((i) => [...(i.conditions ?? []), ...(i.targets ?? []).flatMap((t) => t.wait_conditions ?? [])])
  ];
  return [...new Set(all.map((c) => c.type).filter((t) => !KNOWN.has(t)))];
}

// ---------------------------------------------------------------- wildcards

/** The signals that stand for "whichever one matched" in an interrupt. */
export type Wildcard = 'signal' | 'item' | 'fuel' | 'fluid';
/** What each wildcard of an interrupt found. They are independent: one may name a stop, one the cargo. */
export type Found = Partial<Record<Wildcard, SignalID>>;
/** The type of signal a wildcard matches; undefined for any. */
const MATCHES: Record<Wildcard, SignalID['type'] | undefined> = { signal: undefined, item: 'item', fuel: 'item', fluid: 'fluid' };
// in a station name the game writes a wildcard as a virtual signal; other tags are not replaced
const WILDCARD_TEXT = /\[virtual-signal=signal-(signal|item|fuel|fluid)-parameter\]/g;
const RICH_TEXT_TAG: Record<string, string> = { virtual: 'virtual-signal', 'space-location': 'planet' };

/** A signal as it is written inside a station name. */
export function richText(signal: SignalID): string {
  const quality = signal.quality ? `,quality=${signal.quality}` : '';
  return `[${RICH_TEXT_TAG[signal.type] ?? signal.type}=${signal.name}${quality}]`;
}

/** A station name for people: `[virtual-signal=signal-A] Load` reads "[A] Load". */
export function stationLabel(name: string): string {
  return name.replace(/\[[a-z-]+=([^\],]+)[^\]]*\]/g, (_, signal: string) => `[${signal.replace(/^signal-/, '')}]`);
}

function wildcardOf(signal: SignalID | undefined): Wildcard | undefined {
  return signal?.name.match(/^signal-(signal|item|fuel|fluid)-parameter$/)?.[1] as Wildcard | undefined;
}

/** A record of an interrupt with each wildcard replaced by the signal it found. */
export function bind(record: ScheduleRecord, found: Found): ScheduleRecord {
  return {
    ...record,
    station: record.station?.replace(WILDCARD_TEXT, (tag, kind: Wildcard) => (found[kind] ? richText(found[kind]) : tag)),
    wait_conditions: record.wait_conditions?.map((w) => {
      const kind = w.condition ? wildcardOf(normalizeSignal(w.condition.first_signal)) : undefined;
      return kind && found[kind] ? { ...w, condition: { ...w.condition, first_signal: found[kind] } } : w;
    })
  };
}

// ---------------------------------------------------------------- conditions

function circuit(raw: any): CircuitCondition {
  return {
    first_signal: normalizeSignal(raw?.first_signal),
    second_signal: normalizeSignal(raw?.second_signal),
    constant: raw?.constant ?? 0,
    comparator: normalizeComparator(raw?.comparator)
  };
}

function holds(w: WaitCondition, sight: TrainSight, found: Found): boolean {
  switch (w.type) {
    case 'circuit':
    case 'item_count':
    case 'fluid_count': {
      const map = w.type === 'circuit' ? sight.signals : sight.cargo;
      const cond = circuit(w.condition);
      const kind = wildcardOf(cond.first_signal);
      if (!kind) return evaluateCircuitCondition(cond, map);
      // the game takes the first signal, in its own order, that satisfies the condition
      const right = cond.second_signal ? getSignal(map, cond.second_signal) : cond.constant ?? 0;
      const type = MATCHES[kind];
      const match = sortedKeys(map).find((key) => (!type || parseSignalKey(key).type === type) && evaluateComparator(map[key], cond.comparator, right));
      if (!match) return false;
      found[kind] = parseSignalKey(match);
      return true;
    }
    case 'empty':
      return !Object.keys(sight.cargo).length;
    case 'not_empty':
      return Object.keys(sight.cargo).length > 0;
    case 'full':
      return sight.full;
    case 'time':
      return sight.waited >= (w.ticks ?? 0);
    case 'inactivity':
      return sight.idle >= (w.ticks ?? 0);
    case 'at_station':
      return sight.at !== undefined && sight.at === w.station;
    case 'not_at_station':
      return sight.at !== w.station;
    case 'specific_destination_full':
      return !sight.available(w.station ?? '');
    case 'specific_destination_not_full':
      return sight.available(w.station ?? '');
    default:
      return false;
  }
}

const CONDITION_WORDS: Record<string, string> = {
  empty: 'cargo empty',
  not_empty: 'cargo not empty',
  full: 'cargo full',
  at_station: 'at',
  not_at_station: 'not at',
  specific_destination_full: 'no room at',
  specific_destination_not_full: 'room at'
};

/** A signal as people read it. */
const signalWord = (raw: unknown) => {
  const signal = normalizeSignal(raw);
  return signal ? signal.name.replace(/^signal-/, '') : '?';
};

/** A wait condition in words: "iron-plate ≥ 40", "5 s passed", "at [A] Load". */
export function conditionText(w: WaitCondition): string {
  switch (w.type) {
    case 'circuit':
    case 'item_count':
    case 'fluid_count': {
      const c = w.condition ?? {};
      const right = c.second_signal ? signalWord(c.second_signal) : String(c.constant ?? 0);
      return `${w.type === 'circuit' ? 'circuit' : 'cargo'} ${signalWord(c.first_signal)} ${normalizeComparator(c.comparator)} ${right}`;
    }
    case 'time':
      return `${+((w.ticks ?? 0) / 60).toFixed(2)} s passed`;
    case 'inactivity':
      return `${+((w.ticks ?? 0) / 60).toFixed(2)} s without loading`;
    default: {
      const words = CONDITION_WORDS[w.type] ?? w.type.replace(/_/g, ' ');
      return w.station !== undefined ? `${words} ${stationLabel(w.station)}` : words;
    }
  }
}

/** The condition types the settings window offers, with their names. */
export const CONDITION_TYPES: { type: string; label: string }[] = [
  { type: 'circuit', label: 'Circuit condition' },
  { type: 'item_count', label: 'Item count' },
  { type: 'fluid_count', label: 'Fluid count' },
  { type: 'empty', label: 'Cargo empty' },
  { type: 'not_empty', label: 'Cargo not empty' },
  { type: 'full', label: 'Cargo full' },
  { type: 'time', label: 'Time passed' },
  { type: 'inactivity', label: 'Inactivity' },
  { type: 'at_station', label: 'At station' },
  { type: 'not_at_station', label: 'Not at station' },
  { type: 'specific_destination_full', label: 'Destination full or missing' },
  { type: 'specific_destination_not_full', label: 'Destination has room' }
];

/** A condition of another type, keeping what both kinds have in common. */
export function conditionOfType(type: string, old?: WaitCondition): WaitCondition {
  const next: WaitCondition = { type };
  if (old?.compare_type) next.compare_type = old.compare_type;
  if (type === 'circuit' || type === 'item_count' || type === 'fluid_count') {
    next.condition = old?.condition ?? { first_signal: { type: 'virtual', name: 'signal-A' }, comparator: '>', constant: 0 };
  }
  if (type === 'time' || type === 'inactivity') next.ticks = old?.ticks ?? 300;
  if (type.includes('station') || type.startsWith('specific_destination')) next.station = old?.station ?? '';
  return next;
}

/**
 * Whether a list of conditions is met: groups joined by "and", any one group is enough. Also what
 * the wildcards of the matching group found. An empty list is never met.
 */
export function evaluateConditions(conditions: WaitCondition[] | undefined, sight: TrainSight): { met: boolean; found: Found } {
  const groups: WaitCondition[][] = [];
  for (const w of conditions ?? []) {
    if (!groups.length || w.compare_type === 'or') groups.push([]);
    groups[groups.length - 1].push(w);
  }
  for (const group of groups) {
    const found: Found = {};
    if (group.every((w) => holds(w, sight, found))) return { met: true, found };
  }
  return { met: false, found: {} };
}
