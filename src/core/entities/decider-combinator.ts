import { CombinatorBase, Direction, NetworkSelection, BOTH_NETWORKS, SimulationContext, sigLabel } from './base-entity.js';
import {
  SignalID,
  SignalMap,
  createSignalMap,
  addKey,
  signalKey,
  sortedKeys,
  isEach,
  isAnything,
  isEverything,
  isSpecialSignal,
  compareSignalKeys
} from '../types/signal.js';
import { Comparator, evaluateComparator } from '../math/conditions.js';

/** Mirrors Factorio's DeciderCombinatorCondition. */
export interface DeciderCondition {
  first_signal?: SignalID;
  first_signal_networks?: NetworkSelection;
  comparator: Comparator;
  second_signal?: SignalID;
  second_signal_networks?: NetworkSelection;
  /** Used when second_signal is not set. */
  constant?: number;
  /** How this condition joins the *preceding* ones. Factorio default is 'or'. Ignored on the first condition. */
  compare_type?: 'and' | 'or';
}

/** Mirrors Factorio's DeciderCombinatorOutput. */
export interface DeciderOutput {
  signal?: SignalID;
  /** true (Factorio default): output the input value of the signal; false: output `constant`. */
  copy_count_from_input: boolean;
  /** Value when copy_count_from_input is false (default 1). */
  constant?: number;
  /** Which input networks the count is copied from (NOT output routing). */
  networks?: NetworkSelection;
}

export interface DeciderParameters {
  conditions: DeciderCondition[];
  outputs: DeciderOutput[];
  /** Sent instead of `outputs` while the conditions are false (Factorio 2.1). */
  else_outputs?: DeciderOutput[];
}

/**
 * Decider combinator (Factorio 2.0).
 *
 * Conditions are combined as an OR of AND-groups (AND binds tighter, like the in-game GUI).
 * If any condition references EACH, the conditions are evaluated once per input signal,
 * with EACH standing for that signal, and each signal goes to the outputs or the else-outputs.
 * With no conditions the else-outputs are sent. Results appear on both output wires one tick later.
 */
export class DeciderCombinator extends CombinatorBase {
  readonly kind = 'decider' as const;
  public params: DeciderParameters;

  constructor(id: number, position: { x: number; y: number }, direction: Direction = 0, params?: DeciderParameters, name = 'decider-combinator') {
    super(id, name, position, direction);
    this.params = params ?? {
      conditions: [{ first_signal: undefined, comparator: '>', constant: 0 }],
      outputs: [{ signal: undefined, copy_count_from_input: false, constant: 1 }]
    };
  }

  public evaluate(ctx: SimulationContext): void {
    this.emit(this.compute(ctx));
  }

