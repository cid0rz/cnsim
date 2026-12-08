import { BaseEntity, SimulationContext, StatusValue } from '../entities/base-entity.js';
import { StorageChest } from '../entities/storage-chest.js';
import { Radar } from '../entities/passive.js';
import { WireNetworkGraph, WireConnection, makeNodeKey, parseNodeKey } from '../graph/wire-network.js';
import { WireColor, connectorColor } from '../graph/connector.js';
import { decodeBlueprintString, encodeBlueprintString, extractBlueprints } from '../blueprint/decoder.js';
import { checkParts } from '../unpack.js';
import { BlueprintData, importBlueprint, exportBlueprint, ExportOptions } from '../blueprint/serialize.js';
import { SignalID, SignalMap, createSignalMap, cloneSignalMap, getSignal, addSignals, normalizeSignal } from '../types/signal.js';
import { Comparator, evaluateComparator } from '../math/conditions.js';
import { TestBench, createBench, activeCase, injectedAt, injectionsDiffer } from './test-bench.js';
import type { Script } from './script.js';
import { ChallengeDef, readChallenge } from '../challenge-format.js';
import type { LiveFrame, LiveTrain } from '../live.js';
import { TrainSystem, TrainSnapshot, DEFAULT_TRAIN_SETTINGS, railDataOf, renumberRailData, carPosition } from '../trains/train-system.js';
import { InserterSystem, InserterSnapshot } from '../trains/inserters.js';

/** Everything needed to restore the simulation to a given tick (configuration excluded). */
export interface WorldSnapshot {
  tick: number;
  rng: number;
  outputs: Map<number, Map<number, SignalMap>>;
  states: Map<number, unknown>;
  /** Network values reported by the game (live view): they cannot be recomputed from outputs. */
  networks?: Map<string, SignalMap>;
  /** Where the simulated trains were and what they held. */
  trains?: TrainSnapshot;
  /** When the inserters that were swinging deliver. */
  inserters?: InserterSnapshot;
}

export interface Breakpoint {
  id: string;
  entityId: number;
  connectorId: number;
  /** The signal watched; unused for a status breakpoint. */
  signal?: SignalID;
  comparator: Comparator;
  value: number;
  enabled: boolean;
  /** 'network' (default): value on the wire; 'output': the entity's own output; 'status': a state. */
  mode?: 'network' | 'output' | 'status';
  /** For mode 'status': which state of the entity (BaseEntity.statusAspects). */
  status?: string;
  /** The name the watched trace was given, used instead of the signal's. */
  name?: string;
}

export interface StepResult {
  breakpoint?: Breakpoint;
}

/**
 * The simulation world: entities, wires and the deterministic tick pipeline.
 *
 * One tick:
 *   1. networks hold the outputs committed last tick (+ live sources)
 *   2. every combinator reads its input networks and computes its next output
 *   3. sinks (lamps, displays, enable conditions) react to those same networks, so what they
 *      show is always one tick behind the wire, as in the game; then the trains move on
 *   4. outputs are committed (=> the 1-tick combinator delay) and the networks re-summed
 *   5. a snapshot is pushed to the history ring buffer; breakpoints are checked
 */
export class SimulationWorld {
  public entities: Map<number, BaseEntity> = new Map();
  public wireGraph = new WireNetworkGraph();
  public currentTick = 0;
  public breakpoints: Breakpoint[] = [];
  public maxHistoryLength = 3600;
  /** Programmable stimuli and checks (simulator-only, saved with the board). */
  public bench: TestBench = createBench();
  /** Trains following the schedules of the loaded blueprint. */
  public readonly trains = new TrainSystem(this);
  public readonly inserters = new InserterSystem(this, carPosition);

