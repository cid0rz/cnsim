import { BaseEntity, Direction, SimulationContext } from './base-entity.js';
import { ConnectorDef, WireConnectorId } from '../graph/connector.js';
import { SignalID, getSignal } from '../types/signal.js';

export interface DisplayMessage {
  text: string;
  icon?: SignalID;
}

export class DisplayPanel extends BaseEntity {
  public textTemplate: string;
  public renderedText: string = '';

  constructor(
    id: number,
    position: { x: number; y: number },
    direction: Direction = 0,
    textTemplate: string = 'Signal: [signal=signal-A]'
  ) {
    super(id, 'display-panel', position, direction);
    this.textTemplate = textTemplate;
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

    // Replace tags like [signal=signal-A] or [item=iron-plate] with actual count
    this.renderedText = this.textTemplate.replace(
      /\[(signal|item|fluid)=([a-zA-Z0-9_-]+)\]/g,
      (_match, type, name) => {
        const sigType = type === 'signal' ? 'virtual' : type;
        const val = getSignal(inputs, { type: sigType, name });
        return `${val}`;
      }
    );
  }
}
