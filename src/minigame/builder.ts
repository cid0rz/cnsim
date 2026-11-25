import { SimulationWorld } from '../core/engine/simulation-world.js';
import { ConstantCombinator } from '../core/entities/constant-combinator.js';
import { ArithmeticCombinator, ArithmeticParameters } from '../core/entities/arithmetic-combinator.js';
import { DeciderCombinator, DeciderParameters } from '../core/entities/decider-combinator.js';
import { SelectorCombinator, SelectorParameters } from '../core/entities/selector-combinator.js';
import { SmallLamp } from '../core/entities/small-lamp.js';
import { StorageChest } from '../core/entities/storage-chest.js';
import { PowerPole, Radar, GenericEntity } from '../core/entities/passive.js';
import { footprintFor } from '../core/geometry.js';
import { DisplayPanel } from '../core/entities/display-panel.js';
import { BaseEntity } from '../core/entities/base-entity.js';
import { CircuitCondition } from '../core/math/conditions.js';
import { SignalID } from '../core/types/signal.js';
import { WireColor, connectorFor, TerminalKind } from '../core/graph/connector.js';

export const V = (n: string): SignalID => ({ type: 'virtual', name: `signal-${n}` });
export const I = (n: string): SignalID => ({ type: 'item', name: n });
export const EACH: SignalID = { type: 'virtual', name: 'signal-each' };
export const EVERYTHING: SignalID = { type: 'virtual', name: 'signal-everything' };
export const ANYTHING: SignalID = { type: 'virtual', name: 'signal-anything' };

/** Fluent helper for building circuits in code (examples, challenge fixtures, tests). */
export class Builder {
  constructor(public world: SimulationWorld) {}

  private add<T extends BaseEntity>(e: T, name?: string, locked = false): T {
    if (name) e.customName = name;
    e.locked = locked;
    this.world.addEntity(e);
    return e;
  }
  private id(id?: number) {
    return id ?? this.world.getNextEntityId();
  }

  constant(x: number, y: number, filters: [SignalID, number][], o: { name?: string; locked?: boolean; id?: number } = {}) {
    return this.add(new ConstantCombinator(this.id(o.id), { x: x + 0.5, y: y + 0.5 }, 0, [{ enabled: true, filters: filters.map(([signal, count]) => ({ signal, count })) }]), o.name, o.locked);
  }
  arithmetic(x: number, y: number, p: Partial<ArithmeticParameters>, o: { name?: string; dir?: number; locked?: boolean; id?: number } = {}) {
    const dir = o.dir ?? 4;
    const pos = dir === 4 || dir === 12 ? { x: x + 1, y: y + 0.5 } : { x: x + 0.5, y: y + 1 };
    return this.add(new ArithmeticCombinator(this.id(o.id), pos, dir, p), o.name, o.locked);
  }
  decider(x: number, y: number, p: DeciderParameters, o: { name?: string; dir?: number; locked?: boolean; id?: number } = {}) {
    const dir = o.dir ?? 4;
    const pos = dir === 4 || dir === 12 ? { x: x + 1, y: y + 0.5 } : { x: x + 0.5, y: y + 1 };
    return this.add(new DeciderCombinator(this.id(o.id), pos, dir, p), o.name, o.locked);
  }
  selector(x: number, y: number, p: Partial<SelectorParameters>, o: { name?: string; dir?: number; locked?: boolean; id?: number } = {}) {
    const dir = o.dir ?? 4;
    const pos = dir === 4 || dir === 12 ? { x: x + 1, y: y + 0.5 } : { x: x + 0.5, y: y + 1 };
    return this.add(new SelectorCombinator(this.id(o.id), pos, dir, p), o.name, o.locked);
  }
  lamp(x: number, y: number, cond?: CircuitCondition, o: { name?: string; locked?: boolean; id?: number; colors?: boolean } = {}) {
    const l = new SmallLamp(this.id(o.id), { x: x + 0.5, y: y + 0.5 }, 0, cond);
    if (o.colors) l.useColors = true;
    return this.add(l, o.name, o.locked);
  }
  chest(x: number, y: number, items: [SignalID, number][], o: { name?: string; locked?: boolean; id?: number } = {}) {
    return this.add(new StorageChest(this.id(o.id), { x: x + 0.5, y: y + 0.5 }, 0, items.map(([signal, count]) => ({ signal, count }))), o.name, o.locked);
  }
  pole(x: number, y: number, o: { name?: string; locked?: boolean; id?: number } = {}) {
    return this.add(new PowerPole(this.id(o.id), { x: x + 0.5, y: y + 0.5 }), o.name, o.locked);
  }
  radar(x: number, y: number, o: { name?: string; id?: number } = {}) {
    return this.add(new Radar(this.id(o.id), { x: x + 1.5, y: y + 1.5 }), o.name);
  }
  /** Any catalogue entity (inserter, train stop...) with optional circuit setup. */
  generic(x: number, y: number, name: string, o: { name?: string; locked?: boolean; id?: number; dir?: number; setup?: (g: GenericEntity) => void } = {}) {
    const f = footprintFor(name, o.dir ?? 0);
    const g = new GenericEntity(this.id(o.id), name, { x: x + f.w / 2, y: y + f.h / 2 }, o.dir ?? 0);
    o.setup?.(g);
    return this.add(g, o.name, o.locked);
  }
  display(x: number, y: number, o: { name?: string; id?: number } = {}) {
    return this.add(new DisplayPanel(this.id(o.id), { x: x + 0.5, y: y + 0.5 }), o.name);
  }

  /** Wire two terminals. Terminal kinds default to output→input for combinators, io otherwise. */
  wire(color: WireColor, a: BaseEntity, b: BaseEntity, aKind?: TerminalKind, bKind?: TerminalKind) {
    const ka = aKind ?? (a.isCombinator ? 'output' : 'io');
    const kb = bKind ?? (b.isCombinator ? 'input' : 'io');
    this.world.addWire(a.id, connectorFor(ka, color), b.id, connectorFor(kb, color), color);
    return this;
  }
}
