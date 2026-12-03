/**
 * Changes to a blueprint's JSON. Nothing is changed in place, and only what an edit is about is
 * touched, so everything CNSim does not know stays as it was.
 */
import type { BlueprintRoot } from '../decoder.js';
import { ENTITY_SIZES } from '../../types/build-data.js';
import { blueprintMajorVersion } from '../serialize.js';
import { insideOf } from './contents.js';
import { kindOf, Path } from './document.js';

type Json = any;

/** The document with the object at `path` (its blueprint, book or planner) replaced. */
export function replaceNode(root: BlueprintRoot, path: Path, data: Json): BlueprintRoot {
  const walk = (node: Json, rest: Path): Json => {
    const kind = kindOf(node)!;
    if (!rest.length) return { ...node, [kind]: data };
    const [at, ...deeper] = rest;
    const blueprints = (node[kind].blueprints ?? []).map((child: Json, i: number) => (i === at ? walk(child, deeper) : child));
    return { ...node, [kind]: { ...node[kind], blueprints } };
  };
  return walk(root, path) as BlueprintRoot;
}

/** Rewrites the list of the book at `bookPath`; the game's `index` follows the new order. */
function editBook(root: BlueprintRoot, bookPath: Path, change: (list: Json[]) => Json[]): BlueprintRoot {
  let node: Json = root;
  for (const at of bookPath) node = node.blueprint_book.blueprints[at];
  const book = node.blueprint_book;
  const list = change([...(book.blueprints ?? [])]);
  // `index` is the slot in the book: slots left empty on purpose stay that way
  const slots = (book.blueprints ?? []).map((c: Json, i: number) => c.index ?? i);
  const blueprints = list.map((child, i) => ({ ...child, index: slots[i] ?? (slots[slots.length - 1] ?? -1) + 1 }));
  const next: Json = { ...book, blueprints };
  if (typeof book.active_index === 'number') {
    const active = (book.blueprints ?? []).find((c: Json, i: number) => (c.index ?? i) === book.active_index);
    const found = blueprints.find((c: Json) => active && c[kindOf(c)!] === active[kindOf(active)!]);
    next.active_index = found?.index ?? blueprints[0]?.index ?? 0;
  }
  return replaceNode(root, bookPath, next);
}

export function moveInBook(root: BlueprintRoot, path: Path, delta: -1 | 1): { root: BlueprintRoot; path: Path } {
  const at = path[path.length - 1];
  let moved = at;
  const next = editBook(root, path.slice(0, -1), (list) => {
    const to = at + delta;
    if (to < 0 || to >= list.length) return list;
    [list[at], list[to]] = [list[to], list[at]];
    moved = to;
    return list;
  });
  return { root: next, path: [...path.slice(0, -1), moved] };
}

export const removeFromBook = (root: BlueprintRoot, path: Path): BlueprintRoot =>
  editBook(root, path.slice(0, -1), (list) => list.filter((_, i) => i !== path[path.length - 1]));

export function addToBook(root: BlueprintRoot, bookPath: Path, child: Json): BlueprintRoot {
  return editBook(root, bookPath, (list) => [...list, child]);
}

/** Drops entities, renumbers the rest from 1 and keeps wires, trains and schedules pointing at them. */
export function keepEntities(bp: Json, keep: (entity: Json) => boolean): Json {
  const entities = (bp.entities ?? []).filter(keep);
  const numbers = new Map<number, number>(entities.map((e: Json, i: number) => [e.entity_number, i + 1]));
  return renumber({ ...bp, entities }, numbers);
}

