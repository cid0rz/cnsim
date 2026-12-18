import { CombinatorBase, Direction, SimulationContext, sigLabel } from './base-entity.js';
import { SignalID, SignalMap, createSignalMap, setKey, addKey, signalKey, sortedKeys, compareSignalKeys, parseSignalKey, isEach } from '../types/signal.js';
import { ITEM_STACK_SIZES, ITEM_WEIGHTS, DEFAULT_ITEM_WEIGHT, ROCKET_LIFT_WEIGHT } from '../types/signal-catalog.js';
import { Comparator, evaluateComparator } from '../math/conditions.js';

export const NAUVIS_DAY_TICKS = 25200;

export const QUALITIES = ['normal', 'uncommon', 'rare', 'epic', 'legendary'];
export const qualityRank = (q?: string) => Math.max(0, QUALITIES.indexOf(q ?? 'normal'));

/** Selector operations supported by the simulator (names match Factorio blueprints). */
export const SELECTOR_MODES = [
  'select', 'count', 'random', 'stack-size', 'rocket-capacity', 'quality-filter', 'quality-select', 'quality-transfer', 'time'
] as const;
export type SelectorMode = (typeof SELECTOR_MODES)[number];

/** Mirrors Factorio's SelectorCombinatorParameters (subset). */
export interface SelectorParameters {
  operation: SelectorMode;
  /** select: true = sort descending (index 0 is the largest). Factorio default true. */
  select_max?: boolean;
  /** select: 0-based index. */
  index_constant?: number;
  /** select: the signal holding the index; it is then left out of the sorted list. */
  index_signal?: SignalID;
  /** select: pass every signal whose position compares true against the index (default '='). */
  index_comparator?: Comparator;
  /** count: signal that receives the number of distinct inputs. */
  count_signal?: SignalID;
  /** random: ticks between picks (0/1 = every tick). */
  random_update_interval?: number;
  /** quality-transfer: output this signal (or Each) with the chosen quality. */
  quality_destination_signal?: SignalID;
  quality_source_static?: string;
  /** quality-transfer: take the quality from the highest-quality input of this signal instead. */
  quality_source_signal?: SignalID;
  /** quality-filter: pass inputs whose quality compares true against `quality`; unset passes any quality. */
  quality_filter?: { quality: string; comparator: Comparator };
  /** quality-select: of each signal, keep the highest (default) or lowest quality present. */
  select_highest_quality?: boolean;
  /** time: output signals for the game tick, the tick within the day and the day length. */
  time_game_tick_signal?: SignalID;
  time_day_tick_signal?: SignalID;
  time_day_length_signal?: SignalID;
}

/**
 * Selector combinator (Factorio 2.1). Sorting is by value with a deterministic
 * signal-order tie break; input values are passed through unchanged.
 */
export class SelectorCombinator extends CombinatorBase {
  readonly kind = 'selector' as const;
  public params: SelectorParameters;
  private lastRandomTick = -Infinity;
  private randomKey: string | undefined;

  constructor(id: number, position: { x: number; y: number }, direction: Direction = 0, params?: Partial<SelectorParameters>, name = 'selector-combinator') {
    super(id, name, position, direction);
    this.params = { operation: 'select', select_max: true, index_constant: 0, ...params };
  }

  public evaluate(ctx: SimulationContext): void {
    this.emit(this.compute(ctx));
  }

