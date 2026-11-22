import { BaseEntity, Direction, SimulationContext } from './base-entity.js';
import { ConnectorDef, WireConnectorId } from '../graph/connector.js';
import {
  SignalID,
  SignalMap,
  createSignalMap,
  setSignal,
  getSignal,
  signalMapEntries,
  SIGNAL_EACH,
  SIGNAL_ANYTHING,
  SIGNAL_EVERYTHING
} from '../types/signal.js';
import { Comparator, evaluateComparator } from '../math/conditions.js';
import { SignalNetworkSelection } from './arithmetic-combinator.js';

export interface DeciderCondition {
  first_signal?: SignalID;
  first_signal_networks?: SignalNetworkSelection;
  comparator: Comparator;
  second_signal?: SignalID;
  second_constant?: number;
  second_signal_networks?: SignalNetworkSelection;
  compare_type?: 'and' | 'or'; // connection to next condition
}

export interface DeciderOutput {
  signal?: SignalID;
  copy_count_from_input: boolean; // true = input count, false = 1
  constant?: number; // count if not copying input
  networks?: SignalNetworkSelection; // 2.0 red/green routing
}

export interface DeciderParameters {
  conditions: DeciderCondition[];
  outputs: DeciderOutput[];
}

export class DeciderCombinator extends BaseEntity {
  public params: DeciderParameters;

  constructor(
    id: number,
    position: { x: number; y: number },
    direction: Direction = 0,
    params?: DeciderParameters
  ) {
    super(id, 'decider-combinator', position, direction);
    this.params = params ?? {
      conditions: [
        {
          first_signal: undefined,
          comparator: '>',
          second_constant: 0,
          compare_type: 'and'
        }
      ],
      outputs: [
        {
          signal: undefined,
          copy_count_from_input: false,
          constant: 1
        }
      ]
    };
  }

  public getConnectors(): ConnectorDef[] {
    return [
      {
        connectorId: WireConnectorId.CombinatorInputRed,
        color: 'red',
        portType: 'input',
        label: 'Input Red'
      },
      {
        connectorId: WireConnectorId.CombinatorInputGreen,
        color: 'green',
        portType: 'input',
        label: 'Input Green'
      },
      {
        connectorId: WireConnectorId.CombinatorOutputRed,
        color: 'red',
        portType: 'output',
        label: 'Output Red'
      },
      {
        connectorId: WireConnectorId.CombinatorOutputGreen,
        color: 'green',
        portType: 'output',
        label: 'Output Green'
      }
    ];
  }

  protected getDefaultInputConnectorIds(): { red?: number; green?: number } {
    return {
      red: WireConnectorId.CombinatorInputRed,
      green: WireConnectorId.CombinatorInputGreen
    };
  }

  private resolveSignals(ctx: SimulationContext, selection?: SignalNetworkSelection): SignalMap {
    const red = selection?.red ?? true;
    const green = selection?.green ?? true;

    if (red && green) {
      return this.getInputSignals(ctx, 'both').combined;
    } else if (red) {
      return this.getInputSignals(ctx, 'red').combined;
    } else if (green) {
      return this.getInputSignals(ctx, 'green').combined;
    }
    return createSignalMap();
  }

  public evaluate(ctx: SimulationContext): void {
    const redOutputs = createSignalMap();
    const greenOutputs = createSignalMap();

    if (!this.params.conditions || this.params.conditions.length === 0) {
      this.nextTickOutputs.set(WireConnectorId.CombinatorOutputRed, redOutputs);
      this.nextTickOutputs.set(WireConnectorId.CombinatorOutputGreen, greenOutputs);
      return;
    }

    // Check if any condition uses "Each"
    const hasEachCondition = this.params.conditions.some(
      (c) => c.first_signal?.name === SIGNAL_EACH.name
    );

    if (hasEachCondition) {
      this.evaluateWithEach(ctx, redOutputs, greenOutputs);
    } else {
      this.evaluateStandard(ctx, redOutputs, greenOutputs);
    }

    this.nextTickOutputs.set(WireConnectorId.CombinatorOutputRed, redOutputs);
    this.nextTickOutputs.set(WireConnectorId.CombinatorOutputGreen, greenOutputs);
  }