/** Applies new entity numbers; whatever points at an entity not listed is dropped. */
export function renumber(bp: Json, numbers: Map<number, number>): Json {
  const out: Json = { ...bp };
  const known = (n: unknown) => numbers.has(n as number);
  const to = (n: number) => numbers.get(n)!;
  out.entities = (bp.entities ?? []).map((e: Json) => {
    const next: Json = { ...e, entity_number: to(e.entity_number) };
    // 1.1 keeps its wires inside the entities
    if (Array.isArray(e.neighbours)) next.neighbours = e.neighbours.filter(known).map(to);
    if (e.connections) next.connections = remapOld(e.connections, known, to);
    return next;
  });
  if (bp.wires) out.wires = bp.wires.filter((w: number[]) => known(w[0]) && known(w[2])).map((w: number[]) => [to(w[0]), w[1], to(w[2]), w[3]]);
  if (bp.schedules) {
    out.schedules = bp.schedules
      .map((s: Json) => (Array.isArray(s.locomotives) ? { ...s, locomotives: s.locomotives.filter(known).map(to) } : s))
      .filter((s: Json) => !Array.isArray(s.locomotives) || s.locomotives.length);
  }
  if (bp.stock_connections) {
    out.stock_connections = bp.stock_connections
      .filter((c: Json) => known(c.stock))
      .map((c: Json) => {
        const next: Json = { ...c, stock: to(c.stock) };
        for (const end of ['front', 'back']) {
          if (next[end] === undefined) continue;
          if (known(next[end])) next[end] = to(next[end]);
          else delete next[end];
        }
        return next;
      });
  }
  return out;
}

function remapOld(connections: Json, known: (n: unknown) => boolean, to: (n: number) => number): Json {
  const point = (list: Json[]) => list.filter((p) => known(p.entity_id)).map((p) => ({ ...p, entity_id: to(p.entity_id) }));
  return Object.fromEntries(
    Object.entries(connections).map(([side, value]) => [
      side,
      Array.isArray(value) ? point(value) : Object.fromEntries(Object.entries(value as Json).map(([colour, list]) => [colour, point(list as Json[])]))
    ])
  );
}

export type ReplaceKind = 'entity' | 'tile' | 'recipe' | 'module' | 'quality' | 'signal';

/** A signal as blueprints write it: the type is left out for items. */
export const signalName = (s: { type?: string; name: string }) => `${s.type ?? 'item'}:${s.name}`;

// the keys under which an entity holds things that name no signal
const NOT_SIGNALS = new Set(['position', 'items', 'color', 'neighbours', 'connections', 'tags', 'cnsim']);

/** Calls `visit` for every signal written in an entity's settings, replacing it with what is returned. */
function mapSignals(value: Json, visit: (signal: Json) => Json, key?: string): Json {
  if (Array.isArray(value)) return value.map((v) => mapSignals(v, visit, key));
  if (!value || typeof value !== 'object') return value;
  let out: Json = value;
  for (const [k, v] of Object.entries(value)) {
    if (key === undefined && (NOT_SIGNALS.has(k) || k === 'name')) continue;
    const next = mapSignals(v, visit, k);
    if (next !== v) out = { ...out, [k]: next };
  }
  // a signal object, or a filter that carries a signal's name beside its count
  const signalKey = key !== undefined && /signal|^filters?$|^value$|^icon$/.test(key);
  return key !== undefined && typeof out.name === 'string' && (signalKey || 'type' in out) ? visit(out) : out;
}

/** The names in use that a replacement can act on, with how often each appears. */
export function namesIn(bp: Json, kind: ReplaceKind): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  const add = (name: unknown, n = 1) => typeof name === 'string' && counts.set(name, (counts.get(name) ?? 0) + n);
  for (const e of bp.entities ?? []) {
    if (kind === 'entity') add(e.name);
    if (kind === 'recipe') add(e.recipe);
    if (kind === 'module') for (const i of insideOf(e)) add(i.item, i.count);
    if (kind === 'quality') {
      add(e.quality ?? 'normal');
      for (const i of insideOf(e)) if (i.quality !== 'normal') add(i.quality);
    }
    if (kind === 'signal') {
      mapSignals(e, (s) => {
        add(signalName(s));
        return s;
      });
    }
  }
  if (kind === 'tile') for (const t of bp.tiles ?? []) add(t.name);
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

const withQuality = (target: Json, quality: string) => {
  const next = { ...target };
  if (quality === 'normal') delete next.quality;
  else next.quality = quality;
  return next;
};

/**
 * Replaces every use of one name by another. `signal` names are "type:name"; `module` covers whatever a
 * blueprint asks to have inside an entity; `quality` covers entities, recipes, contents and signals.
 */
