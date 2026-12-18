import { BaseEntity, Direction, StatusAspect, StatusValue } from './base-entity.js';
import { ConnectorDef, WireConnectorId } from '../graph/connector.js';
import { catalogEntry, controlsFor, enableBehavior } from '../entity-catalog.js';
import { SimulationContext } from './base-entity.js';
import { SignalID, SignalMap, createSignalMap, addKey, addSignals, signalKey, getSignal } from '../types/signal.js';
import type { LiveEntity } from '../live.js';
import { CircuitCondition, evaluateCircuitCondition } from '../math/conditions.js';

export const POLE_NAMES = ['small-electric-pole', 'medium-electric-pole', 'big-electric-pole', 'substation'];

/** Electric poles: pure wire junctions (no signals of their own). */
export class PowerPole extends BaseEntity {
  readonly kind = 'pole' as const;
  constructor(id: number, position: { x: number; y: number }, direction: Direction = 0, name = 'medium-electric-pole') {
    super(id, name, position, direction);
  }
}

/**
 * Radar: in Factorio 2.0 (FFF #402) every radar on a surface shares one red and one green
 * channel, so all radars behave as if wired together.
 */
export class Radar extends BaseEntity {
  readonly kind = 'radar' as const;
  constructor(id: number, position: { x: number; y: number }, direction: Direction = 0, name = 'radar') {
    super(id, name, position, direction);
  }
  public summary(): string {
    return 'wireless';
  }
}

/**
 * Any other blueprint entity (inserters, belts, train stops, machines...). Its physical behaviour is
 * not simulated, but its circuit interface is: the enable/close/open condition is evaluated against
 * the network, "set" controls (train limit, stack size...) read their signal, and values the real
 * entity would report (hand contents, train contents...) can be given as editable stand-ins that
 * drive the wires like a constant combinator.
 */
export class GenericEntity extends BaseEntity {
  readonly kind = 'generic' as const;
  /** Raw blueprint fields preserved for export. */
  public raw: Record<string, any> = {};

  /** Whether the circuit condition is used (circuit_enabled / close / open). */
  public useCondition = false;
  public condition: CircuitCondition = { first_signal: undefined, comparator: '>', constant: 0 };
  /** Signals of the "set from circuit" controls, by control_behavior field. */
  public controlSignals: Record<string, SignalID | undefined> = {};
  public controlFlags: Record<string, boolean> = {};
  /** Stand-in values the entity reports onto the wires. */
  public readings: { signal: SignalID; count: number }[] = [];

  /** What the train model has a train stop report: contents and ID of the train, trains count. */
  public trainSignals: SignalMap = {};

  /** Evaluated every tick: is the condition currently true (always true when unused / unwired). */
  public conditionMet = true;
  /** Current value of each active control, by field. */
  public controlValues: Record<string, number> = {};

  /**
   * Built like a combinator: an input side and an output side, each with a red and a green pin. Set
   * for entities of mods whose prototype is a combinator and that a plugin or placeholder stands for.
   */
  public combinatorLike = false;

