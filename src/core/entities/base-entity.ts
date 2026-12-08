import { SignalMap, createSignalMap, cloneSignalMap, mergeSignals } from '../types/signal.js';
import { ConnectorDef, WireConnectorId } from '../graph/connector.js';
import type { LiveEntity, WireLink } from '../live.js';

/** Factorio 2.0 16-way direction: north=0, east=4, south=8, west=12. */
export type Direction = number;
export const DIR_NORTH = 0;
export const DIR_EAST = 4;
export const DIR_SOUTH = 8;
export const DIR_WEST = 12;

export interface NetworkSelection {
  red: boolean;
  green: boolean;
}
export const BOTH_NETWORKS: NetworkSelection = { red: true, green: true };

export function normalizeNetworks(raw: any): NetworkSelection {
  if (!raw) return { red: true, green: true };
  return { red: raw.red !== false, green: raw.green !== false };
}

/** Exports a network selection, omitting it when it is the default (both). */
export function exportNetworks(sel?: NetworkSelection): NetworkSelection | undefined {
  if (!sel || (sel.red && sel.green)) return undefined;
  return { red: sel.red, green: sel.green };
}

export interface SimulationContext {
  tick: number;
  /** Signals on the network attached to the given connector of an entity (empty if unwired). */
  readNetwork(entityId: number, connectorId: number): SignalMap;
  /** Whether a wire is attached to the connector. */
  isWired(entityId: number, connectorId: number): boolean;
  /** Deterministic PRNG in [0,1). */
  random(): number;
}

export type EntityKind =
  | 'constant'
  | 'arithmetic'
  | 'decider'
  | 'selector'
  | 'lamp'
  | 'chest'
  | 'pole'
  | 'display'
  | 'radar'
  | 'generic';

/** A state of an entity that follows the circuit network: lit, enabled, a train limit... */
export interface StatusAspect {
  key: string;
  label: string;
  /** Only ever 0 or 1. */
  digital?: boolean;
}

export interface StatusValue {
  /** What is plotted, compared by breakpoints and recorded. */
  value: number;
  /** What is shown: "on", "red", a panel's message... */
  text: string;
  color?: string;
}

/** The lines of an entity's description under its label. */
export function descriptionBody(e: Pick<BaseEntity, 'customName' | 'notes'>): string {
  const at = e.notes?.indexOf('\n') ?? -1;
  return at >= 0 && e.notes!.slice(0, at) === (e.customName ?? '') ? e.notes!.slice(at + 1) : '';
}

/** The label is the first line of the game's description, the body the rest. */
export function setDescription(e: Pick<BaseEntity, 'customName' | 'notes'>, label: string, body: string): void {
  const first = label.replace(/\n/g, ' ');
  e.customName = first || undefined;
  e.notes = body ? `${first}\n${body}` : undefined;
}

export abstract class BaseEntity {
  public customName?: string;
  /** The whole description when it has more lines than the name: an explanation of the entity. */
  public notes?: string;
  /** Quality of the entity itself; undefined means normal. */
  public quality?: string;
  /** Locked entities (challenge fixtures) cannot be moved, rotated, deleted or reconfigured. */
  public locked = false;
  /** Wire colours the whole entity reads / writes (Factorio 2.1 option); undefined means both. */
  public inputNetworks?: NetworkSelection;
  public outputNetworks?: NetworkSelection;
  /** Live view only: what the real entity puts out, which may differ from this board's settings. */
  public liveOutput?: SignalMap;
  /** Live view only: the entity is not built in the game. */
  public unbuilt?: 'ghost' | 'missing';
  /** Live view only: the game says it has no electricity, or not enough. On the board all is powered. */
  public power?: 'none' | 'low';
  /** Live view only: its wires in the game. */
  public links?: WireLink[];
  /** The train model changes what this entity puts out, so its history is not its configuration. */
  public driven = false;

  /** Outputs currently on the wire, per connector. */
  protected activeOutputs: Map<number, SignalMap> = new Map();
  /** Outputs computed this tick, to be committed for the next tick. */
  protected nextTickOutputs: Map<number, SignalMap> = new Map();

  abstract readonly kind: EntityKind;

  constructor(
    public id: number,
    public name: string,
    /** Entity centre in tile coordinates (Factorio blueprint convention). */
    public position: { x: number; y: number },
    public direction: Direction = 0
  ) {}

  get isCombinator(): boolean {
    return false;
  }

  /** Emits fixed signals regardless of the tick (constant combinators, chests, stand-in readings). */
  get isStaticSource(): boolean {
    return false;
  }

  /** Whether the entity can be rotated (affects footprint / terminals). */
  get rotatable(): boolean {
    return false;
  }

  public getConnectors(): ConnectorDef[] {
    return [
      { connectorId: WireConnectorId.CircuitRed, color: 'red', terminal: 'io', label: 'Red' },
      { connectorId: WireConnectorId.CircuitGreen, color: 'green', terminal: 'io', label: 'Green' }
    ];
  }

  /** Connector ids whose networks feed this entity's input. */
  public inputConnectorIds(): { red: number; green: number } {
    return { red: WireConnectorId.CircuitRed, green: WireConnectorId.CircuitGreen };
  }

  public readInputs(ctx: SimulationContext): { red: SignalMap; green: SignalMap } {
    const ids = this.inputConnectorIds();
    const sel = this.inputNetworks ?? BOTH_NETWORKS;
    return { red: sel.red ? ctx.readNetwork(this.id, ids.red) : {}, green: sel.green ? ctx.readNetwork(this.id, ids.green) : {} };
  }

