import { BaseEntity, Direction, SimulationContext } from './base-entity.js';
import { ConnectorDef, WireConnectorId } from '../graph/connector.js';
import {
  SignalID,
  SignalMap,
  createSignalMap,
  setSignal,
  getSignal,
  signalMapEntries
} from '../types/signal.js';
import { SignalNetworkSelection } from './arithmetic-combinator.js';

export type SelectorMode = 'select' | 'count' | 'random' | 'stack_size';

export interface SelectorParameters {
  mode: SelectorMode;
  // Select mode
  sort_ascending?: boolean;
  index_constant?: number; // 0 or 1-based index
  index_signal?: SignalID;

  // Count mode
  count_output_signal?: SignalID;

  // Random mode
  random_update_interval?: number; // in ticks

  // Stack size mode
  stack_size_input_signal?: SignalID;
  stack_size_output_signal?: SignalID;

  // Output signal
  output_signal?: SignalID;
  signal_networks?: SignalNetworkSelection;
}

// Built-in item stack sizes for stack_size mode
export const ITEM_STACK_SIZES: Record<string, number> = {
  'iron-plate': 100,
  'copper-plate': 100,
  'steel-plate': 100,
  'iron-ore': 50,
  'copper-ore': 50,
  'coal': 50,
  'stone': 50,
  'wood': 100,
  'electronic-circuit': 200,
  'advanced-circuit': 200,
  'processing-unit': 100,
  'transport-belt': 100,
  'inserter': 50,
  'pipe': 100,
  'automation-science-pack': 200,
  'logistic-science-pack': 200,
  'chemical-science-pack': 200,
  'production-science-pack': 200,
  'utility-science-pack': 200,
  'space-science-pack': 200
};

export class SelectorCombinator extends BaseEntity {
  public params: SelectorParameters;
  private lastRandomTick = -1;
  private currentRandomSignal: { signal: SignalID; count: number } | null = null;

  constructor(
    id: number,
    position: { x: number; y: number },
    direction: Direction = 0,
    params?: SelectorParameters
  ) {
    super(id, 'selector-combinator', position, direction);
    this.params = params ?? {
      mode: 'select',
      sort_ascending: false,
      index_constant: 1,
      output_signal: undefined,
      signal_networks: { red: true, green: true }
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

  public evaluate(ctx: SimulationContext): void {
    const outputs = createSignalMap();
    const inputSignals = this.getInputSignals(ctx, 'both').combined;
    const entries = signalMapEntries(inputSignals);

    switch (this.params.mode) {
      case 'count': {
        const outSig = this.params.output_signal ?? this.params.count_output_signal;
        if (outSig) {
          setSignal(outputs, outSig, entries.length);
        }
        break;
      }

      case 'select': {
        if (entries.length > 0) {
          // Sort by signal count
          const ascending = this.params.sort_ascending ?? false;
          entries.sort((a, b) => (ascending ? a.count - b.count : b.count - a.count));

          // Determine index
          let idx = this.params.index_constant ?? 1;
          if (this.params.index_signal) {
            idx = getSignal(inputSignals, this.params.index_signal);
          }

          // Factorio 1-based indexing (idx=0 or 1 picks top item)
          const targetIdx = Math.max(0, idx <= 0 ? 0 : idx - 1);
          if (targetIdx < entries.length) {
            const picked = entries[targetIdx];
            const outSig = this.params.output_signal ?? picked.signal;
            setSignal(outputs, outSig, picked.count);
          }
        }
        break;
      }

      case 'random': {
        const interval = this.params.random_update_interval ?? 60;
        if (entries.length > 0) {
          if (
            this.lastRandomTick === -1 ||
            ctx.tickNumber - this.lastRandomTick >= interval ||
            !this.currentRandomSignal
          ) {
            this.lastRandomTick = ctx.tickNumber;
            const randIdx = Math.floor(Math.random() * entries.length);
            this.currentRandomSignal = entries[randIdx];
          }
          if (this.currentRandomSignal) {
            const outSig = this.params.output_signal ?? this.currentRandomSignal.signal;
            // Get current count from input if present
            const count = getSignal(inputSignals, this.currentRandomSignal.signal);
            if (count !== 0) {
              setSignal(outputs, outSig, count);
            }
          }
        } else {
          this.currentRandomSignal = null;
        }
        break;
      }

      case 'stack_size': {
        const inSig = this.params.stack_size_input_signal;
        const outSig = this.params.output_signal ?? this.params.stack_size_output_signal;
        if (inSig && outSig) {
          const stackSize = ITEM_STACK_SIZES[inSig.name] ?? 50;
          setSignal(outputs, outSig, stackSize);
        }
        break;
      }
    }

    this.nextTickOutputs.set(WireConnectorId.CombinatorOutputRed, outputs);
    this.nextTickOutputs.set(WireConnectorId.CombinatorOutputGreen, outputs);
  }
}