  private nextEntityId = 1;
  private history: WorldSnapshot[] = [];
  private rngState = 0x2f6b1d3;
  /** Incremented on any structural/config change; lets the UI cache derived data. */
  public revision = 0;
  /** Id of the challenge level this board was set up for, saved with the board. */
  public challenge?: string;
  /** The challenge itself when someone made it, saved with the board so it can be solved anywhere. */
  public challengeDef?: ChallengeDef;
  /** A run being shown on the board (see `Script`). */
  public script?: Script;
  /** Showing the running game instead of simulating; any edit or reset ends it. */
  public live = false;
  /** Live view: the value the game reports on each connector of this board. */
  private liveValues?: Map<string, SignalMap>;
  /** Live view: the game's trains, at board positions. Undefined when the mod does not report them. */
  public liveTrains?: LiveTrain[];
  /** Told about every tick as it is computed or shown live (not about replays after undo). */
  public onSample?: (snapshot: WorldSnapshot) => void;
  /** `revision` when the newest snapshot was taken. */
  private recordedRevision = 0;

  constructor() {
    this.wireGraph.extraLinks = () => [...this.radarLinks(), ...this.stimulusLinks()];
    this.recordSnapshot();
  }

  // ------------------------------------------------------------------ entities & wires

  public clear(): void {
    this.script = undefined;
    this.challenge = undefined;
    this.challengeDef = undefined;
    this.bench = createBench();
    this.entities.clear();
    this.wireGraph.clear();
    this.nextEntityId = 1;
    this.trains.data = {};
    this.trains.settings = { ...DEFAULT_TRAIN_SETTINGS };
    this.resetSimulation();
  }

  public getNextEntityId(): number {
    return this.nextEntityId++;
  }

  public addEntity(entity: BaseEntity): void {
    this.entities.set(entity.id, entity);
    if (entity.id >= this.nextEntityId) this.nextEntityId = entity.id + 1;
    if (entity instanceof Radar) this.wireGraph.markDirty();
    this.touch();
  }

  public removeEntity(id: number): boolean {
    this.wireGraph.removeWiresForEntity(id);
    for (const tc of this.bench.cases) {
      tc.stimuli = tc.stimuli.filter((st) => st.target.entityId !== id);
      tc.checks = tc.checks.filter((c) => c.target.entityId !== id);
    }
    const removed = this.entities.delete(id);
    this.wireGraph.markDirty();
    this.touch();
    return removed;
  }

  public getEntity(id: number): BaseEntity | undefined {
    return this.entities.get(id);
  }

  public addWire(fromEntityId: number, fromConnectorId: number, toEntityId: number, toConnectorId: number, color?: WireColor): WireConnection | undefined {
    const c = color ?? connectorColor(fromConnectorId);
    if (!c || connectorColor(fromConnectorId) !== c || connectorColor(toConnectorId) !== c) return undefined;
    if (fromEntityId === toEntityId && fromConnectorId === toConnectorId) return undefined;
    const w = this.wireGraph.addWire(fromEntityId, fromConnectorId, toEntityId, toConnectorId, c);
    this.touch();
    return w;
  }

  public removeWire(wireId: string): boolean {
    const removed = this.wireGraph.removeWire(wireId);
    this.touch();
    return removed;
  }

  public getAllWires(): WireConnection[] {
    return this.wireGraph.getAllWires();
  }

  /** Call after editing entity configuration so sources and sinks refresh immediately. */
  public touch(): void {
    if (this.live) this.resetSimulation();
    this.revision++;
    this.wireGraph.markDirty();
    for (const e of this.entities.values()) e.settingsChanged();
    this.trains.sync();
    this.inserters.bind();
    this.markDriven();
    for (const e of this.entities.values()) if (e.isStaticSource) e.commitOutputs();
    this.aggregateWireNetworks();
    this.refreshSinks();
    this.updateViews();
  }