export function replaceName(bp: Json, kind: ReplaceKind, from: string, to: string): { bp: Json; changed: number } {
  let changed = 0;
  const hit = <T>(value: T): T => {
    changed++;
    return value;
  };
  if (kind === 'tile') {
    const tiles = (bp.tiles ?? []).map((t: Json) => (t.name === from ? hit({ ...t, name: to }) : t));
    return { bp: changed ? { ...bp, tiles } : bp, changed };
  }
  const entities = (bp.entities ?? []).map((e: Json) => {
    if (kind === 'entity') return e.name === from ? hit({ ...e, name: to }) : e;
    if (kind === 'recipe') return e.recipe === from ? hit({ ...e, recipe: to }) : e;
    if (kind === 'module') {
      if (!e.items) return e;
      if (!Array.isArray(e.items)) {
        if (!(from in e.items)) return e;
        const { [from]: count, ...rest } = e.items;
        return hit({ ...e, items: { ...rest, [to]: count + (rest[to] ?? 0) } });
      }
      return { ...e, items: e.items.map((p: Json) => (p.id?.name === from ? hit({ ...p, id: { ...p.id, name: to } }) : p)) };
    }
    if (kind === 'signal') {
      const [type, name] = to.split(':');
      return mapSignals(e, (s) => {
        if (signalName(s) !== from) return s;
        const next: Json = { ...s, name };
        // blueprints leave out the type of items
        if (type === 'item') delete next.type;
        else next.type = type;
        return hit(next);
      });
    }
    // quality
    let next: Json = e;
    if ((e.quality ?? 'normal') === from) next = hit(withQuality(next, to));
    if (e.recipe_quality === from) next = { ...next, recipe_quality: to };
    if (Array.isArray(e.items)) {
      next = { ...next, items: next.items.map((p: Json) => ((p.id?.quality ?? 'normal') === from ? hit({ ...p, id: withQuality(p.id, to) }) : p)) };
    }
    return from === 'normal' ? next : mapSignals(next, (s) => (s.quality === from ? hit(withQuality(s, to)) : s));
  });
  return { bp: changed ? { ...bp, entities } : bp, changed };
}

/** Why a replacement may not fit, if there is a reason. */
export function replaceWarning(kind: ReplaceKind, from: string, to: string): string | undefined {
  if (kind !== 'entity') return undefined;
  const a = ENTITY_SIZES[from];
  const b = ENTITY_SIZES[to];
  if (!b) return `${to} is not an entity this game version places.`;
  if (a && (a[0] !== b[0] || a[1] !== b[1])) return `${to} is ${b[0]}×${b[1]} and ${from} is ${a[0]}×${a[1]}: check that nothing overlaps.`;
  return undefined;
}

export type Strip = 'modules' | 'tiles' | 'descriptions' | 'wires';

export function strip(bp: Json, what: Strip): Json {
  const next: Json = { ...bp };
  const each = (change: (e: Json) => Json) => (next.entities = (bp.entities ?? []).map(change));
  if (what === 'tiles') delete next.tiles;
  if (what === 'modules') each(({ items, ...e }) => e);
  if (what === 'descriptions') each(({ player_description, ...e }) => e);
  if (what === 'wires') {
    delete next.wires;
    if (blueprintMajorVersion(bp) < 2) each(({ connections, neighbours, ...e }) => e);
  }
  return next;
}

export interface Details {
  label?: string;
  description?: string;
  /** Up to four "type:name" signals; empty slots are left out. */
  icons?: (string | undefined)[];
}

export function setDetails(data: Json, details: Details): Json {
  const next: Json = { ...data };
  for (const key of ['label', 'description'] as const) {
    if (details[key] === undefined) continue;
    if (details[key]) next[key] = details[key];
    else delete next[key];
  }
  if (details.icons) {
    const icons = details.icons.slice(0, 4).flatMap((key, i) => {
      if (!key) return [];
      const [type, name] = key.split(':');
      return [{ index: i + 1, signal: type === 'item' ? { name } : { type, name } }];
    });
    if (icons.length) next.icons = icons;
    else delete next.icons;
  }
  return next;
}

const isNumber = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

