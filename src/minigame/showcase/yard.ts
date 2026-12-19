/**
 * Building a circuit in a world tile by tile: entities that may not overlap, networks wired with the
 * shortest wires (relay poles where they are too far apart), and short forms of the combinators'
 * conditions and outputs. Used by the rail showcases.
 */
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { BaseEntity, Direction, NetworkSelection } from '../../core/entities/base-entity.js';
import { ConstantCombinator } from '../../core/entities/constant-combinator.js';
import { ArithmeticCombinator, ArithmeticParameters } from '../../core/entities/arithmetic-combinator.js';
import { DeciderCombinator, DeciderCondition, DeciderOutput } from '../../core/entities/decider-combinator.js';
import { SelectorCombinator, SelectorParameters } from '../../core/entities/selector-combinator.js';
import { SmallLamp } from '../../core/entities/small-lamp.js';
import { StorageChest } from '../../core/entities/storage-chest.js';
import { GenericEntity, PowerPole, Radar } from '../../core/entities/passive.js';
import { DisplayPanel } from '../../core/entities/display-panel.js';
import { connectorFor, TerminalKind, WireColor } from '../../core/graph/connector.js';
import { canReach } from '../../core/wire-reach.js';
import { footprintFor } from '../../core/geometry.js';
import { SignalID } from '../../core/types/signal.js';
import { Comparator, CircuitCondition } from '../../core/math/conditions.js';
import type { Point } from './rail-layout.js';

/** One end of a wire: a combinator's input or output side, or the single side of anything else. */
export interface End {
  e: BaseEntity;
  side: TerminalKind;
}
export const input = (e: BaseEntity): End => ({ e, side: 'input' });
export const output = (e: BaseEntity): End => ({ e, side: 'output' });
export const io = (e: BaseEntity): End => ({ e, side: 'io' });

type Tile = { x: number; y: number };

export class Yard {
  private taken = new Set<string>();
  private used = new Map<string, string>();
  private relays: BaseEntity[] = [];
  /** Where relay poles go by preference, so that they line up between the rows of a grid. */
  public lane?: (t: Tile) => boolean;
  /** Carries wires over long distances on big electric poles instead of a chain of relay poles. */
  public longRange = false;
  /**
   * Where a part of the board is built in its own coordinates: every entity added meanwhile is
   * moved (and turned) from those to the map's. A station beside a track is built this way: x runs
   * along the track from its stop (behind it, where the wagons stand, is negative), y to its right.
   */
  public frame?: { at: (p: Point) => Point; dir: (d: Direction) => Direction };
  constructor(public world: SimulationWorld) {}

  private add<T extends BaseEntity>(e: T, label?: string): T {
    if (this.frame) {
      e.position = this.frame.at(e.position);
      e.direction = this.frame.dir(e.direction);
    }
    const f = footprintFor(e.name, e.direction);
    for (let dx = 0; dx < f.w; dx++)
      for (let dy = 0; dy < f.h; dy++) {
        const key = `${Math.floor(e.position.x - f.w / 2 + 0.5) + dx},${Math.floor(e.position.y - f.h / 2 + 0.5) + dy}`;
        if (this.taken.has(key)) throw new Error(`two entities on tile ${key} (${e.name} ${label ?? ''})`);
        this.taken.add(key);
      }
    if (label) {
      // the first line names the entity on the board; the rest explains it (shown on hover in the game)
      e.customName = label.split('\n')[0];
      if (label.includes('\n')) e.notes = label;
    }
    this.world.addEntity(e);
    return e;
  }
  private id() {
    return this.world.getNextEntityId();
  }
  /** The id the next entity gets, for building one elsewhere (a mod's) and placing it here. */
  nextId() {
    return this.id();
  }
  /** Places an entity that was built elsewhere. */
  place<T extends BaseEntity>(e: T, label?: string): T {
    return this.add(e, label);
  }
  /** Keeps relay poles off a rectangle of tiles, given by two opposite corners (a track, say). */
  reserve(from: Point, to: Point) {
    for (let x = Math.floor(Math.min(from.x, to.x)); x < Math.max(from.x, to.x); x++)
      for (let y = Math.floor(Math.min(from.y, to.y)); y < Math.max(from.y, to.y); y++) this.taken.add(`${x},${y}`);
  }
  occupied(t: Tile) {
    return this.taken.has(`${t.x},${t.y}`);
  }

