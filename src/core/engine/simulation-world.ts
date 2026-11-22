import { BaseEntity, Direction, SimulationContext } from '../entities/base-entity.js';
import { ConstantCombinator } from '../entities/constant-combinator.js';
import { ArithmeticCombinator } from '../entities/arithmetic-combinator.js';
import { DeciderCombinator } from '../entities/decider-combinator.js';
import { SelectorCombinator } from '../entities/selector-combinator.js';
import { SmallLamp } from '../entities/small-lamp.js';
import { StorageChest } from '../entities/storage-chest.js';
import { PowerPole } from '../entities/power-pole.js';
import { DisplayPanel } from '../entities/display-panel.js';
import { WireNetworkGraph, WireConnection } from '../graph/wire-network.js';
import { WireColor, WireConnectorId } from '../graph/connector.js';
import { BlueprintRoot, BlueprintEntity, decodeBlueprintString, encodeBlueprintString } from '../blueprint/decoder.js';
import { SignalID, SignalMap, createSignalMap, cloneSignalMap, getSignal } from '../types/signal.js';
import { Comparator, evaluateComparator } from '../math/conditions.js';

export interface WorldSnapshot {
  tick: number;
  entityOutputs: Map<number, Map<number, SignalMap>>;
  lampStates: Map<number, { active: boolean; color: string }>;
}

export interface Breakpoint {
  id: string;
  entityId?: number;
  connectorId?: number;
  signal?: SignalID;
  comparator: Comparator;
  value: number;
  enabled: boolean;
}

export class SimulationWorld {
  public entities: Map<number, BaseEntity> = new Map();
  public wireGraph: WireNetworkGraph = new WireNetworkGraph();
  public currentTick: number = 0;
  public isRunning: boolean = false;
  public tps: number = 60; // ticks per second

  private nextEntityId: number = 1;
  private history: WorldSnapshot[] = [];
  private maxHistoryLength: number = 600; // 10 seconds of 60fps history for time travel!
  public breakpoints: Breakpoint[] = [];

  constructor() {
    this.reset();
  }

  public reset(): void {
    this.entities.clear();
    this.wireGraph.clear();
    this.currentTick = 0;
    this.isRunning = false;
    this.nextEntityId = 1;
    this.history = [];
  }

  public getNextEntityId(): number {
    return this.nextEntityId++;
  }

  public addEntity(entity: BaseEntity): void {
    this.entities.set(entity.id, entity);
    if (entity.id >= this.nextEntityId) {
      this.nextEntityId = entity.id + 1;
    }
    this.aggregateWireNetworks();
  }

  public removeEntity(id: number): boolean {
    this.wireGraph.removeWiresForEntity(id);
    const removed = this.entities.delete(id);
    this.aggregateWireNetworks();
    return removed;
  }

  public getEntity(id: number): BaseEntity | undefined {
    return this.entities.get(id);
  }

  public addWire(
    fromEntityId: number,
    fromConnectorId: number,
    toEntityId: number,
    toConnectorId: number,
    color: WireColor
  ): WireConnection {
    const conn = this.wireGraph.addWire(fromEntityId, fromConnectorId, toEntityId, toConnectorId, color);
    this.aggregateWireNetworks();
    return conn;
  }

  public removeWire(wireId: string): boolean {
    const removed = this.wireGraph.removeWire(wireId);
    this.aggregateWireNetworks();
    return removed;
  }

  public getAllWires(): WireConnection[] {
    return this.wireGraph.getAllWires();
  }

  public aggregateWireNetworks(): void {
    this.wireGraph.resetAllNetworkSignals();
    for (const entity of this.entities.values()) {
      const outputs = entity.getAllActiveOutputs();
      for (const out of outputs) {
        const net = this.wireGraph.getNetworkForNode(entity.id, out.connectorId);
        if (net) {
          net.addTransmittedSignals(out.signals);
        }
      }
    }
  }

  public getSignalsOnPin(entityId: number, connectorId: number): SignalMap {
    const net = this.wireGraph.getNetworkForNode(entityId, connectorId);
    if (net) {
      return net.signals;
    }
    const entity = this.entities.get(entityId);
    if (entity) {
      return entity.getActiveOutputSignals(connectorId);
    }
    return createSignalMap();
  }

