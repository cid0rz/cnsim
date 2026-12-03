/** What differs between two blueprints: the items they take, and the entities themselves. */
import { blueprintMajorVersion } from '../serialize.js';
import { contentsOf } from './contents.js';

type Json = any;

export interface ItemDifference {
  key: string;
  item: string;
  quality: string;
  before: number;
  after: number;
}

export interface Comparison {
  items: ItemDifference[];
  /** Entity numbers: only in the first, only in the second, and in both but set up differently. */
  removed: number[];
  added: number[];
  changed: number[];
  same: number;
  /** How far the second was shifted to lie on the first. */
  offset: { x: number; y: number };
}

const place = (name: string, x: number, y: number) => `${name}@${Math.round(x * 256)},${Math.round(y * 256)}`;

/** The shift that lays most of `after` on `before`: blueprints seldom share their origin. */
function bestOffset(before: Json[], after: Json[]): { x: number; y: number } {
  const byName = new Map<string, Json[]>();
  for (const e of before) byName.set(e.name, [...(byName.get(e.name) ?? []), e]);
  const votes = new Map<string, number>();
  // the rarest names say the most
  const sample = after.filter((e) => byName.has(e.name)).sort((a, b) => byName.get(a.name)!.length - byName.get(b.name)!.length).slice(0, 200);
  for (const e of sample) {
    for (const o of byName.get(e.name)!.slice(0, 200)) {
      const key = `${o.position.x - e.position.x},${o.position.y - e.position.y}`;
      votes.set(key, (votes.get(key) ?? 0) + 1);
    }
  }
  let best = '0,0';
  for (const [key, n] of votes) if (n > (votes.get(best) ?? 0)) best = key;
  const [x, y] = best.split(',').map(Number);
  return { x, y };
}

/** Everything about an entity but its number and place. */
const setup = (e: Json) => {
  const { entity_number, position, neighbours, connections, ...rest } = e;
  const sorted = (v: Json): Json =>
    Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;
  return JSON.stringify(sorted(rest));
};

export function compareBlueprints(first: Json, second: Json): Comparison {
  const a = contentsOf(first);
  const b = contentsOf(second);
  const items = new Map<string, ItemDifference>();
  for (const r of a.rows) items.set(r.key, { key: r.key, item: r.item, quality: r.quality, before: r.count, after: 0 });
  for (const r of b.rows) {
    const row = items.get(r.key) ?? { key: r.key, item: r.item, quality: r.quality, before: 0, after: 0 };
    row.after = r.count;
    items.set(r.key, row);
  }

  const before: Json[] = first.entities ?? [];
  const after: Json[] = second.entities ?? [];
  const offset = bestOffset(before, after);
  const left = new Map<string, Json>(before.map((e) => [place(e.name, e.position.x, e.position.y), e]));
  const added: number[] = [];
  const changed: number[] = [];
  let same = 0;
  const turn = blueprintMajorVersion(first) === blueprintMajorVersion(second);
  for (const e of after) {
    const key = place(e.name, e.position.x + offset.x, e.position.y + offset.y);
    const old = left.get(key);
    if (!old) {
      added.push(e.entity_number);
      continue;
    }
    left.delete(key);
    if (turn && setup(old) === setup(e)) same++;
    else changed.push(e.entity_number);
  }
  return {
    items: [...items.values()].filter((i) => i.before !== i.after).sort((x, y) => Math.abs(y.after - y.before) - Math.abs(x.after - x.before)),
    removed: [...left.values()].map((e) => e.entity_number),
    added,
    changed,
    same,
    offset
  };
}
