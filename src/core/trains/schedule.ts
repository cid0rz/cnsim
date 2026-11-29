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
const WILDCARDS: Record<string, SignalID['type'] | 'any'> = {
  'signal-signal-parameter': 'any',
  'signal-item-parameter': 'item',
  'signal-fuel-parameter': 'item',
  'signal-fluid-parameter': 'fluid'
};
const WILDCARD_TEXT = /\[(?:virtual-signal|item|fluid)=signal-(?:signal|item|fuel|fluid)-parameter\]/g;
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

function wildcardOf(signal: SignalID | undefined): SignalID['type'] | 'any' | undefined {
  return signal ? WILDCARDS[signal.name] : undefined;
}

/** A record of an interrupt with the wildcard replaced by the signal that matched. */
export function bind(record: ScheduleRecord, signal: SignalID | undefined): ScheduleRecord {
  if (!signal) return record;
  return {
    ...record,
    station: record.station?.replace(WILDCARD_TEXT, richText(signal)),
    wait_conditions: record.wait_conditions?.map((w) =>
      w.condition && wildcardOf(normalizeSignal(w.condition.first_signal)) ? { ...w, condition: { ...w.condition, first_signal: signal } } : w
    )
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

interface Binding {
  signal?: SignalID;
}

function holds(w: WaitCondition, sight: TrainSight, binding: Binding): boolean {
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
      const match = sortedKeys(map).find(
        (key) => (kind === 'any' || parseSignalKey(key).type === kind) && evaluateComparator(map[key], cond.comparator, right)
      );
      if (!match) return false;
      binding.signal = parseSignalKey(match);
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

/**
 * Whether a list of conditions is met: groups joined by "and", any one group is enough. With a
 * wildcard, also the signal the matching group found. An empty list is never met.
 */
export function evaluateConditions(conditions: WaitCondition[] | undefined, sight: TrainSight): { met: boolean; signal?: SignalID } {
  const groups: WaitCondition[][] = [];
  for (const w of conditions ?? []) {
    if (!groups.length || w.compare_type === 'or') groups.push([]);
    groups[groups.length - 1].push(w);
  }
  for (const group of groups) {
    const binding: Binding = {};
    if (group.every((w) => holds(w, sight, binding))) return { met: true, signal: binding.signal };
  }
  return { met: false };
}
