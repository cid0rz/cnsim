import { SignalMap, createSignalMap, cloneSignalMap, addSignals, SignalID, getSignal } from '../types/signal.js';
import { ConnectorDef, WireColor } from '../graph/connector.js';
import { WireNetworkGraph } from '../graph/wire-network.js';

export type Direction = 0 | 2 | 4 | 6; // North, East, South, West

export interface SimulationContext {
  tickNumber: number;
  wireGraph: WireNetworkGraph;
}

export abstract class BaseEntity {
  public id: number;
  public name: string;
  public position: { x: number; y: number };
  public direction: Direction;
  public customName?: string;

  // Active outputs emitted on this tick (already committed)
  protected activeOutputs: Map<number, SignalMap> = new Map();
  // Outputs calculated during this tick, to be committed for next tick (1-tick delay)
  protected nextTickOutputs: Map<number, SignalMap> = new Map();

  constructor(id: number, name: string, position: { x: number; y: number }, direction: Direction = 0) {
    this.id = id;
    this.name = name;
    this.position = position;
    this.direction = direction;
  }

  public abstract getConnectors(): ConnectorDef[];

  /**
   * Reads signals arriving at an input connector from the wire network.
   * If both red and green are requested, their counts are summed.
   */
  public getInputSignals(
    ctx: SimulationContext,
    target: 'red' | 'green' | 'both' = 'both',
    connectorIds?: { red: number; green: number }
  ): { red: SignalMap; green: SignalMap; combined: SignalMap } {
    const defaultIds = this.getDefaultInputConnectorIds();
    const redConnId = connectorIds?.red ?? defaultIds.red;
    const greenConnId = connectorIds?.green ?? defaultIds.green;

    const redNet = redConnId !== undefined ? ctx.wireGraph.getNetworkForNode(this.id, redConnId) : undefined;
    const greenNet = greenConnId !== undefined ? ctx.wireGraph.getNetworkForNode(this.id, greenConnId) : undefined;

    const redSignals = redNet ? cloneSignalMap(redNet.signals) : createSignalMap();
    const greenSignals = greenNet ? cloneSignalMap(greenNet.signals) : createSignalMap();
    const combined = createSignalMap();

    if (target === 'red') {
      addSignals(combined, redSignals);
    } else if (target === 'green') {
      addSignals(combined, greenSignals);
    } else {
      addSignals(combined, redSignals);
      addSignals(combined, greenSignals);
    }

    return { red: redSignals, green: greenSignals, combined };
  }

  protected getDefaultInputConnectorIds(): { red?: number; green?: number } {
    return { red: 1, green: 2 };
  }

  /**
   * Called during Phase 3 of tick. Evaluates logic and queues outputs in nextTickOutputs.
   */
  public abstract evaluate(ctx: SimulationContext): void;

  /**
   * Called at the end of tick to commit nextTickOutputs to activeOutputs (1-tick delay).
   */
  public commitOutputs(): void {
    this.activeOutputs = new Map();
    for (const [connId, map] of this.nextTickOutputs.entries()) {
      this.activeOutputs.set(connId, cloneSignalMap(map));
    }
  }

  /**
   * Returns current active outputs for a specific connector.
   */
  public getActiveOutputSignals(connectorId: number): SignalMap {
    return this.activeOutputs.get(connectorId) ?? createSignalMap();
  }

  public getAllActiveOutputs(): { connectorId: number; signals: SignalMap }[] {
    const list: { connectorId: number; signals: SignalMap }[] = [];
    for (const [connectorId, signals] of this.activeOutputs.entries()) {
      list.push({ connectorId, signals });
    }
    return list;
  }

  public resetOutputs(): void {
    this.activeOutputs.clear();
    this.nextTickOutputs.clear();
  }
}