  private radarLinks(): { color: WireColor; nodes: string[] }[] {
    const radars = Array.from(this.entities.values()).filter((e) => e instanceof Radar);
    if (radars.length < 2) return [];
    return [
      { color: 'red', nodes: radars.map((r) => makeNodeKey(r.id, 1)) },
      { color: 'green', nodes: radars.map((r) => makeNodeKey(r.id, 2)) }
    ];
  }

  /** The test case whose stimuli are applied to the live simulation, if any. */
  public liveCase() {
    if (this.script) return this.script.testCase;
    return this.bench.live ? activeCase(this.bench) : undefined;
  }

  /** Shows a run on the board from tick 0. */
  public startScript(script: Script): void {
    this.script?.drive?.restore(this);
    this.script = script;
    this.wireGraph.markDirty();
    this.resetSimulation();
  }

  /** Ends the run being shown, keeping the tick; the fixtures get their own settings back. */
  public endScript(): void {
    if (!this.script) return;
    this.script.drive?.restore(this);
    for (const id of this.script.drive?.ids ?? []) {
      const e = this.entities.get(id);
      if (e) e.driven = false;
    }
    this.script = undefined;
    this.touch();
  }

  private markDriven(): void {
    for (const id of this.script?.drive?.ids ?? []) {
      const e = this.entities.get(id);
      if (e) e.driven = true;
    }
  }

  /** Sets the fixtures of a run for a tick, outside the history of edits. */
  private drive(tick: number, reached: boolean): void {
    const drive = this.script?.drive;
    if (!drive) return;
    drive.apply(this, tick, reached);
    this.markDriven();
    for (const id of drive.ids) this.entities.get(id)?.commitOutputs();
  }

  /** Stimulus targets get a network even when no wire is attached. */
  private stimulusLinks(): { color: WireColor; nodes: string[] }[] {
    const tc = this.liveCase();
    if (!tc) return [];
    return tc.stimuli
      .filter((st) => st.enabled && this.entities.has(st.target.entityId) && connectorColor(st.target.connectorId))
      .map((st) => ({ color: connectorColor(st.target.connectorId)!, nodes: [makeNodeKey(st.target.entityId, st.target.connectorId)] }));
  }

  /** Signals injected by the live test case at a tick, keyed by node. */
  public injections(tick = this.currentTick): Map<string, SignalMap> {
    return injectedAt(this.liveCase(), tick);
  }

  // ------------------------------------------------------------------ networks

  public aggregateWireNetworks(): void {
    this.wireGraph.resetAllNetworkSignals();
    for (const entity of this.entities.values()) {
      for (const out of entity.getAllActiveOutputs()) {
        const net = this.wireGraph.getNetworkForNode(entity.id, out.connectorId);
        if (net) net.addTransmittedSignals(out.signals);
      }
    }
    for (const [nodeKey, sig] of this.injections()) {
      const { entityId, connectorId } = parseNodeKey(nodeKey);
      this.wireGraph.getNetworkForNode(entityId, connectorId)?.addTransmittedSignals(sig);
    }
  }

  /** Signals on the network attached to a connector (empty map if unwired). */
  public getNetworkSignals(entityId: number, connectorId: number): SignalMap {
    // in the game, parts of a network may still be apart (ghosts), so each connector has its own value
    const reported = this.live ? this.liveValues?.get(makeNodeKey(entityId, connectorId)) : undefined;
    if (reported) return reported;
    return this.wireGraph.getNetworkForNode(entityId, connectorId)?.signals ?? EMPTY;
  }

  /** @deprecated alias kept for older callers */
  public getSignalsOnPin(entityId: number, connectorId: number): SignalMap {
    return this.getNetworkSignals(entityId, connectorId);
  }

  /** Signals an entity reads on its input (red + green, or only the colours it is set to read). */
  public getEntityInput(entityId: number): SignalMap {
    const e = this.entities.get(entityId);
    if (!e) return createSignalMap();
    const { red, green } = e.readInputs(this.makeContext());
    const m = createSignalMap();
    addSignals(m, red);
    addSignals(m, green);
    return m;
  }