/** What is wrong with a blueprint object, in words; empty when the game could read its structure. */
export function problemsIn(bp: Json): string[] {
  const out: string[] = [];
  const say = (text: string) => out.length < 12 && out.push(text);
  if (!bp || typeof bp !== 'object' || Array.isArray(bp)) return ['It must be an object.'];
  for (const key of ['entities', 'tiles', 'wires', 'schedules', 'icons', 'blueprints']) {
    if (bp[key] !== undefined && !Array.isArray(bp[key])) say(`"${key}" must be a list.`);
  }
  if (out.length) return out;
  const numbers = new Set<number>();
  (bp.entities ?? []).forEach((e: Json, i: number) => {
    const where = `Entity ${i + 1} of the list`;
    if (typeof e?.name !== 'string') say(`${where} has no "name".`);
    if (!Number.isInteger(e?.entity_number) || e.entity_number < 1) say(`${where} needs a positive "entity_number".`);
    else if (numbers.has(e.entity_number)) say(`${where} repeats entity_number ${e.entity_number}.`);
    else numbers.add(e.entity_number);
    if (!isNumber(e?.position?.x) || !isNumber(e?.position?.y)) say(`${where} needs a "position" with x and y.`);
  });
  (bp.tiles ?? []).forEach((t: Json, i: number) => {
    if (typeof t?.name !== 'string' || !isNumber(t?.position?.x) || !isNumber(t?.position?.y)) say(`Tile ${i + 1} needs a "name" and a "position".`);
  });
  (bp.wires ?? []).forEach((w: Json, i: number) => {
    if (!Array.isArray(w) || w.length !== 4) say(`Wire ${i + 1} must be [entity, connector, entity, connector].`);
    else if (!numbers.has(w[0]) || !numbers.has(w[2])) say(`Wire ${i + 1} goes to an entity that is not there.`);
  });
  return out;
}

/** Where text stops being JSON: the browser's own message does not always say. */
export function jsonErrorAt(text: string): number | undefined {
  const token = /\s*(?:("(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*")|(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)|([{}[\]:,]))/y;
  const open: string[] = [];
  // what may come next
  let expect: 'value' | 'value or ]' | 'key' | 'key or }' | ':' | 'more' = 'value';
  let at = 0;
  for (;;) {
    token.lastIndex = at;
    const found = token.exec(text);
    if (!found) {
      const rest = text.slice(at).search(/\S/);
      return rest < 0 && expect === 'more' && !open.length ? undefined : rest < 0 ? text.length : at + rest;
    }
    const [, string, plain, mark] = found;
    const start = token.lastIndex - (string ?? plain ?? mark).length;
    const value = expect === 'value' || expect === 'value or ]';
    if (string !== undefined && (expect === 'key' || expect === 'key or }')) expect = ':';
    else if ((string !== undefined || plain !== undefined) && value) expect = 'more';
    else if ((mark === '{' || mark === '[') && value) {
      open.push(mark);
      expect = mark === '{' ? 'key or }' : 'value or ]';
    } else if (mark === '}' && open[open.length - 1] === '{' && (expect === 'more' || expect === 'key or }')) {
      open.pop();
      expect = 'more';
    } else if (mark === ']' && open[open.length - 1] === '[' && (expect === 'more' || expect === 'value or ]')) {
      open.pop();
      expect = 'more';
    } else if (mark === ':' && expect === ':') expect = 'value';
    else if (mark === ',' && expect === 'more' && open.length) expect = open[open.length - 1] === '{' ? 'key' : 'value';
    else return start;
    at = token.lastIndex;
  }
}

/** Parses edited text, saying on which line a syntax error is. */
export function parseEdit(text: string): { data: Json } | { error: string } {
  let data: Json;
  try {
    data = JSON.parse(text);
  } catch (e) {
    const at = jsonErrorAt(text);
    const line = at === undefined ? undefined : text.slice(0, at).split('\n').length;
    return { error: `Not valid JSON${line ? ` at line ${line}` : ''}: ${(e as Error).message}` };
  }
  const problems = problemsIn(data);
  return problems.length ? { error: problems.join(' ') } : { data };
}
