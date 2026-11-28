import { CombinatorBase, Direction, SimulationContext, sigLabel } from './base-entity.js';
import { SignalID, SignalMap, createSignalMap, setKey, signalKey, sortedKeys, compareSignalKeys, parseSignalKey } from '../types/signal.js';
import { ITEM_STACK_SIZES, ITEM_WEIGHTS, DEFAULT_ITEM_WEIGHT, ROCKET_LIFT_WEIGHT } from '../types/signal-catalog.js';
import { Comparator, evaluateComparator } from '../math/conditions.js';

export const NAUVIS_DAY_TICKS = 25200;

export const QUALITIES = ['normal', 'uncommon', 'rare', 'epic', 'legendary'];
export const qualityRank = (q?: string) => Math.max(0, QUALITIES.indexOf(q ?? 'normal'));

/** Selector operations supported by the simulator (names match Factorio blueprints). */
export type SelectorMode = 'select' | 'count' | 'random' | 'stack-size' | 'rocket-capacity' | 'quality-filter' | 'quality-transfer' | 'time';

/** Mirrors Factorio's SelectorCombinatorParameters (subset). */
export interface SelectorParameters {
  operation: SelectorMode;
  /** select: true = sort descending (index 0 is the largest). Factorio default true. */
  select_max?: boolean;
  /** select: 0-based index. */
  index_constant?: number;
  index_signal?: SignalID;
  /** count: signal that receives the number of distinct inputs. */
  count_signal?: SignalID;
  /** random: ticks between picks (0/1 = every tick). */
  random_update_interval?: number;
  /** quality-transfer (static): output this signal with the given quality. */
  quality_destination_signal?: SignalID;
  quality_source_static?: string;
  /** quality-transfer: take the quality from the highest-quality input of this signal instead. */
  quality_source_signal?: SignalID;
  /** quality-filter: pass inputs whose quality compares true against `quality`. */
  quality_filter?: { quality: string; comparator: Comparator };
  /** time: output signals for the game tick, the tick within the day and the day length. */
  time_game_tick_signal?: SignalID;
  time_day_tick_signal?: SignalID;
  time_day_length_signal?: SignalID;
}

/**
 * Selector combinator (Factorio 2.0). Sorting is by value with a deterministic
 * signal-order tie break; input values are passed through unchanged.
 */
export class SelectorCombinator extends CombinatorBase {
  readonly kind = 'selector' as const;
  public params: SelectorParameters;
  private lastRandomTick = -Infinity;
  private randomKey: string | undefined;

  constructor(id: number, position: { x: number; y: number }, direction: Direction = 0, params?: Partial<SelectorParameters>) {
    super(id, 'selector-combinator', position, direction);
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
        if (keys.length === 0) break;
        const desc = p.select_max ?? true;
        const sorted = [...keys].sort((a, b) => {
          // ascending order is the exact reverse of descending, ties included
          const d = inputs[b] - inputs[a] || compareSignalKeys(a, b);
          return desc ? d : -d;
        });
        const idx = p.index_signal ? inputs[signalKey(p.index_signal)] ?? 0 : p.index_constant ?? 0;
        if (sorted.length === 1) {
          setKey(out, sorted[0], inputs[sorted[0]]); // a single input is always passed through
        } else if (idx >= 0 && idx < sorted.length) {
          setKey(out, sorted[idx], inputs[sorted[idx]]);
        }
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
        const f = p.quality_filter ?? { quality: 'normal', comparator: '=' as Comparator };
        for (const k of keys) {
          if (evaluateComparator(qualityRank(parseSignalKey(k).quality), f.comparator, qualityRank(f.quality))) setKey(out, k, inputs[k]);
        }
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
        const v = inputs[signalKey({ ...dst, quality: undefined })];
        if (v !== undefined) setKey(out, signalKey({ ...dst, quality }), v);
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
      case 'select':
        return `${p.select_max ?? true ? 'max' : 'min'}[${p.index_signal ? sigLabel(p.index_signal) : p.index_constant ?? 0}]`;
      case 'count':
        return `count → ${sigLabel(p.count_signal)}`;
      case 'random':
        return `random/${p.random_update_interval ?? 1}t`;
      case 'stack-size':
        return 'stack size';
      case 'rocket-capacity':
        return 'rocket capacity';
      case 'quality-filter':
        return `quality ${p.quality_filter?.comparator ?? '='} ${p.quality_filter?.quality ?? 'normal'}`;
      case 'time':
        return 'time';
      case 'quality-transfer':
        return `quality → ${p.quality_source_static ?? 'normal'}`;
    }
  }
}
