import { SimulationWorld } from './simulation-world.js';
import { BaseEntity } from '../entities/base-entity.js';
import { StorageChest } from '../entities/storage-chest.js';
import { BlueprintData, exportBlueprint, importBlueprint } from '../blueprint/serialize.js';
import { decodeBlueprintString, encodeBlueprintString, extractBlueprints } from '../blueprint/decoder.js';
import { TooLargeError, checkParts } from '../unpack.js';
import { bounds, footprintFor } from '../geometry.js';
import { normalizeSignal } from '../types/signal.js';

/**
 * Clipboard for the board: a selection is stored as a Factorio 2.0 blueprint, so it can also be
 * pasted into the game (and blueprints copied in the game can be pasted onto the board).
 */
export interface Clip {
  bp: BlueprintData;
}

/** Entities (fresh instances, ids 1..n) and wires described by a clip. */
export interface ClipContent {
  entities: BaseEntity[];
  wires: { from: number; fromConnector: number; to: number; toConnector: number; color: 'red' | 'green' }[];
}

export function copySelection(world: SimulationWorld, ids: Iterable<number>): Clip | null {
  const set = new Set(ids);
  const entities = Array.from(set)
    .map((id) => world.getEntity(id))
    .filter((e): e is BaseEntity => !!e);
  if (!entities.length) return null;
  const wires = world.getAllWires().filter((w) => set.has(w.fromEntityId) && set.has(w.toEntityId));
  return { bp: exportBlueprint(entities, wires, { includeSimState: true, label: 'CNSim selection' }) };
}

export function clipToString(clip: Clip): string {
  return encodeBlueprintString({ blueprint: clip.bp });
}

/**
 * Parses blueprint text (string, JSON or book) into a clip; null when it is not a blueprint. Throws
 * TooLargeError for one that holds too much.
 */
export function clipFromText(text: string): Clip | null {
  const t = text.trim();
  if (t.length < 20) return null;
  try {
    const choices = extractBlueprints(decodeBlueprintString(t));
    const data = choices[0]?.data;
    checkParts(data, 'blueprint');
    return data?.entities?.length ? { bp: data } : null;
  } catch (e) {
    if (e instanceof TooLargeError) throw e;
    return null;
  }
}

export function instantiate(clip: Clip): ClipContent {
  const { entities, wires } = importBlueprint(clip.bp);
  const sim = new Map((clip.bp.entities ?? []).filter((e) => e.cnsim).map((e) => [e.entity_number, e.cnsim]));
  for (const e of entities) {
    const s = sim.get(e.id);
    if (s?.inventory && e instanceof StorageChest) {
      e.inventory = s.inventory.map((i: any) => ({ signal: normalizeSignal(i.signal)!, count: i.count })).filter((i: any) => i.signal);
    }
  }
  return { entities, wires };
}

/** Bounding box of a set of entities, in tiles. */
export function groupBounds(entities: BaseEntity[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const e of entities) {
    const b = bounds(e);
    x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0); x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1);
  }
  return { x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

/** True when any entity moved by (dx, dy) would overlap an entity of the world outside `ignore`. */
export function collides(world: SimulationWorld, entities: BaseEntity[], dx: number, dy: number, ignore: Set<number> = new Set()): boolean {
  const others = Array.from(world.entities.values()).filter((o) => !ignore.has(o.id));
  for (const e of entities) {
    const f = footprintFor(e.name, e.direction);
    const cx = e.position.x + dx, cy = e.position.y + dy;
    for (const o of others) {
      const b = bounds(o);
      if (cx - f.w / 2 < b.x1 - 0.01 && cx + f.w / 2 > b.x0 + 0.01 && cy - f.h / 2 < b.y1 - 0.01 && cy + f.h / 2 > b.y0 + 0.01) return true;
    }
  }
  return false;
}

/** Adds a clip to the world shifted by (dx, dy) tiles. Returns the new entity ids. */
export function pasteClip(world: SimulationWorld, content: ClipContent, dx: number, dy: number): number[] {
  const idMap = new Map<number, number>();
  const ids: number[] = [];
  for (const e of content.entities) {
    const id = world.getNextEntityId();
    idMap.set(e.id, id);
    e.id = id;
    e.position = { x: e.position.x + dx, y: e.position.y + dy };
    e.locked = false;
    world.addEntity(e);
    ids.push(id);
  }
  for (const w of content.wires) world.addWire(idMap.get(w.from)!, w.fromConnector, idMap.get(w.to)!, w.toConnector, w.color);
  return ids;
}

/** Rotates entities as a group by 90° clockwise (or counter-clockwise) about the centre of their bounds. */
export function rotateGroup(entities: BaseEntity[], ccw = false): void {
  const movable = entities.filter((e) => !e.locked);
  if (!movable.length) return;
  const b = groupBounds(movable);
  // keep the rotated bounds on the tile grid: odd-sized extents rotate about a half-tile centre
  for (const e of movable) {
    const rx = e.position.x - b.cx, ry = e.position.y - b.cy;
    const nx = ccw ? ry : -ry;
    const ny = ccw ? -rx : rx;
    e.position = { x: b.cx + nx, y: b.cy + ny };
    const turns = ccw ? 12 : 4;
    if (e.rotatable || e.name.includes('rail') || e.isCombinator) e.direction = (e.direction + turns) % 16;
    // re-align entities whose footprint changed parity
    const f = footprintFor(e.name, e.direction);
    e.position = {
      x: Math.floor(e.position.x - f.w / 2 + 0.5) + f.w / 2,
      y: Math.floor(e.position.y - f.h / 2 + 0.5) + f.h / 2
    };
  }
}