  decider(p: Point, dir: Direction, label: string, conditions: DeciderCondition[], outputs: DeciderOutput[]) {
    return this.add(new DeciderCombinator(this.id(), p, dir, { conditions, outputs }), label);
  }
  arithmetic(p: Point, dir: Direction, label: string, params: Partial<ArithmeticParameters>) {
    return this.add(new ArithmeticCombinator(this.id(), p, dir, params), label);
  }
  selector(p: Point, dir: Direction, label: string, params: Partial<SelectorParameters>) {
    return this.add(new SelectorCombinator(this.id(), p, dir, params), label);
  }
  constant(p: Point, label: string, filters: [SignalID, number][]) {
    return this.add(new ConstantCombinator(this.id(), p, 0, [{ enabled: true, filters: filters.map(([signal, count]) => ({ signal, count })) }]), label);
  }
  radar(p: Point, label: string) {
    return this.add(new Radar(this.id(), p), label);
  }
  substation(p: Point) {
    return this.add(new PowerPole(this.id(), p, 0, 'substation'));
  }
  pole(p: Point) {
    return this.add(new PowerPole(this.id(), p));
  }
  bigPole(p: Point) {
    return this.add(new PowerPole(this.id(), p, 0, 'big-electric-pole'));
  }
  lamp(p: Point, label: string, signal: SignalID, condition?: CircuitCondition) {
    const lamp = new SmallLamp(this.id(), p, 0, condition ?? { first_signal: signal, comparator: '>', constant: 0 });
    lamp.circuitEnableDisable = true;
    return this.add(lamp, label);
  }
  /** A name plate: an icon on the panel, the text when pointed at. */
  sign(p: Point, text: string, icon: SignalID) {
    const panel = new DisplayPanel(this.id(), p, 0);
    panel.staticText = text;
    panel.staticIcon = icon;
    return this.add(panel);
  }
  chest(p: Point, label: string, name?: string) {
    return this.add(new StorageChest(this.id(), p, 0, [], name), label);
  }
  generic(name: string, p: Point, dir: Direction, label: string | undefined, setup: (g: GenericEntity) => void) {
    const g = new GenericEntity(this.id(), name, p, dir);
    setup(g);
    return this.add(g, label);
  }

