import { SignalMap, createSignalMap, addSignals, cloneSignalMap } from '../types/signal.js';
import { WireColor } from './connector.js';

export interface WireConnection {
  id: string; // unique wire id
  fromEntityId: number;
  fromConnectorId: number;
  toEntityId: number;
  toConnectorId: number;
  color: WireColor;
}

export function makeWireKey(entityId: number, connectorId: number): string {
  return `${entityId}:${connectorId}`;
}

export class CircuitNetwork {
  public id: number;
  public color: WireColor;
  public signals: SignalMap = createSignalMap();
  public nodes: Set<string> = new Set(); // set of "entityId:connectorId"

  constructor(id: number, color: WireColor) {
    this.id = id;
    this.color = color;
  }

  public resetSignals(): void {
    this.signals = createSignalMap();
  }

  public addTransmittedSignals(source: SignalMap): void {
    addSignals(this.signals, source);
  }
}

export class WireNetworkGraph {
  private wires: Map<string, WireConnection> = new Map();
  private nextWireId = 1;
  private networks: Map<number, CircuitNetwork> = new Map();
  private nodeToNetwork: Map<string, CircuitNetwork> = new Map();
  private dirty = true;

  public addWire(
    fromEntityId: number,
    fromConnectorId: number,
    toEntityId: number,
    toConnectorId: number,
    color: WireColor
  ): WireConnection {
    // Prevent duplicate wires between same pins
    for (const existing of this.wires.values()) {
      if (
        existing.color === color &&
        ((existing.fromEntityId === fromEntityId &&
          existing.fromConnectorId === fromConnectorId &&
          existing.toEntityId === toEntityId &&
          existing.toConnectorId === toConnectorId) ||
          (existing.fromEntityId === toEntityId &&
            existing.fromConnectorId === toConnectorId &&
            existing.toEntityId === fromEntityId &&
            existing.toConnectorId === fromConnectorId))
      ) {
        return existing;
      }
    }

    const id = `wire_${this.nextWireId++}`;
    const wire: WireConnection = {
      id,
      fromEntityId,
      fromConnectorId,
      toEntityId,
      toConnectorId,
      color
    };
    this.wires.set(id, wire);
    this.dirty = true;
    return wire;
  }

  public removeWire(wireId: string): boolean {
    const deleted = this.wires.delete(wireId);
    if (deleted) {
      this.dirty = true;
    }
    return deleted;
  }

  public removeWiresForEntity(entityId: number): void {
    const toRemove: string[] = [];
    for (const [id, wire] of this.wires.entries()) {
      if (wire.fromEntityId === entityId || wire.toEntityId === entityId) {
        toRemove.push(id);
      }
    }
    for (const id of toRemove) {
      this.wires.delete(id);
    }
    if (toRemove.length > 0) {
      this.dirty = true;
    }
  }

  public getAllWires(): WireConnection[] {
    return Array.from(this.wires.values());
  }

  public rebuildNetworks(): void {
    this.networks.clear();
    this.nodeToNetwork.clear();

    // Group nodes by wire color
    const colors: WireColor[] = ['red', 'green', 'copper'];
    let nextNetworkId = 1;

    for (const color of colors) {
      // Build adjacency list for this color
      const adj: Map<string, Set<string>> = new Map();
      const allNodes: Set<string> = new Set();

      for (const wire of this.wires.values()) {
        if (wire.color !== color) continue;
        const u = makeWireKey(wire.fromEntityId, wire.fromConnectorId);
        const v = makeWireKey(wire.toEntityId, wire.toConnectorId);

        allNodes.add(u);
        allNodes.add(v);

        if (!adj.has(u)) adj.set(u, new Set());
        if (!adj.has(v)) adj.set(v, new Set());
        adj.get(u)!.add(v);
        adj.get(v)!.add(u);
      }

      // BFS to find connected components
      const visited: Set<string> = new Set();
      for (const node of allNodes) {
        if (visited.has(node)) continue;

        const network = new CircuitNetwork(nextNetworkId++, color);
        const queue: string[] = [node];
        visited.add(node);

        while (queue.length > 0) {
          const curr = queue.shift()!;
          network.nodes.add(curr);
          this.nodeToNetwork.set(curr, network);

          const neighbors = adj.get(curr);
          if (neighbors) {
            for (const nbr of neighbors) {
              if (!visited.has(nbr)) {
                visited.add(nbr);
                queue.push(nbr);
              }
            }
          }
        }

        this.networks.set(network.id, network);
      }
    }

    this.dirty = false;
  }

  public getNetworkForNode(entityId: number, connectorId: number): CircuitNetwork | undefined {
    if (this.dirty) {
      this.rebuildNetworks();
    }
    return this.nodeToNetwork.get(makeWireKey(entityId, connectorId));
  }

  public getAllNetworks(): CircuitNetwork[] {
    if (this.dirty) {
      this.rebuildNetworks();
    }
    return Array.from(this.networks.values());
  }

  public resetAllNetworkSignals(): void {
    if (this.dirty) {
      this.rebuildNetworks();
    }
    for (const net of this.networks.values()) {
      net.resetSignals();
    }
  }

  public clear(): void {
    this.wires.clear();
    this.networks.clear();
    this.nodeToNetwork.clear();
    this.dirty = false;
  }
}