  private evaluateStandard(
    ctx: SimulationContext,
    redOutputs: SignalMap,
    greenOutputs: SignalMap
  ): void {
    // Evaluate chained conditions
    let overallPassed = true;
    let prevConditionPassed = true;

    for (let i = 0; i < this.params.conditions.length; i++) {
      const cond = this.params.conditions[i];
      const condPassed = this.evaluateSingleCondition(ctx, cond);

      if (i === 0) {
        prevConditionPassed = condPassed;
        overallPassed = condPassed;
      } else {
        const prevOp = this.params.conditions[i - 1].compare_type ?? 'and';
        if (prevOp === 'and') {
          overallPassed = prevConditionPassed && condPassed;
        } else {
          overallPassed = prevConditionPassed || condPassed;
        }
        prevConditionPassed = overallPassed;
      }
    }

    if (!overallPassed) return;

    // Condition met, produce outputs
    for (const out of this.params.outputs) {
      if (!out.signal) continue;

      let count = 1;
      if (out.copy_count_from_input) {
        // Find input count from combined inputs
        const combinedInputs = this.getInputSignals(ctx, 'both').combined;
        count = getSignal(combinedInputs, out.signal);
      } else if (out.constant !== undefined) {
        count = out.constant;
      }

      if (count === 0) continue;

      const routing = out.networks ?? { red: true, green: true };
      if (routing.red) {
        const cur = redOutputs[out.signal.type + ':' + out.signal.name] ?? 0;
        setSignal(redOutputs, out.signal, (cur + count) | 0);
      }
      if (routing.green) {
        const cur = greenOutputs[out.signal.type + ':' + out.signal.name] ?? 0;
        setSignal(greenOutputs, out.signal, (cur + count) | 0);
      }
    }
  }

  private evaluateSingleCondition(ctx: SimulationContext, cond: DeciderCondition): boolean {
    const firstSignals = this.resolveSignals(ctx, cond.first_signal_networks);
    const secondSignals = this.resolveSignals(ctx, cond.second_signal_networks);

    let secondVal = cond.second_constant;
    if (secondVal === undefined && cond.second_signal) {
      secondVal = getSignal(secondSignals, cond.second_signal);
    }
    const right = secondVal ?? 0;

    if (!cond.first_signal) return false;

    if (cond.first_signal.name === SIGNAL_ANYTHING.name) {
      // Anything: true if ANY signal satisfies the condition
      const entries = signalMapEntries(firstSignals);
      if (entries.length === 0) return false;
      return entries.some((e) => evaluateComparator(e.count, cond.comparator, right));
    }

    if (cond.first_signal.name === SIGNAL_EVERYTHING.name) {
      // Everything: true if ALL signals satisfy the condition (or 0 signals on wire)
      const entries = signalMapEntries(firstSignals);
      if (entries.length === 0) return true; // vacuously true in Factorio
      return entries.every((e) => evaluateComparator(e.count, cond.comparator, right));
    }

    // Specific signal
    const leftVal = getSignal(firstSignals, cond.first_signal);
    return evaluateComparator(leftVal, cond.comparator, right);
  }

  private evaluateWithEach(
    ctx: SimulationContext,
    redOutputs: SignalMap,
    greenOutputs: SignalMap
  ): void {
    const firstCond = this.params.conditions[0];
    const firstSignals = this.resolveSignals(ctx, firstCond.first_signal_networks);
    const secondSignals = this.resolveSignals(ctx, firstCond.second_signal_networks);

    let secondVal = firstCond.second_constant;
    if (secondVal === undefined && firstCond.second_signal) {
      secondVal = getSignal(secondSignals, firstCond.second_signal);
    }
    const right = secondVal ?? 0;

    const entries = signalMapEntries(firstSignals);

    for (const entry of entries) {
      if (entry.signal.name === SIGNAL_EACH.name) continue;

      const matches = evaluateComparator(entry.count, firstCond.comparator, right);
      if (!matches) continue;

      for (const out of this.params.outputs) {
        const outSignal = out.signal?.name === SIGNAL_EACH.name ? entry.signal : out.signal;
        if (!outSignal) continue;

        const count = out.copy_count_from_input ? entry.count : (out.constant ?? 1);
        if (count === 0) continue;

        const routing = out.networks ?? { red: true, green: true };
        if (routing.red) {
          const cur = getSignal(redOutputs, outSignal);
          setSignal(redOutputs, outSignal, (cur + count) | 0);
        }
        if (routing.green) {
          const cur = getSignal(greenOutputs, outSignal);
          setSignal(greenOutputs, outSignal, (cur + count) | 0);
        }
      }
    }
  }
}
