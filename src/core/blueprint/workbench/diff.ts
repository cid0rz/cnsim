/** The differences between two blueprints as text that can be read, edited and applied. */
import { importBlueprint, blueprintMajorVersion } from '../serialize.js';
import { compareBlueprints, Comparison } from './compare.js';
import { wireKey } from './board-sync.js';
import { renumber } from './edit.js';

type Json = any;

/** Each line starts with ' ' (kept), '-' (only in the first) or '+' (only in the second). */
export function lineDiff(first: string[], second: string[]): string[] {
  const n = first.length, m = second.length;
  if (n * m > 4_000_000) return [...first.map((l) => `-${l}`), ...second.map((l) => `+${l}`)];
  // longest common run of lines from each pair of positions on
  const common = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) common[i][j] = first[i] === second[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
  }
  const out: string[] = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && first[i] === second[j]) {
      out.push(` ${first[i]}`);
      i++;
      j++;
    } else if (i < n && (j === m || common[i + 1][j] >= common[i][j + 1])) out.push(`-${first[i++]}`);
    else out.push(`+${second[j++]}`);
  }
  return out;
}

const sorted = (v: Json): Json =>
  Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;

/** An entity as text, without its number and the wires 1.1 kept in it. */
function textOf(e: Json): string[] {
  const { entity_number, neighbours, connections, name, position, ...rest } = e;
  return JSON.stringify({ name, position, ...sorted(rest) }, null, 2).split('\n');
}

export interface Hunk {
  id: string;
  kind: 'added' | 'removed' | 'changed' | 'wires';
  /** The entity's number here; for one only in the second, the number it would get. */
  n?: number;
  title: string;
  lines: string[];
}

export interface Changes {
  comparison: Comparison;
  /** The second blueprint laid on the first and numbered like it. */
  other: Json;
  /** Entity numbers, those of the second being the new ones in `other`. */
  added: Set<number>;
  removed: Set<number>;
  changed: Set<number>;
  /** Wire keys (see `wireKey`) only in one of the two. */
  wiresAdded: Set<string>;
  wiresRemoved: Set<string>;
  hunks: Hunk[];
}

/** A blueprint's wires, power wires included. */
function wiresOf(bp: Json): number[][] {
  if (blueprintMajorVersion(bp) >= 2) return bp.wires ?? [];
  return importBlueprint(bp).wires.map((w) => [w.from, w.fromConnector, w.to, w.toConnector]);
}

const WIRE_NAMES: Record<number, string> = { 1: 'red', 2: 'green', 3: 'red out', 4: 'green out', 5: 'copper', 6: 'copper out' };
export const wireText = ([a, ca, b, cb]: number[]) => `#${a} ${WIRE_NAMES[ca] ?? ca} — #${b} ${WIRE_NAMES[cb] ?? cb}`;

export function changesOf(first: Json, second: Json): Changes {
  const comparison = compareBlueprints(first, second);
  const before: Json[] = first.entities ?? [];
  const after: Json[] = second.entities ?? [];

  const numbers = new Map<number, number>(comparison.pairs.map(([a, b]) => [b, a]));
  let next = before.reduce((m, e) => Math.max(m, e.entity_number), 0);
  for (const e of after) if (!numbers.has(e.entity_number)) numbers.set(e.entity_number, ++next);
  const { x, y } = comparison.offset;
  const shift = (p: { x: number; y: number }) => ({ x: p.x + x, y: p.y + y });
  const renumbered = renumber({ ...second, wires: wiresOf(second) }, numbers);
  const other: Json = {
    ...renumbered,
    entities: renumbered.entities.map((e: Json) => ({ ...e, position: shift(e.position) })),
    ...(second.tiles ? { tiles: second.tiles.map((t: Json) => ({ ...t, position: shift(t.position) })) } : {})
  };

  const mine = new Map<number, Json>(before.map((e) => [e.entity_number, e]));
  const theirs = new Map<number, Json>(other.entities.map((e: Json) => [e.entity_number, e]));
  const added = new Set<number>(comparison.added.map((n) => numbers.get(n)!));
  const removed = new Set<number>(comparison.removed);
  const changed = new Set<number>();
  const hunks: Hunk[] = [];
  const title = (e: Json) => `#${e.entity_number} ${e.name} at ${e.position.x}, ${e.position.y}`;

  for (const [n] of comparison.pairs) {
    const a = textOf(mine.get(n)), b = textOf(theirs.get(n));
    if (a.join('\n') === b.join('\n')) continue;
    changed.add(n);
    hunks.push({ id: `changed-${n}`, kind: 'changed', n, title: title(mine.get(n)), lines: lineDiff(a, b) });
  }
  for (const n of added) hunks.push({ id: `added-${n}`, kind: 'added', n, title: title(theirs.get(n)), lines: textOf(theirs.get(n)).map((l) => `+${l}`) });
  for (const n of removed) hunks.push({ id: `removed-${n}`, kind: 'removed', n, title: title(mine.get(n)), lines: textOf(mine.get(n)).map((l) => `-${l}`) });

  const keyed = (list: number[][]) => new Map(list.map((w) => [wireKey(w[0], w[1], w[2], w[3]), w]));
  const here = keyed(wiresOf(first));
  const there = keyed(other.wires ?? []);
  const wiresAdded = new Set([...there.keys()].filter((k) => !here.has(k)));
  const wiresRemoved = new Set([...here.keys()].filter((k) => !there.has(k)));
  // a rewired entity is a modified one, even with every setting the same
  const paired = new Set(comparison.pairs.map(([n]) => n));
  for (const w of [...[...wiresAdded].map((k) => there.get(k)!), ...[...wiresRemoved].map((k) => here.get(k)!)]) {
    for (const n of [w[0], w[2]]) if (paired.has(n)) changed.add(n);
  }
  if (wiresAdded.size || wiresRemoved.size) {
    const line = (w: number[]) => JSON.stringify(w);
    hunks.push({
      id: 'wires',
      kind: 'wires',
      title: 'Wires, as [entity, connector, entity, connector]',
      lines: [...[...wiresRemoved].map((k) => `-${line(here.get(k)!)}`), ...[...wiresAdded].map((k) => `+${line(there.get(k)!)}`)]
    });
  }

  return { comparison, other, added, removed, changed, wiresAdded, wiresRemoved, hunks };
}

