import { CombinatorBase, Direction, NetworkSelection, BOTH_NETWORKS, sigLabel } from './base-entity.js';
import { SimulationContext } from './base-entity.js';
import { SignalID, SignalMap, createSignalMap, getSignal, isEach, setKey, addKey, signalKey, sortedKeys, isSpecialSignal } from '../types/signal.js';
import { ArithmeticOp, evaluateArithmetic } from '../math/int32.js';

/** Mirrors Factorio's ArithmeticCombinatorParameters. */
export interface ArithmeticParameters {
  first_signal?: SignalID;
  first_constant?: number;
  first_signal_networks?: NetworkSelection;
  operation: ArithmeticOp;
  second_signal?: SignalID;
  second_constant?: number;
  second_signal_networks?: NetworkSelection;
  output_signal?: SignalID;
}

/**
 * Arithmetic combinator.
 * - Each operand is a signal (read from the selected input networks) or a constant.
 * - At most one operand may be EACH: the operation runs once per non-zero input signal.
 *   Output EACH writes each result to its own signal; a specific output sums the results.
 * - Output appears on both output wires one tick after the input.
 */
export class ArithmeticCombinator extends CombinatorBase {
  readonly kind = 'arithmetic' as const;
  public params: ArithmeticParameters;

  constructor(id: number, position: { x: number; y: number }, direction: Direction = 0, params?: Partial<ArithmeticParameters>, name = 'arithmetic-combinator') {
    super(id, name, position, direction);
    this.params = { operation: '*', second_constant: 0, ...params } as ArithmeticParameters;
  }

  public evaluate(ctx: SimulationContext): void {
    this.emit(this.compute(ctx));
  }

  public compute(ctx: SimulationContext): SignalMap {
    const p = this.params;
    const out = createSignalMap();
    if (!p.output_signal) return out;
    const { red, green } = this.readInputs(ctx);
    const pick = (sel?: NetworkSelection) => {
      const s = sel ?? BOTH_NETWORKS;
      const m: SignalMap = {};
      if (s.red) for (const k in red) addKey(m, k, red[k]);
      if (s.green) for (const k in green) addKey(m, k, green[k]);
      return m;
    };
    const firstIn = pick(p.first_signal_networks);
    const secondIn = pick(p.second_signal_networks);

    const firstEach = isEach(p.first_signal);
    const secondEach = !firstEach && isEach(p.second_signal);
    const outEach = isEach(p.output_signal);

    const operand = (sig: SignalID | undefined, constant: number | undefined, inputs: SignalMap) =>
      sig && !isSpecialSignal(sig) ? getSignal(inputs, sig) : sig ? 0 : constant ?? 0;

    if (firstEach || secondEach) {
      const eachInputs = firstEach ? firstIn : secondIn;
      const other = firstEach
        ? operand(p.second_signal, p.second_constant, secondIn)
        : operand(p.first_signal, p.first_constant, firstIn);
      let sum = 0;
      for (const key of sortedKeys(eachInputs)) {
        const v = eachInputs[key];
        const res = firstEach ? evaluateArithmetic(v, p.operation, other) : evaluateArithmetic(other, p.operation, v);
        if (outEach) setKey(out, key, res);
        else sum = (sum + res) | 0;
      }
      if (!outEach) setKey(out, signalKey(p.output_signal), sum);
      return out;
    }

    if (outEach || isSpecialSignal(p.output_signal)) return out; // invalid configuration: no output
    const a = operand(p.first_signal, p.first_constant, firstIn);
    const b = operand(p.second_signal, p.second_constant, secondIn);
    setKey(out, signalKey(p.output_signal), evaluateArithmetic(a, p.operation, b));
    return out;
  }

  public summary(): string {
    const p = this.params;
    const l = p.first_signal ? sigLabel(p.first_signal) : String(p.first_constant ?? 0);
    const r = p.second_signal ? sigLabel(p.second_signal) : String(p.second_constant ?? 0);
    return `${l} ${p.operation} ${r} → ${sigLabel(p.output_signal)}`;
  }
}