  /**
   * Performs one discrete simulation tick.
   */
  public step(): boolean {
    const ctx: SimulationContext = {
      tickNumber: this.currentTick,
      wireGraph: this.wireGraph
    };

    // Phase 1: Aggregate current outputs onto wire networks
    this.aggregateWireNetworks();

    // Phase 2: Evaluate entity logic (computes next tick's outputs)
    for (const entity of this.entities.values()) {
      entity.evaluate(ctx);
    }

    // Phase 3: Commit outputs for the next tick (1-tick combinator delay)
    for (const entity of this.entities.values()) {
      entity.commitOutputs();
    }

    // Phase 4: Re-aggregate to present committed outputs on wires
    this.aggregateWireNetworks();

    // Record snapshot into history ring buffer
    this.recordSnapshot();

    this.currentTick++;

    // Check breakpoints
    const hitBreakpoint = this.checkBreakpoints();
    if (hitBreakpoint) {
      this.isRunning = false;
      return false; // Breakpoint hit
    }

    return true;
  }

  public stepBackward(): boolean {
    if (this.history.length <= 1) return false;

    // Pop the current snapshot
    this.history.pop();
    // Restore previous snapshot
    const prev = this.history[this.history.length - 1];
    if (!prev) return false;

    this.currentTick = prev.tick;

    for (const [entityId, outputs] of prev.entityOutputs.entries()) {
      const entity = this.entities.get(entityId);
      if (entity) {
        entity.resetOutputs();
        for (const [connId, signals] of outputs.entries()) {
          (entity as any).activeOutputs.set(connId, cloneSignalMap(signals));
        }
      }
    }

    for (const [entityId, lampState] of prev.lampStates.entries()) {
      const entity = this.entities.get(entityId);
      if (entity instanceof SmallLamp) {
        entity.isActive = lampState.active;
        entity.activeColor = lampState.color as any;
      }
    }

    this.aggregateWireNetworks();
    return true;
  }

  private recordSnapshot(): void {
    const entityOutputs = new Map<number, Map<number, SignalMap>>();
    const lampStates = new Map<number, { active: boolean; color: string }>();

    for (const [id, entity] of this.entities.entries()) {
      const connOutputs = new Map<number, SignalMap>();
      for (const out of entity.getAllActiveOutputs()) {
        connOutputs.set(out.connectorId, cloneSignalMap(out.signals));
      }
      entityOutputs.set(id, connOutputs);

      if (entity instanceof SmallLamp) {
        lampStates.set(id, { active: entity.isActive, color: entity.activeColor });
      }
    }

    this.history.push({
      tick: this.currentTick,
      entityOutputs,
      lampStates
    });

    if (this.history.length > this.maxHistoryLength) {
      this.history.shift();
    }
  }

  private checkBreakpoints(): boolean {
    for (const bp of this.breakpoints) {
      if (!bp.enabled) continue;

      if (bp.entityId && bp.connectorId && bp.signal) {
        const net = this.wireGraph.getNetworkForNode(bp.entityId, bp.connectorId);
        if (net) {
          const count = getSignal(net.signals, bp.signal);
          if (evaluateComparator(count, bp.comparator, bp.value)) {
            return true;
          }
        }
      }
    }
    return false;
  }