const without = (bp: Json, n: number): Json => {
  const left = (bp.entities ?? []).filter((e: Json) => e.entity_number !== n);
  return renumber({ ...bp, entities: left }, new Map(left.map((e: Json) => [e.entity_number, e.entity_number])));
};

/**
 * The blueprint with a hunk applied, as written or as edited. An entity's hunk gives what the entity
 * becomes: its lines without the '-' ones, nothing left meaning no entity. In the wires hunk '+'
 * lines are added and '-' lines removed.
 */
export function applyHunk(bp: Json, hunk: Hunk, text = hunk.lines.join('\n')): Json {
  const lines = text.split('\n');
  if (hunk.kind === 'wires') {
    if (blueprintMajorVersion(bp) < 2) throw new Error('The wires of a 1.1 blueprint cannot be changed here.');
    const known = new Set((bp.entities ?? []).map((e: Json) => e.entity_number));
    const wires = new Map<string, number[]>((bp.wires ?? []).map((w: number[]) => [wireKey(w[0], w[1], w[2], w[3]), w]));
    for (const raw of lines) {
      const sign = raw[0];
      if (sign !== '+' && sign !== '-') continue;
      let w: any;
      try {
        w = JSON.parse(raw.slice(1).trim().replace(/,$/, ''));
      } catch {
        w = null;
      }
      if (!Array.isArray(w) || w.length !== 4 || !w.every(Number.isInteger)) throw new Error(`Not a wire: ${raw.slice(1)}`);
      const key = wireKey(w[0], w[1], w[2], w[3]);
      if (sign === '-') wires.delete(key);
      else if (!known.has(w[0]) || !known.has(w[2])) throw new Error(`${wireText(w)} joins an entity that is not here: apply its change first.`);
      else wires.set(key, w);
    }
    const out: Json = { ...bp, wires: [...wires.values()] };
    if (!out.wires.length) delete out.wires;
    return out;
  }

  const kept = lines.filter((l) => !l.startsWith('-')).map((l) => (l.startsWith('+') || l.startsWith(' ') ? l.slice(1) : l));
  const json = kept.join('\n').trim();
  if (!json) return without(bp, hunk.n!);
  let entity: Json;
  try {
    entity = JSON.parse(json);
  } catch (e) {
    throw new Error(`${hunk.title}: not valid JSON (${(e as Error).message}).`);
  }
  if (typeof entity?.name !== 'string' || !Number.isFinite(entity.position?.x) || !Number.isFinite(entity.position?.y)) {
    throw new Error(`${hunk.title}: an entity needs a name and a position with x and y.`);
  }
  const entities: Json[] = bp.entities ?? [];
  const old = entities.find((e) => e.entity_number === hunk.n);
  const { entity_number, neighbours, connections, ...rest } = entity;
  const next = { ...(old?.neighbours && { neighbours: old.neighbours }), ...(old?.connections && { connections: old.connections }), entity_number: hunk.n, ...rest };
  return { ...bp, entities: old ? entities.map((e) => (e === old ? next : e)) : [...entities, next] };
}

/** Every hunk at once: entities first, so that the wires find them. */
export function applyAll(bp: Json, hunks: Hunk[], edited: Record<string, string> = {}): Json {
  const order = { changed: 0, added: 1, removed: 2, wires: 3 };
  return [...hunks].sort((a, b) => order[a.kind] - order[b.kind]).reduce((now, hunk) => applyHunk(now, hunk, edited[hunk.id]), bp);
}

/**
 * One entity's change from the other blueprint, as a right click on it applies it: the entity is
 * added, removed or set up as there, and its wires follow (those to entities not here wait until
 * they are added too). Undefined when the entity is the same in both.
 */
export function applyEntityChange(bp: Json, changes: Changes, n: number): { bp: Json; done: string } | undefined {
  const hunk = changes.hunks.find((h) => h.n === n && h.kind !== 'wires');
  const wires = changes.hunks.find((h) => h.kind === 'wires');
  if (!hunk && !wires?.lines.some((l) => touches(l, n))) return undefined;
  let out = hunk ? applyHunk(bp, hunk) : bp;
  if (wires && blueprintMajorVersion(out) >= 2) {
    const here = new Set((out.entities ?? []).map((e: Json) => e.entity_number));
    const lines = wires.lines.filter((l) => {
      if (!touches(l, n)) return false;
      if (l[0] === '-') return true;
      const w = JSON.parse(l.slice(1));
      return here.has(w[0]) && here.has(w[2]);
    });
    if (lines.length) out = applyHunk(out, { ...wires, lines });
  }
  const verb = !hunk ? 'Rewired' : hunk.kind === 'added' ? 'Added' : hunk.kind === 'removed' ? 'Removed' : 'Set up as there';
  return { bp: out, done: `${verb}: ${hunk?.title ?? `#${n}`}. Undo brings it back.` };
}

/** Whether a line of the wires hunk joins entity `n`. */
function touches(line: string, n: number): boolean {
  if (line[0] !== '+' && line[0] !== '-') return false;
  const w = JSON.parse(line.slice(1));
  return w[0] === n || w[2] === n;
}