  private makeContext(): SimulationContext {
    return {
      tick: this.currentTick,
      readNetwork: (id, conn) => this.getNetworkSignals(id, conn),
      isWired: (id, conn) => this.wireGraph.getNetworkForNode(id, conn) !== undefined,
      random: () => this.nextRandom()
    };
  }

  private nextRandom(): number {
    // mulberry32
    let t = (this.rngState = (this.rngState + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private updateSinks(ctx: SimulationContext): void {
    for (const e of this.entities.values()) e.updateSink(ctx);
  }

  /** What follows the current network without delay (lamp colours, values shown on panels). */
  private updateViews(): void {
    const ctx = this.makeContext();
    for (const e of this.entities.values()) e.updateView(ctx);
  }

  /**
   * Re-evaluates sinks outside a tick (edit, reset, step back) against the networks of the previous
   * tick; before the first tick those are empty. If that tick has left the history, the sinks keep
   * their saved state.
   */
  private refreshSinks(): void {
    const previous = this.history.filter((s) => s.tick === this.currentTick - 1).pop();
    if (this.currentTick > 0 && !previous) return;
    this.updateSinks({
      ...this.makeContext(),
      readNetwork: (id, conn) => (previous ? this.recordedNetwork(previous, id, conn) : EMPTY)
    });
  }

  /** The value a network had when a snapshot was taken (current wiring). */
  public recordedNetwork(snapshot: WorldSnapshot, entityId: number, connectorId: number): SignalMap {
    const net = this.wireGraph.getNetworkForNode(entityId, connectorId);
    if (!net) return EMPTY;
    const m = createSignalMap();
    const injected = this.injections(snapshot.tick);
    for (const nodeKey of net.nodes) {
      const node = parseNodeKey(nodeKey);
      const output = snapshot.outputs.get(node.entityId)?.get(node.connectorId);
      if (output) addSignals(m, output);
      const injection = injected.get(nodeKey);
      if (injection) addSignals(m, injection);
    }
    return m;
  }

  // ------------------------------------------------------------------ simulation

  public step(): StepResult {
    if (this.live) return {};
    const edited = this.revision !== this.recordedRevision;
    // what the run sets at this tick acts from the next one on: the board at this tick keeps what led to it
    if (!edited) this.drive(this.currentTick, true);
    this.aggregateWireNetworks();
    // edits made since this tick was recorded are what the circuit sees now: keep history truthful
    if (edited) {
      if (this.history[this.history.length - 1]?.tick === this.currentTick) this.history.pop();
      this.recordSnapshot();
      this.emitSample();
      this.drive(this.currentTick, true);
      this.aggregateWireNetworks();
    }
    const ctx = this.makeContext();
    for (const e of this.entities.values()) e.evaluate(ctx);
    this.updateSinks(ctx);
    this.trains.step(ctx);
    this.inserters.step(ctx.tick);
    for (const e of this.entities.values()) e.commitOutputs();
    this.currentTick++;
    this.aggregateWireNetworks();
    this.updateViews();
    this.recordSnapshot();
    this.emitSample();
    const bp = this.checkBreakpoints();
    return bp ? { breakpoint: bp } : {};
  }

  /** Runs up to `n` ticks, stopping early on a breakpoint. */
  public run(n: number): StepResult {
    for (let i = 0; i < n; i++) {
      const r = this.step();
      if (r.breakpoint) return r;
    }
    return {};
  }

  public canStepBackward(): boolean {
    return this.history.length > 1;
  }

  public stepBackward(): boolean {
    if (this.live || this.history.length <= 1) return false;
    this.history.pop();
    this.restoreSnapshot(this.history[this.history.length - 1]);
    return true;
  }

  /** Resets transient state (outputs, latches, tick counter) but keeps the circuit. */
  public resetSimulation(): void {
    this.live = false;
    this.liveValues = undefined;
    this.liveTrains = undefined;
    this.currentTick = 0;
    this.rngState = 0x2f6b1d3;
    for (const e of this.entities.values()) e.resetSimulationState();
    this.history = [];
    this.wireGraph.markDirty();
    this.trains.reset();
    this.inserters.reset();
    this.markDriven();
    this.drive(0, false);
    for (const e of this.entities.values()) if (e.isStaticSource) e.commitOutputs();
    this.aggregateWireNetworks();
    this.refreshSinks();
    this.updateViews();
    this.revision++;
    this.recordSnapshot();
  }

  private emitSample(): void {
    this.onSample?.(this.history[this.history.length - 1]);
  }

  private recordSnapshot(): void {
    const outputs = new Map<number, Map<number, SignalMap>>();
    const states = new Map<number, unknown>();
    for (const [id, e] of this.entities) {
      const m = new Map<number, SignalMap>();
      for (const o of e.getAllActiveOutputs()) if (Object.keys(o.signals).length) m.set(o.connectorId, o.signals);
      if (m.size) outputs.set(id, m);
      const s = e.saveState();
      if (s !== undefined) states.set(id, s);
    }
    this.recordedRevision = this.revision;
    this.history.push({ tick: this.currentTick, rng: this.rngState, outputs, states, trains: this.trains.snapshot(), inserters: this.inserters.snapshot() });
    if (this.history.length > this.maxHistoryLength) this.history.shift();
  }

  private restoreSnapshot(s: WorldSnapshot): void {
    this.currentTick = s.tick;
    this.rngState = s.rng;
    this.trains.restore(s.trains);
    this.inserters.restore(s.inserters);
    this.drive(s.tick, false);
    for (const [id, e] of this.entities) {
      e.setActiveOutputs(s.outputs.get(id) ?? new Map());
      if (s.states.has(id)) e.loadState(s.states.get(id));
      // a driven fixture keeps what it put out then, which its settings may not say
      if (e.isStaticSource && !this.script?.drive?.ids.includes(id)) e.commitOutputs();
    }
    this.aggregateWireNetworks();
    this.refreshSinks();
    this.updateViews();
  }

  public getHistory(): readonly WorldSnapshot[] {
    return this.history;
  }

  /**
   * Value of a signal on the network attached to a connector at a past snapshot,
   * using the *current* wiring (history stores outputs, not topology).
   */
  public sampleNetwork(snapshot: WorldSnapshot, entityId: number, connectorId: number): SignalMap {
    const net = this.wireGraph.getNetworkForNode(entityId, connectorId);
    const m = createSignalMap();
    if (!net) return m;
    if (snapshot.networks) {
      const own = snapshot.networks.get(makeNodeKey(entityId, connectorId));
      if (own) return own;
      const reported = Array.from(net.nodes, (node) => snapshot.networks!.get(node)).find((v) => v !== undefined);
      return reported ?? m;
    }
    for (const nodeKey of net.nodes) {
      const { entityId: eid, connectorId: cid } = parseNodeKey(nodeKey);
      const e = this.entities.get(eid);
      // live sources reflect their current configuration
      const sig = e && e.isStaticSource && !e.driven ? e.getActiveOutputSignals(cid) : snapshot.outputs.get(eid)?.get(cid);
      if (sig) addSignals(m, sig);
    }
    const inj = this.injections(snapshot.tick);
    for (const nodeKey of net.nodes) {
      const sig = inj.get(nodeKey);
      if (sig) addSignals(m, sig);
    }
    return m;
  }

  /** An entity's own output at a past snapshot. */
  public sampleOutput(snapshot: WorldSnapshot, entityId: number, connectorId: number): SignalMap {
    const e = this.entities.get(entityId);
    if (e && e.isStaticSource && !e.driven && !snapshot.networks) return e.getActiveOutputSignals(connectorId);
    return snapshot.outputs.get(entityId)?.get(connectorId) ?? EMPTY;
  }

  /** A state of an entity (lit, enabled...) at a past snapshot. */
  public sampleStatus(snapshot: WorldSnapshot, entityId: number, key: string): StatusValue | undefined {
    return this.entities.get(entityId)?.statusFrom(snapshot.states.get(entityId), key);
  }

  // ------------------------------------------------------------------ live view of the game

  /**
   * Shows one tick of the real game on this board, whose entity ids must be those of the captured
   * blueprint. The first frame starts the live view; probes, history and breakpoints work on it.
   */
  public applyLiveFrame(frame: LiveFrame): StepResult {
    if (!this.live) {
      this.resetSimulation();
      this.live = true;
      this.history = [];
    }
    const last = this.history[this.history.length - 1];
    if (last && frame.tick < last.tick) this.history = []; // the game loaded an earlier save
    else if (last && frame.tick === last.tick) this.history.pop();
    this.currentTick = frame.tick;
    this.wireGraph.resetAllNetworkSignals();
    const networks = new Map<string, SignalMap>();
    for (const sample of frame.entities) {
      const entity = this.entities.get(sample.id);
      if (!entity) continue;
      // every connector gets a value: nothing where the game has no wire (or no entity) yet
      for (const connector of entity.getConnectors()) {
        const signals = sample.connectors.get(connector.connectorId);
        networks.set(makeNodeKey(sample.id, connector.connectorId), signals ?? EMPTY);
        const net = signals && this.wireGraph.getNetworkForNode(sample.id, connector.connectorId);
        if (net) net.signals = signals!;
      }
    }
    this.liveValues = networks;
    const anchor = frame.trains && this.entities.get(frame.trains.anchor);
    this.liveTrains =
      anchor &&
      frame.trains!.list.map((t) => ({ ...t, cars: t.cars.map((c) => ({ ...c, x: c.x + anchor.position.x, y: c.y + anchor.position.y })) }));
    const ctx = this.makeContext();
    for (const sample of frame.entities) {
      const entity = this.entities.get(sample.id);
      if (!entity) continue;
      entity.unbuilt = sample.unbuilt;
      entity.power = sample.power;
      entity.links = sample.links;
      entity.liveOutput = sample.unbuilt ? EMPTY : sample.output;
      if (entity.isStaticSource && entity.liveOutput) {
        entity.setActiveOutputs(new Map(entity.getConnectors().map((c) => [c.connectorId, entity.liveOutput!])));
      }
      entity.showLive(sample, ctx);
    }
    this.recordSnapshot();
    this.history[this.history.length - 1].networks = networks;
    this.emitSample();
    const breakpoint = this.checkBreakpoints();
    return breakpoint ? { breakpoint } : {};
  }

  /**
   * Whether a wire of the board is not there in the watched game: an end was removed, or the wire
   * itself. Ghosts keep their planned wires, and mods that do not report wires say nothing.
   */
  public isWireRemoved(wire: WireConnection): boolean {
    if (!this.live) return false;
    const from = this.entities.get(wire.fromEntityId);
    const to = this.entities.get(wire.toEntityId);
    if (!from || !to) return false;
    if (from.unbuilt === 'missing' || to.unbuilt === 'missing') return true;
    if (from.unbuilt || to.unbuilt) return false;
    const lacks = (links: typeof from.links, own: number, other: number, theirs: number) =>
      !!links && !links.some((l) => l.from === own && l.to === other && l.toConnector === theirs);
    return (
      lacks(from.links, wire.fromConnectorId, to.id, wire.toConnectorId) ||
      lacks(to.links, wire.toConnectorId, from.id, wire.fromConnectorId)
    );
  }

  // ------------------------------------------------------------------ breakpoints

  private checkBreakpoints(): Breakpoint | undefined {
    for (const bp of this.breakpoints) {
      if (!bp.enabled) continue;
      const v = this.watchedValue(bp);
      if (v !== undefined && evaluateComparator(v, bp.comparator, bp.value)) return bp;
    }
    return undefined;
  }

  private watchedValue(bp: Breakpoint): number | undefined {
    if (bp.mode === 'status') return this.entities.get(bp.entityId)?.currentStatus(bp.status ?? '')?.value;
    if (!bp.signal) return undefined;
    const src =
      bp.mode === 'output'
        ? this.entities.get(bp.entityId)?.getActiveOutputSignals(bp.connectorId) ?? EMPTY
        : this.getNetworkSignals(bp.entityId, bp.connectorId);
    return getSignal(src, bp.signal);
  }

  /** The condition of a breakpoint in words. */
  public describeBreakpoint(bp: Breakpoint): string {
    let what = bp.name ?? bp.signal?.name ?? '';
    if (bp.mode === 'status' && !bp.name) {
      const label = this.entities.get(bp.entityId)?.statusAspects().find((a) => a.key === bp.status)?.label ?? bp.status;
      what = `${label} of #${bp.entityId}`;
    }
    return `${what} ${bp.comparator} ${bp.value}`;
  }

  // ------------------------------------------------------------------ blueprints

  /** Replaces the world with a blueprint (string or JSON). Returns import warnings. */
  public loadBlueprint(blueprintStr: string, index = 0): string[] {
    const choices = extractBlueprints(decodeBlueprintString(blueprintStr));
    if (choices.length === 0) throw new Error('No blueprint found in the string.');
    const choice = choices[Math.min(index, choices.length - 1)];
    checkParts(choice.data, 'blueprint');
    const warnings = this.loadBlueprintData(choice.data);
    this.bench = createBench();
    this.resetSimulation();
    const unknown = this.trains.unsupported();
    if (unknown.length) warnings.push(`Train conditions that are never met here: ${unknown.join(', ')}.`);
    if (choices.length > 1) warnings.unshift(`Blueprint book: loaded "${choice.label}" (${index + 1} of ${choices.length}).`);
    return warnings;
  }

  public loadBlueprintData(bp: BlueprintData): string[] {
    if (!bp.entities || bp.entities.length === 0) throw new Error('Blueprint contains no entities.');
    const { entities, wires, warnings } = importBlueprint(bp);
    this.script = undefined;
    this.challenge = undefined;
    this.challengeDef = undefined;
    this.entities.clear();
    this.wireGraph.clear();
    this.nextEntityId = 1;
    this.trains.data = railDataOf(bp);
    // boards saved by earlier versions also carry a fixed trip time, which no longer counts
    this.trains.settings = {
      enabled: bp.cnsim_trains?.enabled ?? DEFAULT_TRAIN_SETTINGS.enabled,
      speed: bp.cnsim_trains?.speed ?? DEFAULT_TRAIN_SETTINGS.speed
    };
    const simState = new Map((bp.entities ?? []).filter((e) => e.cnsim).map((e) => [e.entity_number, e.cnsim]));
    for (const e of entities) {
      const s = simState.get(e.id);
      if (s?.locked) e.locked = true;
      if (s?.inventory && e instanceof StorageChest) {
        e.inventory = s.inventory.map((i: any) => ({ signal: normalizeSignal(i.signal)!, count: i.count })).filter((i: any) => i.signal);
      }
      this.entities.set(e.id, e);
      if (e.id >= this.nextEntityId) this.nextEntityId = e.id + 1;
    }
    for (const w of wires) this.wireGraph.addWire(w.from, w.fromConnector, w.to, w.toConnector, w.color);
    this.resetSimulation();
    return warnings;
  }

  public toBlueprintData(opts: ExportOptions = {}): BlueprintData {
    const entities = Array.from(this.entities.values()).sort((a, b) => a.id - b.id);
    const data = exportBlueprint(entities, this.getAllWires(), opts);
    const numberOf = new Map(entities.map((e, i) => [e.id, opts.preserveIds ? e.id : i + 1]));
    Object.assign(data, renumberRailData(this.trains.data, numberOf));
    if (opts.includeSimState && this.trains.data.schedules) data.cnsim_trains = { ...this.trains.settings };
    return data;
  }

  /** Exports the circuit as a Factorio 2.0 blueprint string. */
  public exportBlueprint(label = 'CNSim circuit'): string {
    return encodeBlueprintString({ blueprint: this.toBlueprintData({ label }) });
  }

  /** Turns every locked fixture into an ordinary entity and forgets the challenge. */
  public leaveChallenge(): void {
    this.endScript();
    this.challenge = undefined;
    this.challengeDef = undefined;
    for (const e of this.entities.values()) e.locked = false;
    this.touch();
  }

  /** Serialises the full board (ids, sim-only data) for save / undo. */
  public serialize(): string {
    // a board is saved with the fixtures' own settings, not with what a run has put in them
    const drive = this.script?.drive;
    drive?.restore(this);
    const data: any = this.toBlueprintData({ preserveIds: true, includeSimState: true });
    if (this.bench.cases.length) data.cnsim_bench = this.bench;
    if (this.challenge) data.cnsim_level = this.challenge;
    if (this.challengeDef) data.cnsim_challenge = this.challengeDef;
    const text = JSON.stringify(data);
    drive?.apply(this, this.currentTick, false);
    return text;
  }

  /**
   * Restores a board saved with serialize(). With `replayToTick`, the simulation is replayed
   * from tick 0 to that tick (the engine is deterministic), so undo/redo keep the running state.
   */
  public deserialize(json: string, replayToTick = 0): void {
    const data = JSON.parse(json) as BlueprintData;
    if (!data.entities || data.entities.length === 0) {
      this.clear();
    } else {
      this.loadBlueprintData(data);
    }
    this.bench = data.cnsim_bench ? JSON.parse(JSON.stringify(data.cnsim_bench)) : createBench();
    this.challenge = typeof data.cnsim_level === 'string' ? data.cnsim_level : undefined;
    this.challengeDef = undefined;
    const own = (data as any).cnsim_challenge;
    if (own) {
      try {
        this.challengeDef = readChallenge(own);
      } catch {
        /* the board stays usable without its challenge */
      }
    }
    this.resetSimulation();
    if (replayToTick > 0) this.replayTo(Math.min(replayToTick, MAX_REPLAY_TICKS));
  }

  /**
   * Applies an edit of the test bench while a test is being stepped through. If it changes what was
   * injected before the current tick, the board is run again from tick 0 up to here, so that it shows
   * what a run of the case as it now is would show. Returns whether that happened.
   */
  public editTest(fn: () => void): boolean {
    const before = this.liveCase() && structuredClone(this.liveCase());
    const tick = this.currentTick;
    fn();
    const after = this.liveCase();
    if (before && after?.id === before.id && injectionsDiffer(before, after, tick)) {
      this.resetSimulation();
      this.replayTo(Math.min(tick, MAX_REPLAY_TICKS));
      return true;
    }
    this.touch();
    return false;
  }

  /** Runs silently (breakpoints ignored) until the given tick. */
  public replayTo(tick: number): void {
    const listener = this.onSample;
    this.onSample = undefined;
    while (this.currentTick < tick) this.step();
    this.onSample = listener;
  }

  /** Independent copy of the circuit (used to run challenge tests without touching the board). */
  public clone(): SimulationWorld {
    const w = new SimulationWorld();
    if (this.entities.size) w.deserialize(this.serialize());
    return w;
  }
}

/** Upper bound for replay-on-restore so a huge tick count cannot freeze the UI. */
export const MAX_REPLAY_TICKS = 50000;

const EMPTY: SignalMap = Object.freeze({}) as SignalMap;
export { cloneSignalMap };
