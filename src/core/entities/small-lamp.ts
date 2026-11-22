import { BaseEntity, Direction, SimulationContext } from './base-entity.js';
import { ConnectorDef, WireConnectorId } from '../graph/connector.js';
import { SignalID, getSignal, signalMapEntries } from '../types/signal.js';
import { Comparator, evaluateComparator } from '../math/conditions.js';

export type LampColor = 'white' | 'red' | 'green' | 'blue' | 'yellow' | 'pink' | 'cyan';

export interface LampCircuitCondition {
  first_signal?: SignalID;
  comparator: Comparator;
  second_signal?: SignalID;
  second_constant?: number;
}

export class SmallLamp extends BaseEntity {
  public condition: LampCircuitCondition;
  public useColors: boolean = false;
  public isActive: boolean = false;
  public activeColor: LampColor = 'white';

  constructor(
    id: number,
    position: { x: number; y: number },
    direction: Direction = 0,
    condition?: LampCircuitCondition
  ) {
    super(id, 'small-lamp', position, direction);
    this.condition = condition ?? {
      first_signal: undefined,
      comparator: '>',
      second_constant: 0
    };
  }

  public getConnectors(): ConnectorDef[] {
    return [
      {
        connectorId: WireConnectorId.CircuitRed,
        color: 'red',
        portType: 'input',
        label: 'Red Port'
      },
      {
        connectorId: WireConnectorId.CircuitGreen,
        color: 'green',
        portType: 'input',
        label: 'Green Port'
      }
    ];
  }

  public evaluate(ctx: SimulationContext): void {
    const inputs = this.getInputSignals(ctx, 'both').combined;

    if (!this.condition.first_signal) {
      // If no condition set, lamp is on if connected or always on
      this.isActive = true;
    } else {
      const leftVal = getSignal(inputs, this.condition.first_signal);
      let rightVal = this.condition.second_constant;
      if (rightVal === undefined && this.condition.second_signal) {
        rightVal = getSignal(inputs, this.condition.second_signal);
      }
      this.isActive = evaluateComparator(leftVal, this.condition.comparator, rightVal ?? 0);
    }

    if (this.isActive && this.useColors) {
      this.activeColor = this.resolveColor(inputs);
    } else {
      this.activeColor = 'white';
    }
  }

  private resolveColor(inputs: Record<string, number>): LampColor {
    // Check color virtual signals in order of priority (matching Factorio)
    const colorSignals: { name: string; color: LampColor }[] = [
      { name: 'signal-red', color: 'red' },
      { name: 'signal-green', color: 'green' },
      { name: 'signal-blue', color: 'blue' },
      { name: 'signal-yellow', color: 'yellow' },
      { name: 'signal-pink', color: 'pink' },
      { name: 'signal-cyan', color: 'cyan' },
      { name: 'signal-white', color: 'white' }
    ];

    for (const cs of colorSignals) {
      const val = inputs[`virtual:${cs.name}`] ?? 0;
      if (val > 0) {
        return cs.color;
      }
    }
    return 'white';
  }
}
