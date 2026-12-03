/** Where a blueprint's entities and tiles are, for drawing and picking them. */
import { ENTITY_ITEMS, ENTITY_SIZES, TILE_ITEMS } from '../../types/build-data.js';
import { blueprintMajorVersion, BlueprintData } from '../serialize.js';
import { insideOf, partKey } from './contents.js';

export interface Box {
  /** The entity's number in the blueprint. */
  n: number;
  name: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Layout {
  boxes: Box[];
  tiles: { name: string; x: number; y: number }[];
  bounds: Bounds;
}

/** Width and height in tiles of an entity facing `direction` (of 16). */
export function sizeOf(name: string, direction = 0): [number, number] {
  const [w, h] = Object.hasOwn(ENTITY_SIZES, name) ? ENTITY_SIZES[name] : [1, 1];
  return direction % 8 === 4 ? [h, w] : [w, h];
}

export function layoutOf(bp: BlueprintData): Layout {
  const turn = blueprintMajorVersion(bp) < 2 ? 2 : 1;
  const bounds = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const take = (x0: number, y0: number, x1: number, y1: number) => {
    bounds.x0 = Math.min(bounds.x0, x0);
    bounds.y0 = Math.min(bounds.y0, y0);
    bounds.x1 = Math.max(bounds.x1, x1);
    bounds.y1 = Math.max(bounds.y1, y1);
  };
  const boxes = (bp.entities ?? []).map((e) => {
    const [w, h] = sizeOf(e.name, (e.direction ?? 0) * turn);
    const box = { n: e.entity_number, name: e.name, x0: e.position.x - w / 2, y0: e.position.y - h / 2, x1: e.position.x + w / 2, y1: e.position.y + h / 2 };
    take(box.x0, box.y0, box.x1, box.y1);
    return box;
  });
  // a tile's position is its top left corner
  const tiles = ((bp.tiles ?? []) as { name: string; position: { x: number; y: number } }[]).map((t) => {
    take(t.position.x, t.position.y, t.position.x + 1, t.position.y + 1);
    return { name: t.name, x: t.position.x, y: t.position.y };
  });
  return { boxes, tiles, bounds: bounds.x0 === Infinity ? { x0: 0, y0: 0, x1: 0, y1: 0 } : bounds };
}

/** The entity under a point: the smallest, so that what lies over a large one can be picked. */
export function boxAt(layout: Layout, x: number, y: number): Box | undefined {
  let found: Box | undefined;
  let area = Infinity;
  for (const b of layout.boxes) {
    if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) continue;
    const a = (b.x1 - b.x0) * (b.y1 - b.y0);
    if (a <= area) {
      found = b;
      area = a;
    }
  }
  return found;
}

/** The entities and tiles that make a part list's row. */
export function usersOf(bp: BlueprintData, key: string): { entities: number[]; tiles: string[] } {
  const entities = (bp.entities ?? [])
    .filter((e) => {
      const placed = ENTITY_ITEMS[e.name];
      if (placed && partKey(placed[0], typeof e.quality === 'string' ? e.quality : 'normal') === key) return true;
      return insideOf(e).some((i) => partKey(i.item, i.quality) === key);
    })
    .map((e) => e.entity_number);
  const tiles = Object.keys(TILE_ITEMS).filter((name) => TILE_ITEMS[name][0] === key);
  return { entities, tiles };
}
