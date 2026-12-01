import { SignalMap, createSignalMap, addSignals } from '../types/signal.js';
import { WireColor } from './connector.js';

export interface WireConnection {
  id: string;
  fromEntityId: number;
  fromConnectorId: number;
  toEntityId: number;
  toConnectorId: number;
  color: WireColor;
}

export function makeNodeKey(entityId: number, connectorId: number): string {
  return `${entityId}:${connectorId}`;
}

export function parseNodeKey(key: string): { entityId: number; connectorId: number } {
  const [e, c] = key.split(':');
  return { entityId: Number(e), connectorId: Number(c) };
}

/** A connected component of same-coloured wires. All transmitters on it are summed. */
export class CircuitNetwork {
  public signals: SignalMap = createSignalMap();
  public nodes: Set<string> = new Set();

  constructor(public id: number, public color: WireColor) {}

  public resetSignals(): void {
    this.signals = createSignalMap();
  }

  public addTransmittedSignals(source: SignalMap): void {
    addSignals(this.signals, source);
  }
}

/** The same for a wire whichever of its ends is named first. */
function wireKey(aEntity: number, aConn: number, bEntity: number, bConn: number, color: WireColor): string {
  const a = makeNodeKey(aEntity, aConn);
  const b = makeNodeKey(bEntity, bConn);
  return a < b ? `${color}|${a}|${b}` : `${color}|${b}|${a}`;
}

/**
 * Maintains wires and derives circuit networks (connected components per colour).
 * `extraLinks` lets the world inject virtual connections (e.g. radar wireless channels).
 */
export class WireNetworkGraph {
  private wires: Map<string, WireConnection> = new Map();
  /** The wires again by what they join: looking through them all would make loading a board quadratic. */
  private byEnds: Map<string, WireConnection> = new Map();
  private nextWireId = 1;
  private networks: Map<number, CircuitNetwork> = new Map();
  private nodeToNetwork: Map<string, CircuitNetwork> = new Map();
  private dirty = true;
  private nextNetworkId = 1;

  /** Returns groups of node keys (same colour) that must be joined into one network. */
  public extraLinks: () => { color: WireColor; nodes: string[] }[] = () => [];

  public markDirty(): void {
    this.dirty = true;
  }

  public findWire(
    aEntity: number,
    aConn: number,
    bEntity: number,
    bConn: number,
    color: WireColor
  ): WireConnection | undefined {
    return this.byEnds.get(wireKey(aEntity, aConn, bEntity, bConn, color));
  }

  public addWire(
    fromEntityId: number,
    fromConnectorId: number,
    toEntityId: number,
    toConnectorId: number,
    color: WireColor
  ): WireConnection {
    const existing = this.findWire(fromEntityId, fromConnectorId, toEntityId, toConnectorId, color);
    if (existing) return existing;
    const wire: WireConnection = {
      id: `wire_${this.nextWireId++}`,
      fromEntityId,
      fromConnectorId,
      toEntityId,
      toConnectorId,
      color
    };
    this.wires.set(wire.id, wire);
    this.byEnds.set(wireKey(fromEntityId, fromConnectorId, toEntityId, toConnectorId, color), wire);
    this.dirty = true;
    return wire;
  }

  public removeWire(wireId: string): boolean {
    const wire = this.wires.get(wireId);
    if (!wire) return false;
    this.forget(wire);
    return true;
  }

  public removeWiresForEntity(entityId: number): void {
    for (const w of this.wires.values()) {
      if (w.fromEntityId === entityId || w.toEntityId === entityId) this.forget(w);
    }
  }

  private forget(w: WireConnection): void {
    this.wires.delete(w.id);
    this.byEnds.delete(wireKey(w.fromEntityId, w.fromConnectorId, w.toEntityId, w.toConnectorId, w.color));
    this.dirty = true;
  }

  public getAllWires(): WireConnection[] {
    return Array.from(this.wires.values());
  }

  public getWire(id: string): WireConnection | undefined {
    return this.wires.get(id);
  }

  private rebuildNetworks(): void {
    this.networks.clear();
    this.nodeToNetwork.clear();

    const parent = new Map<string, string>();
    const colorOf = new Map<string, WireColor>();
    const find = (x: string): string => {
      let r = x;
      while (parent.get(r) !== r) r = parent.get(r)!;
      let c = x;
      while (parent.get(c) !== r) {
        const n = parent.get(c)!;
        parent.set(c, r);
        c = n;
      }
      return r;
    };
    // Node keys are namespaced by colour so a red and green connector never merge.
    const add = (key: string, color: WireColor) => {
      const k = `${color}|${key}`;
      if (!parent.has(k)) {
        parent.set(k, k);
        colorOf.set(k, color);
      }
      return k;
    };
    const union = (a: string, b: string) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent.set(ra, rb);
    };

    for (const w of this.wires.values()) {
      const a = add(makeNodeKey(w.fromEntityId, w.fromConnectorId), w.color);
      const b = add(makeNodeKey(w.toEntityId, w.toConnectorId), w.color);
      union(a, b);
    }
    for (const link of this.extraLinks()) {
      if (link.nodes.length === 0) continue;
      const first = add(link.nodes[0], link.color);
      for (let i = 1; i < link.nodes.length; i++) union(first, add(link.nodes[i], link.color));
    }

    const rootToNet = new Map<string, CircuitNetwork>();
    for (const k of parent.keys()) {
      const root = find(k);
      let net = rootToNet.get(root);
      if (!net) {
        net = new CircuitNetwork(this.nextNetworkId++, colorOf.get(k)!);
        rootToNet.set(root, net);
        this.networks.set(net.id, net);
      }
      const nodeKey = k.slice(k.indexOf('|') + 1);
      net.nodes.add(nodeKey);
      this.nodeToNetwork.set(nodeKey, net);
    }
    this.dirty = false;
  }

  private ensure(): void {
    if (this.dirty) this.rebuildNetworks();
  }

  public getNetworkForNode(entityId: number, connectorId: number): CircuitNetwork | undefined {
    this.ensure();
    return this.nodeToNetwork.get(makeNodeKey(entityId, connectorId));
  }

  public getAllNetworks(): CircuitNetwork[] {
    this.ensure();
    return Array.from(this.networks.values());
  }

  public resetAllNetworkSignals(): void {
    this.ensure();
    for (const net of this.networks.values()) net.resetSignals();
  }

  public clear(): void {
    this.wires.clear();
    this.byEnds.clear();
    this.networks.clear();
    this.nodeToNetwork.clear();
    this.dirty = true;
  }
}