  /**
   * Imports a Factorio blueprint string or raw JSON into this world.
   */
  public loadBlueprint(blueprintStr: string): void {
    const root = decodeBlueprintString(blueprintStr);
    const bp = root.blueprint ?? root.blueprint_book?.blueprints?.[0]?.blueprint;
    if (!bp || !bp.entities) {
      throw new Error('Invalid blueprint: no entities found');
    }

    this.reset();

    const idMap = new Map<number, number>(); // blueprint entity_number -> world entity.id

    // Instantiate entities
    for (const bpe of bp.entities) {
      const worldId = this.getNextEntityId();
      idMap.set(bpe.entity_number, worldId);

      const pos = { x: bpe.position.x, y: bpe.position.y };
      const dir = (bpe.direction ?? 0) as Direction;

      let entity: BaseEntity;

      switch (bpe.name) {
        case 'constant-combinator': {
          const cb = bpe.control_behavior;
          const sections: any[] = [];
          if (cb?.sections?.sections) {
            // Factorio 2.0 sections
            for (const s of cb.sections.sections) {
              const filters = (s.filters ?? []).map((f: any) => ({
                signal: {
                  type: f.name ? 'item' : (f.signal?.type ?? 'item'),
                  name: f.name ?? f.signal?.name,
                  quality: f.quality
                },
                count: f.count
              }));
              sections.push({ enabled: s.is_active ?? true, filters });
            }
          } else if (cb?.filters) {
            // Factorio 1.1 filters
            const filters = cb.filters.map((f: any) => ({
              signal: {
                type: f.signal.type ?? 'item',
                name: f.signal.name
              },
              count: f.count
            }));
            sections.push({ enabled: cb.is_on ?? true, filters });
          }
          const cc = new ConstantCombinator(worldId, pos, dir, sections);
          if (cb?.is_on !== undefined) cc.enabled = cb.is_on;
          entity = cc;
          break;
        }

        case 'arithmetic-combinator': {
          const acParams = bpe.control_behavior?.arithmetic_conditions ?? {};
          const ac = new ArithmeticCombinator(worldId, pos, dir, {
            first_signal: acParams.first_signal,
            first_constant: acParams.first_constant,
            operation: acParams.operation ?? '*',
            second_signal: acParams.second_signal,
            second_constant: acParams.second_constant,
            output_signal: acParams.output_signal
          });
          entity = ac;
          break;
        }

        case 'decider-combinator': {
          const dcParams = bpe.control_behavior?.decider_conditions;
          const conditions: any[] = [];
          const outputs: any[] = [];

          if (dcParams?.conditions) {
            // Factorio 2.0 multi-conditions
            for (const c of dcParams.conditions) {
              conditions.push({
                first_signal: c.first_signal,
                comparator: c.comparator ?? '>',
                second_signal: c.second_signal,
                second_constant: c.second_constant,
                compare_type: c.compare_type ?? 'and'
              });
            }
          } else if (dcParams) {
            // Factorio 1.1 single condition
            conditions.push({
              first_signal: dcParams.first_signal,
              comparator: dcParams.comparator ?? '>',
              second_signal: dcParams.second_signal,
              second_constant: dcParams.second_constant
            });
          }

          if (dcParams?.outputs) {
            for (const o of dcParams.outputs) {
              outputs.push({
                signal: o.signal,
                copy_count_from_input: o.copy_count_from_input ?? false,
                constant: o.constant ?? 1
              });
            }
          } else if (dcParams?.output_signal) {
            outputs.push({
              signal: dcParams.output_signal,
              copy_count_from_input: dcParams.copy_count_from_input ?? true
            });
          }

          entity = new DeciderCombinator(worldId, pos, dir, { conditions, outputs });
          break;
        }

        case 'selector-combinator': {
          const scParams = bpe.control_behavior?.selector_conditions ?? {};
          entity = new SelectorCombinator(worldId, pos, dir, {
            mode: scParams.operation ?? 'select',
            sort_ascending: scParams.sort_ascending ?? false,
            index_constant: scParams.index_constant ?? 1,
            index_signal: scParams.index_signal,
            output_signal: scParams.output_signal
          });
          break;
        }

        case 'small-lamp': {
          const cc = bpe.control_behavior?.circuit_condition ?? {};
          const lamp = new SmallLamp(worldId, pos, dir, {
            first_signal: cc.first_signal,
            comparator: cc.comparator ?? '>',
            second_signal: cc.second_signal,
            second_constant: cc.second_constant
          });
          lamp.useColors = bpe.control_behavior?.use_colors ?? false;
          entity = lamp;
          break;
        }

        case 'steel-chest':
        case 'iron-chest':
        case 'wooden-chest': {
          entity = new StorageChest(worldId, pos, dir);
          break;
        }

        case 'small-electric-pole':
        case 'medium-electric-pole':
        case 'big-electric-pole':
        case 'substation': {
          entity = new PowerPole(worldId, pos, dir);
          break;
        }

        case 'display-panel': {
          entity = new DisplayPanel(worldId, pos, dir, bpe.control_behavior?.text);
          break;
        }

        default: {
          // Default to passive power pole / relay representation
          entity = new PowerPole(worldId, pos, dir);
          entity.name = bpe.name;
        }
      }

      this.addEntity(entity);
    }

    // Connect wires - Factorio 2.0 wires array format
    if (bp.wires) {
      for (const w of bp.wires) {
        const fromEnt = idMap.get(w[0]);
        const fromConn = w[1];
        const toEnt = idMap.get(w[2]);
        const toConn = w[3];

        if (fromEnt && toEnt) {
          // Determine wire color from connector ID
          const isCombinator = [
            'arithmetic-combinator',
            'decider-combinator',
            'selector-combinator'
          ].includes(this.entities.get(fromEnt)?.name ?? '');

          let color: WireColor = 'red';
          if (isCombinator) {
            color = fromConn === 2 || fromConn === 4 ? 'green' : 'red';
          } else {
            color = fromConn === 2 ? 'green' : 'red';
          }

          this.addWire(fromEnt, fromConn, toEnt, toConn, color);
        }
      }
    }

    // Connect wires - Factorio 1.1 connections format
    for (const bpe of bp.entities) {
      if (bpe.connections) {
        const fromEnt = idMap.get(bpe.entity_number);
        if (!fromEnt) continue;

        for (const [circuitIdStr, connData] of Object.entries(bpe.connections)) {
          const fromConn = parseInt(circuitIdStr, 10);
          const cd: any = connData;

          if (cd.red) {
            for (const target of cd.red) {
              const toEnt = idMap.get(target.entity_id);
              const toConn = target.circuit_id ?? 1;
              if (toEnt) {
                this.addWire(fromEnt, fromConn, toEnt, toConn, 'red');
              }
            }
          }

          if (cd.green) {
            for (const target of cd.green) {
              const toEnt = idMap.get(target.entity_id);
              const toConn = target.circuit_id ?? 2;
              if (toEnt) {
                this.addWire(fromEnt, fromConn, toEnt, toConn, 'green');
              }
            }
          }
        }
      }
    }

    // Initial evaluation to seed state
    this.recordSnapshot();
  }