  public compute(ctx: SimulationContext): SignalMap {
    const { red, green } = this.readInputs(ctx);
    const cache = new Map<string, SignalMap>();
    const pick = (sel?: NetworkSelection): SignalMap => {
      const s = sel ?? BOTH_NETWORKS;
      const id = `${s.red ? 1 : 0}${s.green ? 1 : 0}`;
      let m = cache.get(id);
      if (!m) {
        m = {};
        if (s.red) for (const k in red) addKey(m, k, red[k]);
        if (s.green) for (const k in green) addKey(m, k, green[k]);
        cache.set(id, m);
      }
      return m;
    };

    const out = createSignalMap();
    const conds = this.params.conditions ?? [];
    const outputs = this.params.outputs ?? [];
    const elseOutputs = this.params.else_outputs ?? [];

    const hasEach = conds.some((c) => isEach(c.first_signal) || isEach(c.second_signal));

    // Evaluate a single condition; `eachKey` is the signal EACH currently stands for.
    const evalCond = (c: DeciderCondition, eachKey?: string): boolean => {
      if (!c.first_signal) return false;
      const firstIn = pick(c.first_signal_networks);
      let right: number;
      if (c.second_signal) {
        if (isEach(c.second_signal)) right = eachKey ? pick(c.second_signal_networks)[eachKey] ?? 0 : 0;
        else if (isSpecialSignal(c.second_signal)) right = 0;
        else right = pick(c.second_signal_networks)[signalKey(c.second_signal)] ?? 0;
      } else {
        right = c.constant ?? 0;
      }
      if (isEach(c.first_signal)) {
        const v = eachKey ? firstIn[eachKey] ?? 0 : 0;
        return evaluateComparator(v, c.comparator, right);
      }
      if (isAnything(c.first_signal)) {
        return Object.keys(firstIn).some((k) => evaluateComparator(firstIn[k], c.comparator, right));
      }
      if (isEverything(c.first_signal)) {
        for (const k in firstIn) if (!evaluateComparator(firstIn[k], c.comparator, right)) return false;
        return true;
      }
      return evaluateComparator(firstIn[signalKey(c.first_signal)] ?? 0, c.comparator, right);
    };

    // OR of AND-groups.
    const evalAll = (eachKey?: string): boolean => {
      if (conds.length === 0) return false;
      let result = false;
      let group = true;
      for (let i = 0; i < conds.length; i++) {
        const c = conds[i];
        if (i > 0 && (c.compare_type ?? 'or') === 'or') {
          result = result || group;
          group = true;
        }
        if (group) group = evalCond(c, eachKey);
      }
      return result || group;
    };

    const countFor = (o: DeciderOutput, key: string): number =>
      o.copy_count_from_input ? pick(o.networks)[key] ?? 0 : o.constant ?? 1;

    if (hasEach) {
      const candidates = new Set<string>();
      for (const c of conds) {
        if (isEach(c.first_signal)) for (const k in pick(c.first_signal_networks)) candidates.add(k);
        if (isEach(c.second_signal)) for (const k in pick(c.second_signal_networks)) candidates.add(k);
      }
      // an "Anything" output takes one signal, separately for the two lists
      const anythingDone = new Set<DeciderOutput>();
      for (const key of Array.from(candidates).sort(compareSignalKeys)) {
        for (const o of evalAll(key) ? outputs : elseOutputs) {
          if (!o.signal || isEverything(o.signal)) continue; // Everything is not applicable together with EACH
          if (isEach(o.signal)) addKey(out, key, countFor(o, key));
          else if (isAnything(o.signal)) {
            if (anythingDone.has(o)) continue;
            anythingDone.add(o);
            addKey(out, key, countFor(o, key));
          } else {
            addKey(out, signalKey(o.signal), countFor(o, key));
          }
        }
      }
      return out;
    }

    for (const o of evalAll() ? outputs : elseOutputs) {
      if (!o.signal || isEach(o.signal)) continue;
      if (isEverything(o.signal)) {
        const src = pick(o.networks);
        for (const k of sortedKeys(src)) addKey(out, k, o.copy_count_from_input ? src[k] : o.constant ?? 1);
      } else if (isAnything(o.signal)) {
        const src = pick(o.networks);
        // as in the game: the first signal in its ordering, whether or not it satisfied a condition
        const key = sortedKeys(src)[0];
        if (key) addKey(out, key, o.copy_count_from_input ? src[key] : o.constant ?? 1);
      } else {
        const key = signalKey(o.signal);
        addKey(out, key, countFor(o, key));
      }
    }
    return out;
  }

  public summary(): string {
    const conds = this.params.conditions
      .map((c, i) => {
        const r = c.second_signal ? sigLabel(c.second_signal) : String(c.constant ?? 0);
        const join = i === 0 ? '' : (c.compare_type ?? 'or') === 'and' ? ' & ' : ' | ';
        return `${join}${sigLabel(c.first_signal)}${c.comparator}${r}`;
      })
      .join('');
    const list = (outputs: DeciderOutput[]) =>
      outputs.map((o) => `${sigLabel(o.signal)}${o.copy_count_from_input ? '' : `=${o.constant ?? 1}`}`).join(',');
    const otherwise = this.params.else_outputs?.length ? ` else ${list(this.params.else_outputs)}` : '';
    return `${conds} → ${list(this.params.outputs)}${otherwise}`;
  }
}