  constructor(id: number, name: string, position: { x: number; y: number }, direction: Direction = 0) {
    super(id, name, position, direction);
    this.useCondition = !!enableBehavior(name)?.onByDefault;
  }
  get rotatable(): boolean {
    return this.combinatorLike || !!catalogEntry(this.name)?.rotatable;
  }
  get isCombinator(): boolean {
    return this.combinatorLike;
  }
  public getConnectors(): ConnectorDef[] {
    if (!this.combinatorLike) return super.getConnectors();
    return [
      { connectorId: WireConnectorId.CombinatorInputRed, color: 'red', terminal: 'input', label: 'Input red' },
      { connectorId: WireConnectorId.CombinatorInputGreen, color: 'green', terminal: 'input', label: 'Input green' },
      { connectorId: WireConnectorId.CombinatorOutputRed, color: 'red', terminal: 'output', label: 'Output red' },
      { connectorId: WireConnectorId.CombinatorOutputGreen, color: 'green', terminal: 'output', label: 'Output green' }
    ];
  }
  public inputConnectorIds(): { red: number; green: number } {
    return this.combinatorLike ? { red: WireConnectorId.CombinatorInputRed, green: WireConnectorId.CombinatorInputGreen } : super.inputConnectorIds();
  }
  /** Puts signals on the entity's output wires: both of a combinator's, or the single pair of anything else. */
  protected writeOutputs(signals: SignalMap): void {
    if (!this.combinatorLike) return this.writeSource(signals);
    const sel = this.outputNetworks ?? { red: true, green: true };
    this.activeOutputs = new Map([
      [WireConnectorId.CombinatorOutputRed, sel.red ? signals : {}],
      [WireConnectorId.CombinatorOutputGreen, sel.green ? signals : {}]
    ]);
  }
  get isStaticSource(): boolean {
    return this.readings.length > 0 || this.driven;
  }

  public getEmittedSignals(): SignalMap {
    const map = createSignalMap();
    for (const r of this.readings) if (r.signal && r.count !== 0) addKey(map, signalKey(r.signal), r.count);
    addSignals(map, this.trainSignals);
    return map;
  }

  public commitOutputs(): void {
    this.writeOutputs(this.getEmittedSignals());
  }

  public updateSink(ctx: SimulationContext): void {
    const ids = this.inputConnectorIds();
    const wired = ctx.isWired(this.id, ids.red) || ctx.isWired(this.id, ids.green);
    const inputs = this.readMerged(ctx);
    this.conditionMet = !this.useCondition || !wired ? true : evaluateCircuitCondition(this.condition, inputs);
    this.controlValues = {};
    for (const c of controlsFor(this.name)) {
      const sig = this.controlSignals[c.field];
      if (this.controlFlags[c.field] && sig) this.controlValues[c.field] = getSignal(inputs, sig);
    }
  }

  public showLive(sample: LiveEntity, ctx: SimulationContext): void {
    this.updateSink(ctx); // control values come from the live networks
    if (this.useCondition && sample.disabled !== undefined) this.conditionMet = !sample.disabled;
    if (sample.unbuilt) this.conditionMet = false;
  }

  public saveState(): unknown {
    return { c: this.conditionMet, v: { ...this.controlValues } };
  }
  public loadState(s: any): void {
    if (!s) return;
    this.conditionMet = s.c;
    this.controlValues = { ...s.v };
  }

  public statusAspects(): StatusAspect[] {
    const out: StatusAspect[] = [];
    const eb = enableBehavior(this.name);
    if (eb && this.useCondition) out.push({ key: 'enabled', label: eb.label, digital: true });
    for (const c of controlsFor(this.name)) if (this.controlFlags[c.field]) out.push({ key: c.field, label: c.label });
    return out;
  }
  public statusFrom(state: any, key: string): StatusValue | undefined {
    if (!state) return undefined;
    if (key === 'enabled') return { value: state.c ? 1 : 0, text: state.c ? 'yes' : 'no' };
    if (!controlsFor(this.name).some((c) => c.field === key)) return undefined;
    const v: number | undefined = state.v?.[key];
    return { value: v ?? 0, text: v === undefined ? '—' : String(v) };
  }

  public resetSimulationState(): void {
    super.resetSimulationState();
    this.conditionMet = true;
    this.controlValues = {};
    this.trainSignals = {};
    if (this.isStaticSource) this.commitOutputs();
  }

  public summary(): string {
    const eb = enableBehavior(this.name);
    const parts: string[] = [];
    if (eb && this.useCondition) parts.push(`${eb.label}: ${this.conditionMet ? 'yes' : 'no'}`);
    for (const c of controlsFor(this.name)) {
      if (c.field in this.controlValues) parts.push(`${c.label} ${this.controlValues[c.field]}`);
    }
    return parts.join(' · ');
  }
}