  public compute(ctx: SimulationContext): SignalMap {
    const p = this.params;
    const out = createSignalMap();
    const inputs = this.readMerged(ctx);
    const keys = sortedKeys(inputs);

    switch (p.operation) {
      case 'select': {
        const indexKey = p.index_signal ? signalKey(p.index_signal) : undefined;
        const idx = indexKey ? inputs[indexKey] ?? 0 : p.index_constant ?? 0;
        const sorted = keys
          .filter((k) => k !== indexKey)
          .sort((a, b) => {
            // ascending order is the exact reverse of descending, ties included
            const d = inputs[b] - inputs[a] || compareSignalKeys(a, b);
            return p.select_max ?? true ? d : -d;
          });
        sorted.forEach((k, position) => {
          if (evaluateComparator(position, p.index_comparator ?? '=', idx)) setKey(out, k, inputs[k]);
        });
        break;
      }
      case 'count': {
        if (p.count_signal) setKey(out, signalKey(p.count_signal), keys.length);
        break;
      }
      case 'random': {
        if (keys.length === 0) {
          this.randomKey = undefined;
          break;
        }
        const interval = Math.max(1, p.random_update_interval ?? 1);
        if (this.randomKey === undefined || inputs[this.randomKey] === undefined || ctx.tick - this.lastRandomTick >= interval) {
          this.randomKey = keys[Math.floor(ctx.random() * keys.length)];
          this.lastRandomTick = ctx.tick;
        }
        setKey(out, this.randomKey, inputs[this.randomKey]);
        break;
      }
      case 'stack-size': {
        for (const k of keys) {
          const [type, name] = k.split(':');
          if (type !== 'item') continue;
          const size = ITEM_STACK_SIZES[name];
          if (size) setKey(out, k, size);
        }
        break;
      }
      case 'rocket-capacity': {
        for (const k of keys) {
          const [type, name] = k.split(':');
          if (type !== 'item') continue;
          const w = ITEM_WEIGHTS[name] ?? DEFAULT_ITEM_WEIGHT;
          // as in the game: -1 for weightless items (wires, tools), nothing for items too heavy to launch
          setKey(out, k, w > 0 ? Math.floor(ROCKET_LIFT_WEIGHT / w) : -1);
        }
        break;
      }
      case 'quality-filter': {
        const f = p.quality_filter;
        for (const k of keys) {
          if (!f || evaluateComparator(qualityRank(parseSignalKey(k).quality), f.comparator, qualityRank(f.quality))) setKey(out, k, inputs[k]);
        }
        break;
      }
      case 'quality-select': {
        const highest = p.select_highest_quality ?? true;
        const chosen = new Map<string, { key: string; rank: number }>();
        for (const k of keys) {
          const id = parseSignalKey(k);
          const rank = qualityRank(id.quality);
          const best = chosen.get(`${id.type}:${id.name}`);
          if (!best || (highest ? rank > best.rank : rank < best.rank)) chosen.set(`${id.type}:${id.name}`, { key: k, rank });
        }
        for (const { key } of chosen.values()) setKey(out, key, inputs[key]);
        break;
      }
      case 'quality-transfer': {
        const dst = p.quality_destination_signal;
        if (!dst) break;
        let quality = p.quality_source_static;
        if (p.quality_source_signal) {
          // highest quality present among the inputs for the source signal
          let best = -1;
          for (const k of keys) {
            const id = parseSignalKey(k);
            if (id.type === p.quality_source_signal.type && id.name === p.quality_source_signal.name && qualityRank(id.quality) > best) {
              best = qualityRank(id.quality);
              quality = QUALITIES[best];
            }
          }
          if (best < 0) break;
        }
        if (isEach(dst)) {
          // every input moves to the chosen quality, adding up the qualities it came in;
          // the signal the quality is read from is left out
          const source = p.quality_source_signal;
          for (const k of keys) {
            const id = parseSignalKey(k);
            if (source && id.type === source.type && id.name === source.name) continue;
            addKey(out, signalKey({ ...id, quality }), inputs[k]);
          }
        } else {
          // a single signal is read at normal quality only
          const v = inputs[signalKey({ ...dst, quality: undefined })];
          if (v !== undefined) setKey(out, signalKey({ ...dst, quality }), v);
        }
        break;
      }
      case 'time': {
        // the day belongs to the planet; the simulator behaves like a new map on Nauvis
        if (p.time_game_tick_signal) setKey(out, signalKey(p.time_game_tick_signal), ctx.tick);
        if (p.time_day_tick_signal) setKey(out, signalKey(p.time_day_tick_signal), ctx.tick % NAUVIS_DAY_TICKS);
        if (p.time_day_length_signal) setKey(out, signalKey(p.time_day_length_signal), NAUVIS_DAY_TICKS);
        break;
      }
    }
    return out;
  }

  public resetSimulationState(): void {
    super.resetSimulationState();
    this.lastRandomTick = -Infinity;
    this.randomKey = undefined;
  }

  public saveState(): unknown {
    return { t: this.lastRandomTick, k: this.randomKey };
  }

  public loadState(state: any): void {
    if (!state) return;
    this.lastRandomTick = state.t;
    this.randomKey = state.k;
  }

  public summary(): string {
    const p = this.params;
    switch (p.operation) {
      case 'select': {
        const cmp = p.index_comparator && p.index_comparator !== '=' ? p.index_comparator : '';
        return `${p.select_max ?? true ? 'max' : 'min'}[${cmp}${p.index_signal ? sigLabel(p.index_signal) : p.index_constant ?? 0}]`;
      }
      case 'count':
        return `count → ${sigLabel(p.count_signal)}`;
      case 'random':
        return `random/${p.random_update_interval ?? 1}t`;
      case 'stack-size':
        return 'stack size';
      case 'rocket-capacity':
        return 'rocket capacity';
      case 'quality-filter':
        return p.quality_filter ? `quality ${p.quality_filter.comparator} ${p.quality_filter.quality}` : 'any quality';
      case 'quality-select':
        return `${p.select_highest_quality ?? true ? 'highest' : 'lowest'} quality`;
      case 'time':
        return 'time';
      case 'quality-transfer':
        return `quality → ${p.quality_source_static ?? 'normal'}`;
    }
  }
}