  /**
   * Exports current world to Factorio 2.0 blueprint string.
   */
  public exportBlueprint(label: string = 'CNSim Export'): string {
    const bpEntities: BlueprintEntity[] = [];
    const entityToNumber = new Map<number, number>();
    let num = 1;

    for (const [id, entity] of this.entities.entries()) {
      entityToNumber.set(id, num);

      const bpe: BlueprintEntity = {
        entity_number: num,
        name: entity.name,
        position: { x: entity.position.x, y: entity.position.y },
        direction: entity.direction
      };

      if (entity instanceof ConstantCombinator) {
        bpe.control_behavior = {
          sections: {
            sections: entity.sections.map((s) => ({
              is_active: s.enabled,
              filters: s.filters.map((f, i) => ({
                index: i + 1,
                name: f.signal.name,
                comparator: '=',
                count: f.count,
                quality: f.signal.quality
              }))
            }))
          },
          is_on: entity.enabled
        };
      } else if (entity instanceof ArithmeticCombinator) {
        bpe.control_behavior = {
          arithmetic_conditions: {
            first_signal: entity.params.first_signal,
            first_constant: entity.params.first_constant,
            operation: entity.params.operation,
            second_signal: entity.params.second_signal,
            second_constant: entity.params.second_constant,
            output_signal: entity.params.output_signal
          }
        };
      } else if (entity instanceof DeciderCombinator) {
        bpe.control_behavior = {
          decider_conditions: {
            conditions: entity.params.conditions.map((c) => ({
              first_signal: c.first_signal,
              comparator: c.comparator,
              second_signal: c.second_signal,
              second_constant: c.second_constant,
              compare_type: c.compare_type
            })),
            outputs: entity.params.outputs.map((o) => ({
              signal: o.signal,
              copy_count_from_input: o.copy_count_from_input,
              constant: o.constant
            }))
          }
        };
      } else if (entity instanceof SelectorCombinator) {
        bpe.control_behavior = {
          selector_conditions: {
            operation: entity.params.mode,
            sort_ascending: entity.params.sort_ascending,
            index_constant: entity.params.index_constant,
            index_signal: entity.params.index_signal,
            output_signal: entity.params.output_signal
          }
        };
      } else if (entity instanceof SmallLamp) {
        bpe.control_behavior = {
          circuit_condition: entity.condition,
          use_colors: entity.useColors
        };
      }

      bpEntities.push(bpe);
      num++;
    }

    // Export 2.0 wires array
    const wires: number[][] = [];
    for (const w of this.wireGraph.getAllWires()) {
      const fromNum = entityToNumber.get(w.fromEntityId);
      const toNum = entityToNumber.get(w.toEntityId);
      if (fromNum && toNum) {
        wires.push([fromNum, w.fromConnectorId, toNum, w.toConnectorId]);
      }
    }

    const data: BlueprintRoot = {
      blueprint: {
        item: 'blueprint',
        label,
        version: 562949953421312,
        entities: bpEntities,
        wires
      }
    };

    return encodeBlueprintString(data);
  }
}
