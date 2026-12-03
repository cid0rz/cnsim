/** Moving, turning and repeating the parts of a blueprint. */
import { blueprintMajorVersion } from '../serialize.js';
import { MAX_ENTITIES, TooLargeError } from '../../unpack.js';
import { renumber } from './edit.js';
import { layoutOf } from './layout.js';

type Json = any;
type Point = { x: number; y: number };

const ON_RAIL_GRID = /(^|-)rail($|-)|train-stop|locomotive|wagon/;

/** Rails and what stands on or beside them move in steps of 2 tiles, everything else of 1. */
export const gridOf = (names: Iterable<string>): number => ([...names].some((n) => ON_RAIL_GRID.test(n)) ? 2 : 1);

const snap = (v: number, grid: number) => Math.round(v / grid) * grid || 0;
const turnPoint = (p: Point, about: Point): Point => ({ x: about.x + about.y - p.y, y: about.y - about.x + p.x });
const turnVector = (v: any): any => (Array.isArray(v) ? [-v[1] || 0, v[0]] : v && typeof v === 'object' ? { x: -v.y || 0, y: v.x } : v);

export function moveEntities(bp: Json, chosen: Set<number>, dx: number, dy: number): Json {
  if (!dx && !dy) return bp;
  return {
    ...bp,
    entities: (bp.entities ?? []).map((e: Json) => (chosen.has(e.entity_number) ? { ...e, position: { x: e.position.x + dx, y: e.position.y + dy } } : e))
  };
}

/** Turns the chosen entities a quarter clockwise about their middle, keeping them on the grid. */
export function rotateEntities(bp: Json, chosen: Set<number>): Json {
  const picked = (bp.entities ?? []).filter((e: Json) => chosen.has(e.entity_number));
  if (!picked.length) return bp;
  const { x0, y0, x1, y1 } = layoutOf({ entities: picked, version: bp.version }).bounds;
  const grid = gridOf(picked.map((e: Json) => e.name));
  const about = { x: snap((x0 + x1) / 2, grid), y: snap((y0 + y1) / 2, grid) };
  const legacy = blueprintMajorVersion(bp) < 2;
  const turn = (e: Json) => {
    const next: Json = { ...e, position: turnPoint(e.position, about) };
    const direction = ((e.direction ?? 0) + (legacy ? 2 : 4)) % (legacy ? 8 : 16);
    // trains point by orientation; the rest by direction
    if (typeof e.orientation === 'number') next.orientation = (e.orientation + 0.25) % 1;
    else if (direction) next.direction = direction;
    else delete next.direction;
    for (const key of ['pickup_position', 'drop_position']) if (e[key] !== undefined) next[key] = turnVector(e[key]);
    return next;
  };
  return { ...bp, entities: bp.entities.map((e: Json) => (chosen.has(e.entity_number) ? turn(e) : e)) };
}

/** Pairs of entities that stand on each other where at least one is chosen; rails may cross. */
export function overlapping(bp: Json, chosen: Set<number>): number {
  const { boxes } = layoutOf(bp);
  const solid = boxes.filter((b) => !ON_RAIL_GRID.test(b.name) || b.name === 'train-stop');
  const mine = solid.filter((b) => chosen.has(b.n));
  let count = 0;
  const edge = 1e-6;
  for (const a of mine) {
    for (const b of solid) {
      if (a === b || (chosen.has(b.n) && b.n < a.n)) continue;
      if (a.x0 < b.x1 - edge && b.x0 < a.x1 - edge && a.y0 < b.y1 - edge && b.y0 < a.y1 - edge) count++;
      if (count > 999) return count;
    }
  }
  return count;
}

/** The size of one copy: how far apart copies stand with no gap. */
export function tileStep(bp: Json): { x: number; y: number; grid: number } {
  const { bounds } = layoutOf(bp);
  const grid = gridOf((bp.entities ?? []).map((e: Json) => e.name));
  const up = (v: number) => Math.ceil(v / grid) * grid;
  return { x: up(Math.ceil(bounds.x1) - Math.floor(bounds.x0)), y: up(Math.ceil(bounds.y1) - Math.floor(bounds.y0)), grid };
}

const MAX_COPIES = 10_000;

/** Repeats a blueprint in a grid. Wires and trains stay within their copy. */
export function tileBlueprint(bp: Json, columns: number, rows: number, gapX = 0, gapY = 0): Json {
  const copies = columns * rows;
  const entities: Json[] = bp.entities ?? [];
  const tiles: Json[] = bp.tiles ?? [];
  if (!(columns >= 1 && rows >= 1)) throw new Error('At least one column and one row.');
  if (copies > MAX_COPIES || entities.length * copies > MAX_ENTITIES || tiles.length * copies > 500_000) {
    throw new TooLargeError('That many copies would be too large a blueprint.');
  }
  const step = tileStep(bp);
  const dx = snap(step.x + gapX, step.grid);
  const dy = snap(step.y + gapY, step.grid);
  const highest = entities.reduce((m, e) => Math.max(m, e.entity_number), 0);
  const out: Json = { ...bp, entities: [] };
  for (const key of ['wires', 'schedules', 'stock_connections']) if (bp[key]) out[key] = [];
  // the game's grid settings describe one copy
  for (const key of ['snap-to-grid', 'absolute-snapping', 'position-relative-to-grid']) delete out[key];
  const placed = new Map<string, Json>();
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const offset = (row * columns + column) * highest;
      const shift = (p: Point) => ({ x: p.x + column * dx, y: p.y + row * dy });
      const copy = renumber(bp, new Map(entities.map((e) => [e.entity_number, e.entity_number + offset])));
      for (const e of copy.entities) out.entities.push({ ...e, position: shift(e.position) });
      for (const key of ['wires', 'schedules', 'stock_connections']) if (copy[key]) out[key].push(...copy[key]);
      for (const t of tiles) {
        const position = shift(t.position);
        placed.set(`${position.x},${position.y}`, { ...t, position });
      }
    }
  }
  if (bp.tiles) out.tiles = [...placed.values()];
  // numbers may have had gaps
  return renumber(out, new Map(out.entities.map((e: Json, i: number) => [e.entity_number, i + 1])));
}

