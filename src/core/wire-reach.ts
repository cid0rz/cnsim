/**
 * How long a circuit wire may be, as measured in the game (and checked against it by
 * `npm run game-test`): between two electric poles the distance between their centres counts, and
 * for any other pair the gap between their selection boxes. The shorter reach of the two decides.
 * The game silently leaves out a longer wire when it builds a blueprint.
 */
import type { BaseEntity } from './entities/base-entity.js';
import type { SimulationWorld } from './engine/simulation-world.js';
import type { WireConnection } from './graph/wire-network.js';
import { bounds, cardinal } from './geometry.js';
import { catalogEntry } from './entity-catalog.js';
import { ELECTRIC_POLES, QUALITY_WIRE_REACH, SELECTION_BOXES, WIRE_REACH } from './types/game-data.js';

const POLES = new Set(ELECTRIC_POLES);
const SLACK = 1e-6;

/** Longest wire of one entity, in tiles; undefined when unknown (a modded entity). */
export function wireReach(e: Pick<BaseEntity, 'name' | 'quality'>): number | undefined {
  return QUALITY_WIRE_REACH[e.name]?.[e.quality ?? 'normal'] ?? WIRE_REACH[e.name] ?? MODDED_REACH[e.name];
}

/** Entities of mods whose reach is known: the fCPU is a combinator in the game. */
const MODDED_REACH: Record<string, number> = { fcpu: 9 };

/** The box the game measures from: usually the entity's tiles, turned with it. */
function reachBox(e: BaseEntity): { x0: number; y0: number; x1: number; y1: number } {
  const own = SELECTION_BOXES[e.name];
  if (!own) return bounds(e);
  let [x0, y0, x1, y1] = own;
  // a quarter turn clockwise takes (x, y) to (-y, x); the game keeps entities that cannot rotate facing north
  const direction = catalogEntry(e.name)?.rotatable ? cardinal(e.direction) : 0;
  for (let turn = 0; turn < direction; turn += 4) [x0, y0, x1, y1] = [-y1, x0, -y0, x1];
  return { x0: e.position.x + x0, y0: e.position.y + y0, x1: e.position.x + x1, y1: e.position.y + y1 };
}

/** The distance the game compares with the reach, and that reach. Undefined when either is unknown. */
export function wireSpan(a: BaseEntity, b: BaseEntity): { distance: number; reach: number } | undefined {
  const ra = wireReach(a);
  const rb = wireReach(b);
  if (ra === undefined || rb === undefined) return undefined;
  let distance: number;
  if (POLES.has(a.name) && POLES.has(b.name)) distance = Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y);
  else {
    const p = reachBox(a);
    const q = reachBox(b);
    distance = Math.hypot(Math.max(0, p.x0 - q.x1, q.x0 - p.x1), Math.max(0, p.y0 - q.y1, q.y0 - p.y1));
  }
  return { distance, reach: Math.min(ra, rb) };
}

export function canReach(a: BaseEntity, b: BaseEntity): boolean {
  const span = wireSpan(a, b);
  return !span || span.distance <= span.reach + SLACK;
}

/** Wires the game would leave out. */
export function longWires(world: SimulationWorld): WireConnection[] {
  return world.getAllWires().filter((w) => {
    const a = world.getEntity(w.fromEntityId);
    const b = world.getEntity(w.toEntityId);
    return !!a && !!b && !canReach(a, b);
  });
}

export function longWireWarning(count: number): string {
  return count === 1
    ? '1 wire is longer than the game allows and would be missing there'
    : `${count} wires are longer than the game allows and would be missing there`;
}
