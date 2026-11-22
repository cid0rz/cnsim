import { BaseEntity, Direction, SimulationContext } from './base-entity.js';
import { ConnectorDef, WireConnectorId } from '../graph/connector.js';

export class PowerPole extends BaseEntity {
  constructor(
    id: number,
    position: { x: number; y: number },
    direction: Direction = 0
  ) {
    super(id, 'small-electric-pole', position, direction);
  }

  public getConnectors(): ConnectorDef[] {
    return [
      {
        connectorId: WireConnectorId.CircuitRed,
        color: 'red',
        portType: 'io',
        label: 'Red Port'
      },
      {
        connectorId: WireConnectorId.CircuitGreen,
        color: 'green',
        portType: 'io',
        label: 'Green Port'
      }
    ];
  }

  public evaluate(_ctx: SimulationContext): void {
    // Power pole does not generate signals; it acts as a passive junction relay
  }
}
