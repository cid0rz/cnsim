import {
  SignalID,
  SignalMap,
  getSignal,
  isAnything,
  isEverything,
  isEach
} from '../types/signal.js';

/** Factorio comparator strings (blueprints use the unicode forms). ASCII aliases are accepted. */
export type Comparator = '>' | '<' | '=' | '≥' | '≤' | '≠';

export const COMPARATORS: Comparator[] = ['>', '<', '=', '≥', '≤', '≠'];

export function normalizeComparator(raw: any): Comparator {
  switch (raw) {
    case '>':
    case '<':
    case '=':
    case '≥':
    case '≤':
    case '≠':
      return raw;
    case '>=':
      return '≥';
    case '<=':
      return '≤';
    case '!=':
      return '≠';
    case '==':
      return '=';
    default:
      return '<'; // Factorio default comparator
  }
}

export function evaluateComparator(left: number, comp: Comparator | string, right: number): boolean {
  const l = left | 0;
  const r = right | 0;
  switch (comp) {
    case '>':
      return l > r;
    case '<':
      return l < r;
    case '=':
    case '==':
      return l === r;
    case '≥':
    case '>=':
      return l >= r;
    case '≤':
    case '<=':
      return l <= r;
    case '≠':
    case '!=':
      return l !== r;
    default:
      return false;
  }
}

/** A classic circuit condition (lamps, displays, inserters...). */
export interface CircuitCondition {
  first_signal?: SignalID;
  second_signal?: SignalID;
  constant?: number;
  comparator: Comparator;
}

export function defaultCondition(): CircuitCondition {
  return { first_signal: undefined, comparator: '<', constant: 0 };
}

/**
 * Evaluates a circuit condition against the merged red+green inputs.
 * - blank first signal => false
 * - Anything: true if any non-zero signal satisfies (false on empty network)
 * - Everything: true if all non-zero signals satisfy (true on empty network)
 */
export function evaluateCircuitCondition(cond: CircuitCondition | undefined, inputs: SignalMap): boolean {
  if (!cond || !cond.first_signal || isEach(cond.first_signal)) return false;
  const right =
    cond.second_signal && !isAnything(cond.second_signal) && !isEverything(cond.second_signal)
      ? getSignal(inputs, cond.second_signal)
      : cond.constant ?? 0;
  if (isAnything(cond.first_signal)) {
    for (const k in inputs) if (evaluateComparator(inputs[k], cond.comparator, right)) return true;
    return false;
  }
  if (isEverything(cond.first_signal)) {
    for (const k in inputs) if (!evaluateComparator(inputs[k], cond.comparator, right)) return false;
    return true;
  }
  return evaluateComparator(getSignal(inputs, cond.first_signal), cond.comparator, right);
}