  /** Joins the ends into one network, shortest wires first, with relay poles where they are too far apart. */
  net(color: WireColor, ...ends: End[]) {
    // the ends stand where they stand: relay poles are placed on the map, not in a station's own coordinates
    const frame = this.frame;
    this.frame = undefined;
    try {
      this.netOnMap(color, ...ends);
    } finally {
      this.frame = frame;
    }
  }
  private netOnMap(color: WireColor, ...ends: End[]) {
    for (const end of ends) {
      const key = `${end.e.id}:${end.side}:${color}`;
      if (this.used.has(key)) throw new Error(`${end.e.customName ?? end.e.name} ${end.side} ${color} is wired into two networks`);
      this.used.set(key, key);
    }
    const joined: End[] = [ends[0]];
    const rest = ends.slice(1);
    const gap = (a: End, b: End) => Math.hypot(a.e.position.x - b.e.position.x, a.e.position.y - b.e.position.y);
    while (rest.length) {
      let best: [number, number, number] = [Infinity, 0, 0];
      rest.forEach((r, i) => joined.forEach((j, k) => gap(j, r) < best[0] && (best = [gap(j, r), i, k])));
      const next = rest.splice(best[1], 1)[0];
      let from = joined[best[2]];
      let guard = 0;
      while (!canReach(from.e, next.e)) {
        const standing = this.relayToward(color, from.e, next.e);
        const big = !standing && this.longRange && gap(from, next) > 20 ? this.bigToward(from.e, next.e) : undefined;
        const spot = standing || big ? undefined : this.freeToward(from.e.position, next.e.position, 7);
        // straight on where there is room; round the reserved ground (a ladder of tracks) where there is not
        const hops = standing ? [standing] : big ? [big] : (spot ? [spot] : this.around(from.e.position, next.e.position)).map((p) => io(this.relays[this.relays.push(this.pole(p)) - 1]));
        for (const relay of hops) {
          this.used.set(`${relay.e.id}:io:${color}`, color);
          this.wire(color, from, relay);
          joined.push(relay);
          from = relay;
        }
        if (++guard > 80) throw new Error(`cannot string a wire across: ${color} from ${from.e.name} ${from.e.position.x},${from.e.position.y} to ${next.e.customName ?? next.e.name} ${next.e.position.x},${next.e.position.y}`);
      }
      this.wire(color, from, next);
      joined.push(next);
    }
  }
  /** A relay pole already standing that brings this wire well on its way: one pole can carry both colors. */
  private relayToward(color: WireColor, from: BaseEntity, to: BaseEntity): End | undefined {
    const gap = (a: BaseEntity) => Math.hypot(a.position.x - to.position.x, a.position.y - to.position.y);
    const pole = this.relays
      .filter((r) => !this.used.has(`${r.id}:io:${color}`) && canReach(from, r) && gap(r) < gap(from) - 4)
      .sort((a, b) => gap(a) - gap(b))[0];
    return pole && io(pole);
  }
  /** A big pole as far toward `to` as a wire from `from` goes, where there is room for one. */
  private bigToward(from: BaseEntity, to: BaseEntity): End | undefined {
    const there = to.position;
    const left = Math.hypot(there.x - from.position.x, there.y - from.position.y);
    const heading = Math.atan2(there.y - from.position.y, there.x - from.position.x);
    for (let d = Math.min(32, Math.floor(left)); d >= 5; d--)
      for (const turn of [0, 0.15, -0.15, 0.3, -0.3, 0.5, -0.5, 0.8, -0.8]) {
        const p = { x: Math.round(from.position.x + d * Math.cos(heading + turn)), y: Math.round(from.position.y + d * Math.sin(heading + turn)) };
        const tiles = [[-1, -1], [0, -1], [-1, 0], [0, 0]].map(([dx, dy]) => ({ x: p.x + dx, y: p.y + dy }));
        if (tiles.some((t) => this.occupied(t)) || Math.hypot(there.x - p.x, there.y - p.y) > left - 4) continue;
        if (!canReach(from, new PowerPole(-1, p, 0, 'big-electric-pole'))) continue;
        const pole = this.add(new PowerPole(this.id(), p, 0, 'big-electric-pole'));
        this.relays.push(pole);
        return io(pole);
      }
  }
  private wire(color: WireColor, a: End, b: End) {
    this.world.addWire(a.e.id, connectorFor(a.side, color), b.e.id, connectorFor(b.side, color), color);
  }
  private freeToward(from: Point, to: Point, step: number): Point | undefined {
    const d = Math.hypot(to.x - from.x, to.y - from.y);
    const spot = (inLane: boolean) => {
      for (let back = step; back > 2; back -= 0.5) {
        const x = Math.floor(from.x + ((to.x - from.x) * back) / d);
        const y = Math.floor(from.y + ((to.y - from.y) * back) / d);
        const near = inLane ? [0, 1, -1, 2, -2].flatMap((dy) => [[0, dy], [1, dy], [-1, dy]]) : [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
        for (const [dx, dy] of near) {
          const t = { x: x + dx, y: y + dy };
          if (this.occupied(t) || (inLane && !this.lane!(t))) continue;
          const p = { x: t.x + 0.5, y: t.y + 0.5 };
          // within a wire's reach of where it comes from, and closer to where it goes
          if (Math.hypot(p.x - from.x, p.y - from.y) <= 8.5 && Math.hypot(p.x - to.x, p.y - to.y) < d - 2) return p;
        }
      }
    };
    return (this.lane && spot(true)) || spot(false);
  }
  /** The poles of the shortest way, in hops a wire can make, when the straight line has no room for them. */
  private around(from: Point, to: Point): Point[] {
    const HOPS = [-8, -5, 0, 5, 8].flatMap((dx) => [-8, -5, 0, 5, 8].map((dy) => ({ dx, dy }))).filter((h) => (h.dx || h.dy) && Math.hypot(h.dx, h.dy) <= 8.5);
    const start = { x: Math.floor(from.x), y: Math.floor(from.y) };
    const key = (t: Tile) => `${t.x},${t.y}`;
    const came = new Map<string, Tile | undefined>([[key(start), undefined]]);
    const queue = [start];
    for (let head = 0; head < queue.length && head < 20000; head++) {
      const t = queue[head];
      if (Math.hypot(t.x + 0.5 - to.x, t.y + 0.5 - to.y) <= 8.5) {
        const path: Point[] = [];
        for (let at: Tile | undefined = t; at && key(at) !== key(start); at = came.get(key(at))) path.unshift({ x: at.x + 0.5, y: at.y + 0.5 });
        return path;
      }
      for (const { dx, dy } of HOPS) {
        const n = { x: t.x + dx, y: t.y + dy };
        if (came.has(key(n)) || this.occupied(n)) continue;
        came.set(key(n), t);
        queue.push(n);
      }
    }
    throw new Error(`no room for the relay poles from ${from.x},${from.y} to ${to.x},${to.y}`);
  }
}

// ---- short forms of conditions and outputs
export const RED: NetworkSelection = { red: true, green: false };
export const GREEN: NetworkSelection = { red: false, green: true };
export const on = (color: WireColor) => (color === 'red' ? RED : GREEN);
export const when = (color: WireColor, signal: SignalID, comparator: Comparator, constant = 0): DeciderCondition => ({
  first_signal: signal,
  first_signal_networks: on(color),
  comparator,
  constant
});
export const and = (c: DeciderCondition): DeciderCondition => ({ ...c, compare_type: 'and' });
export const or = (c: DeciderCondition): DeciderCondition => ({ ...c, compare_type: 'or' });
export const copy = (signal: SignalID, color: WireColor): DeciderOutput => ({ signal, copy_count_from_input: true, networks: on(color) });
export const one = (signal: SignalID): DeciderOutput => ({ signal, copy_count_from_input: false, constant: 1 });
export const math = (first: SignalID, operation: ArithmeticParameters['operation'], second: number, out: SignalID, from: WireColor = 'red'): Partial<ArithmeticParameters> => ({
  first_signal: first,
  first_signal_networks: on(from),
  operation,
  second_constant: second,
  output_signal: out
});
