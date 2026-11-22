import { BaseEntity, Direction, SimulationContext } from './base-entity.js';
import { ConnectorDef, WireConnectorId } from '../graph/connector.js';
import {
  SignalID,
  SignalMap,
  createSignalMap,
  setSignal,
  getSignal,
  signalMapEntries,
  signalKey,
  SIGNAL_EACH
} from '../types/signal.js';
import { ArithmeticOp, evaluateArithmetic } from '../math/int32.js';

export interface SignalNetworkSelection {
  red: boolean;
  green: boolean;
}

export interface ArithmeticParameters {
  first_signal?: SignalID;
  first_constant?: number;
  first_signal_networks?: SignalNetworkSelection; // 2.0: default { red: true, green: true }

  operation: ArithmeticOp;

  second_signal?: SignalID;
  second_constant?: number;
  second_signal_networks?: SignalNetworkSelection; // 2.0: default { red: true, green: true }

  output_signal?: SignalID;
  output_signal_networks?: SignalNetworkSelection; // 2.0: default { red: true, green: true }
}

export class ArithmeticCombinator extends BaseEntity {
  public params: ArithmeticParameters;

  constructor(
    id: number,
    position: { x: number; y: number },
    direction: Direction = 0,
    params?: ArithmeticParameters
  ) {
    super(id, 'arithmetic-combinator', position, direction);
    this.params = params ?? {
      operation: '*',
      output_signal: undefined,
      first_signal_networks: { red: true, green: true },
      second_signal_networks: { red: true, green: true },
      output_signal_networks: { red: true, green: true }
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

  private resolveOperandSignals(
    ctx: SimulationContext,
    selection?: SignalNetworkSelection
  ): SignalMap {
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
    const outputs = createSignalMap();
    if (!this.params.output_signal) {
      this.nextTickOutputs.set(WireConnectorId.CombinatorOutputRed, outputs);
      this.nextTickOutputs.set(WireConnectorId.CombinatorOutputGreen, outputs);
      return;
    }

    const firstSignals = this.resolveOperandSignals(ctx, this.params.first_signal_networks);
    const secondSignals = this.resolveOperandSignals(ctx, this.params.second_signal_networks);

    // Resolve second operand value
    let secondVal: number | undefined = this.params.second_constant;
    if (secondVal === undefined && this.params.second_signal) {
      secondVal = getSignal(secondSignals, this.params.second_signal);
    }
    const rightOperand = secondVal ?? 0;

    const isFirstEach = this.params.first_signal?.name === SIGNAL_EACH.name;
    const isOutputEach = this.params.output_signal.name === SIGNAL_EACH.name;

    if (isFirstEach) {
      // Evaluate for each non-zero signal in firstSignals
      const entries = signalMapEntries(firstSignals);
      let accumulator = 0;

      for (const entry of entries) {
        if (entry.signal.name === SIGNAL_EACH.name) continue;
        const res = evaluateArithmetic(entry.count, this.params.operation, rightOperand);

        if (isOutputEach) {
          setSignal(outputs, entry.signal, res);
        } else {
          accumulator = (accumulator + res) | 0;
        }
      }

      if (!isOutputEach && entries.length > 0) {
        setSignal(outputs, this.params.output_signal, accumulator);
      }
    } else {
      // Single signal first operand
      let leftVal = this.params.first_constant ?? 0;
      if (this.params.first_signal) {
        leftVal = getSignal(firstSignals, this.params.first_signal);
      }

      const res = evaluateArithmetic(leftVal, this.params.operation, rightOperand);
      setSignal(outputs, this.params.output_signal, res);
    }

    // Determine output wire routing (2.0 feature: can route to red, green, or both)
    const outNet = this.params.output_signal_networks ?? { red: true, green: true };
    const emptyMap = createSignalMap();

    this.nextTickOutputs.set(
      WireConnectorId.CombinatorOutputRed,
      outNet.red ? outputs : emptyMap
    );
    this.nextTickOutputs.set(
      WireConnectorId.CombinatorOutputGreen,
      outNet.green ? outputs : emptyMap
    );
  }
}
