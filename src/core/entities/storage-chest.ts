import { BaseEntity, Direction, SimulationContext } from './base-entity.js';
import { ConnectorDef, WireConnectorId } from '../graph/connector.js';
import { SignalID, SignalMap, createSignalMap, setSignal } from '../types/signal.js';

export interface InventoryItem {
  signal: SignalID;
  count: number;
}

export class StorageChest extends BaseEntity {
  public inventory: InventoryItem[] = [];

  constructor(
    id: number,
    position: { x: number; y: number },
    direction: Direction = 0,
    inventory: InventoryItem[] = []
  ) {
    super(id, 'steel-chest', position, direction);
    this.inventory = inventory;
    this.commitOutputs();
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

  public getEmittedSignals(): SignalMap {
    const map = createSignalMap();
    for (const item of this.inventory) {
      if (!item || !item.signal) continue;
      setSignal(map, item.signal, item.count);
    }
    return map;
  }

  public evaluate(_ctx: SimulationContext): void {
    const emitted = this.getEmittedSignals();
    this.nextTickOutputs.set(WireConnectorId.CircuitRed, emitted);
    this.nextTickOutputs.set(WireConnectorId.CircuitGreen, emitted);
  }

  public commitOutputs(): void {
    const emitted = this.getEmittedSignals();
    this.activeOutputs.set(WireConnectorId.CircuitRed, emitted);
    this.activeOutputs.set(WireConnectorId.CircuitGreen, emitted);
  }
}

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
