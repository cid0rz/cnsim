/** What a blueprint takes to build, counted the way the game counts it. */
import { CARGO_WAGON_SLOTS, ENTITY_ITEMS, MODULES_AND_FUELS, TILE_ITEMS } from '../../types/build-data.js';
import { ITEM_DATA } from '../../types/game-data.js';
import { blueprintMajorVersion, BlueprintData } from '../serialize.js';

/**
 * Where an item goes: it becomes an entity or a tile, is a module or fuel asked for inside one, or is
 * anything else a blueprint asks to have inside one (chest and wagon contents, ammunition, robots). The
 * game's own "cost to build" counts all but the last, wherever the modules and fuels are.
 */
export type PartSource = 'entity' | 'tile' | 'inside' | 'stored';

export interface PartRow {
  key: string;
  item: string;
  quality: string;
  count: number;
  from: Record<PartSource, number>;
  /** Entity or tile names this row builds or fills, with how many items each takes in all. */
  used: Record<string, number>;
}

export interface Contents {
  rows: PartRow[];
  entities: number;
  tiles: number;
  /** Entity and tile names no known item places. */
  unknown: { kind: 'entity' | 'tile' | 'item'; name: string; count: number }[];
  legacy: boolean;
}

const COUNTED = new Set(MODULES_AND_FUELS);

/** Entities the game renamed after 1.1. */
const RENAMED: Record<string, string> = {
  'stack-inserter': 'bulk-inserter',
  'filter-inserter': 'fast-inserter',
  'stack-filter-inserter': 'bulk-inserter',
  'logistic-chest-storage': 'storage-chest',
  'logistic-chest-passive-provider': 'passive-provider-chest',
  'logistic-chest-active-provider': 'active-provider-chest',
  'logistic-chest-requester': 'requester-chest',
  'logistic-chest-buffer': 'buffer-chest',
  'straight-rail': 'legacy-straight-rail',
  'curved-rail': 'legacy-curved-rail'
};

export const partKey = (item: string, quality = 'normal') => (quality === 'normal' ? item : `${item}:${quality}`);

export function contentsOf(bp: BlueprintData): Contents {
  const legacy = blueprintMajorVersion(bp) < 2;
  const rows = new Map<string, PartRow>();
  const unknown = new Map<string, Contents['unknown'][number]>();

  const miss = (kind: 'entity' | 'tile' | 'item', name: string, count = 1) => {
    const found = unknown.get(`${kind}:${name}`);
    if (found) found.count += count;
    else unknown.set(`${kind}:${name}`, { kind, name, count });
  };
  const add = (item: string, quality: string, count: number, source: PartSource, user: string) => {
    if (!(count > 0)) return;
    const key = partKey(item, quality);
    let row = rows.get(key);
    if (!row) rows.set(key, (row = { key, item, quality, count: 0, from: { entity: 0, tile: 0, inside: 0, stored: 0 }, used: {} }));
    row.count += count;
    row.from[source] += count;
    row.used[user] = (row.used[user] ?? 0) + count;
  };

  for (const e of bp.entities ?? []) {
    const name = legacy ? (RENAMED[e.name] ?? e.name) : e.name;
    const quality = typeof e.quality === 'string' ? e.quality : 'normal';
    const placed = Object.hasOwn(ENTITY_ITEMS, name) ? ENTITY_ITEMS[name] : undefined;
    if (placed) add(placed[0], quality, placed[1], 'entity', name);
    else miss('entity', e.name);
    for (const wanted of insideOf(e)) {
      const source = COUNTED.has(wanted.item) ? 'inside' : 'stored';
      if (Object.hasOwn(ITEM_DATA, wanted.item)) add(wanted.item, wanted.quality, wanted.count, source, name);
      else miss('item', wanted.item, wanted.count);
    }
  }
  for (const t of (bp.tiles ?? []) as { name: string }[]) {
    const placed = Object.hasOwn(TILE_ITEMS, t.name) ? TILE_ITEMS[t.name] : undefined;
    if (placed) add(placed[0], 'normal', placed[1], 'tile', t.name);
    else miss('tile', t.name);
  }

  return {
    rows: [...rows.values()].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key)),
    entities: bp.entities?.length ?? 0,
    tiles: (bp.tiles as unknown[] | undefined)?.length ?? 0,
    unknown: [...unknown.values()],
    legacy
  };
}

/** The items a blueprint asks to have inside an entity. */
export function insideOf(entity: { items?: unknown; [key: string]: unknown }): { item: string; quality: string; count: number }[] {
  const items = entity.items as any;
  if (!items) return [];
  // 1.1 wrote {name: count}
  if (!Array.isArray(items)) return Object.entries(items).map(([item, count]) => ({ item, quality: 'normal', count: Number(count) || 0 }));
  return items.flatMap((plan: any) => {
    const item = typeof plan?.id === 'string' ? plan.id : plan?.id?.name;
    if (typeof item !== 'string') return [];
    const stacks = (plan.items?.in_inventory ?? []).reduce((sum: number, at: any) => sum + (at.count ?? 1), 0);
    return [{ item, quality: plan.id?.quality ?? 'normal', count: stacks + (plan.items?.grid_count ?? 0) }];
  });
}

export const stackSize = (item: string): number | undefined => (Object.hasOwn(ITEM_DATA, item) ? ITEM_DATA[item][0] : undefined);
export const stacksFor = (item: string, count: number): number => (count > 0 ? Math.ceil(count / (stackSize(item) ?? 1)) : 0);

export interface TrainPlan {
  stacks: number;
  slotsPerWagon: number;
  wagons: number;
  trains: number;
}

/** Cargo wagons and trains for the items, mixed freely: every item takes whole slots of its own. */
export function trainPlan(items: { item: string; count: number }[], wagonQuality = 'normal', wagonsPerTrain = 2): TrainPlan {
  const stacks = items.reduce((sum, i) => sum + stacksFor(i.item, i.count), 0);
  const slotsPerWagon = CARGO_WAGON_SLOTS[wagonQuality] ?? CARGO_WAGON_SLOTS.normal;
  const wagons = Math.ceil(stacks / slotsPerWagon);
  return { stacks, slotsPerWagon, wagons, trains: Math.ceil(wagons / Math.max(1, wagonsPerTrain)) };
}

export function contentsCsv(contents: Contents): string {
  const lines = contents.rows.map((r) => [r.item, r.quality, r.count, stacksFor(r.item, r.count), r.from.entity, r.from.tile, r.from.inside, r.from.stored].join(','));
  return ['item,quality,count,stacks,as entities,as tiles,modules and fuel,stored contents', ...lines].join('\n') + '\n';
}