  /** Puts the same signals on both wires of a single-terminal source, as far as it writes to them. */
  protected writeSource(signals: SignalMap): void {
    const sel = this.outputNetworks ?? BOTH_NETWORKS;
    this.activeOutputs.set(WireConnectorId.CircuitRed, sel.red ? signals : {});
    this.activeOutputs.set(WireConnectorId.CircuitGreen, sel.green ? signals : {});
  }

  public readMerged(ctx: SimulationContext, sel: NetworkSelection = BOTH_NETWORKS): SignalMap {
    const { red, green } = this.readInputs(ctx);
    return mergeSignals(sel.red ? red : undefined, sel.green ? green : undefined);
  }

  /** Phase 2: compute next-tick outputs from current network values. */
  public evaluate(_ctx: SimulationContext): void {}

  /** Phase 3: react to the networks the combinators just read (lamp on/off, shown message). */
  public updateSink(_ctx: SimulationContext): void {}

  /** After the tick: refresh what follows the new network values at once (lamp colour...). */
  public updateView(_ctx: SimulationContext): void {}

  /** Live view: take over what the real entity shows (networks are already in place). */
  public showLive(_sample: LiveEntity, _ctx: SimulationContext): void {}

  /** The signals this entity itself puts out, as shown on the board and in the inspector. */
  public ownSignals(): SignalMap {
    return createSignalMap();
  }

  /** Phase 4: commit computed outputs (1-tick combinator delay). */
  public commitOutputs(): void {
    this.activeOutputs = new Map();
    for (const [connId, map] of this.nextTickOutputs) this.activeOutputs.set(connId, cloneSignalMap(map));
  }

  public getActiveOutputSignals(connectorId: number): SignalMap {
    return this.activeOutputs.get(connectorId) ?? createSignalMap();
  }

  public getAllActiveOutputs(): { connectorId: number; signals: SignalMap }[] {
    return Array.from(this.activeOutputs, ([connectorId, signals]) => ({ connectorId, signals }));
  }

  public setActiveOutputs(outputs: Map<number, SignalMap>): void {
    this.activeOutputs = new Map();
    for (const [k, v] of outputs) this.activeOutputs.set(k, cloneSignalMap(v));
  }

  /** Clears all transient simulation state (outputs, latches...). Configuration is kept. */
  public resetSimulationState(): void {
    this.activeOutputs = new Map();
    this.nextTickOutputs = new Map();
    this.liveOutput = undefined;
    this.unbuilt = undefined;
    this.power = undefined;
    this.links = undefined;
  }

  /** Called after the entity's settings may have changed (any edit of the board), to drop what it worked out from them. */
  public settingsChanged(): void {}

  /** Extra per-entity simulation state for time travel (e.g. selector random state). */
  public saveState(): unknown {
    return undefined;
  }
  public loadState(_state: unknown): void {}

  /** The states of the entity that follow the circuit network, as the analyzer can plot them. */
  public statusAspects(): StatusAspect[] {
    return [];
  }
  /** One of those states as `saveState` recorded it; undefined when there is nothing recorded. */
  public statusFrom(_state: unknown, _key: string): StatusValue | undefined {
    return undefined;
  }
  /** One of those states now. */
  public currentStatus(key: string): StatusValue | undefined {
    return this.statusFrom(this.saveState(), key);
  }

  /** Human readable one-line summary of the configuration (alt-mode). */
  public summary(): string {
    return '';
  }

  /** Emit outputs on both output connectors (combinators) */
  protected setOutputsBoth(map: SignalMap, redId: number, greenId: number): void {
    this.nextTickOutputs.set(redId, map);
    this.nextTickOutputs.set(greenId, map);
  }
}

/** Common base for 1x2 combinators with separate input/output terminals. */
export abstract class CombinatorBase extends BaseEntity {
  get isCombinator(): boolean {
    return true;
  }
  get rotatable(): boolean {
    return true;
  }

  public getConnectors(): ConnectorDef[] {
    return [
      { connectorId: WireConnectorId.CombinatorInputRed, color: 'red', terminal: 'input', label: 'Input red' },
      { connectorId: WireConnectorId.CombinatorInputGreen, color: 'green', terminal: 'input', label: 'Input green' },
      { connectorId: WireConnectorId.CombinatorOutputRed, color: 'red', terminal: 'output', label: 'Output red' },
      { connectorId: WireConnectorId.CombinatorOutputGreen, color: 'green', terminal: 'output', label: 'Output green' }
    ];
  }

  public inputConnectorIds(): { red: number; green: number } {
    return { red: WireConnectorId.CombinatorInputRed, green: WireConnectorId.CombinatorInputGreen };
  }

  protected emit(map: SignalMap): void {
    this.setOutputsBoth(map, WireConnectorId.CombinatorOutputRed, WireConnectorId.CombinatorOutputGreen);
  }

  public showLive(sample: LiveEntity): void {
    this.activeOutputs = new Map();
    this.setOutputsBoth(sample.output ?? {}, WireConnectorId.CombinatorOutputRed, WireConnectorId.CombinatorOutputGreen);
    this.commitOutputs();
  }

  public ownSignals(): SignalMap {
    return this.currentOutput();
  }

  /** What the combinator is currently outputting (same on both output wires). */
  public currentOutput(): SignalMap {
    return this.getActiveOutputSignals(WireConnectorId.CombinatorOutputRed);
  }
}

/** Short label for a signal used in summaries. */
export function sigLabel(s?: { name: string; quality?: string }): string {
  if (!s) return '∅';
  let n = s.name.replace(/^signal-/, '');
  if (n === 'each') n = 'EACH';
  else if (n === 'anything') n = 'ANY';
  else if (n === 'everything') n = 'ALL';
  return s.quality ? `${n}(${s.quality})` : n;
}
