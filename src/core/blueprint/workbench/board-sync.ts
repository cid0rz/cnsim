/**
 * A blueprint shown on a board and edited there. The board models only part of what a blueprint
 * holds, so edits are written back as differences: whatever nobody touched stays exactly as it was.
 */
import { SimulationWorld } from '../../engine/simulation-world.js';
import { BaseEntity } from '../../entities/base-entity.js';
import { blueprintMajorVersion, exportBlueprint } from '../serialize.js';
import { renumber } from './edit.js';

type Json = any;

export interface BoardView {
  world: SimulationWorld;
  /** The blueprint as the board shows it now. */
  bp: Json;
  /** 1.1 blueprints are shown but not edited here: their wires and directions are written another way. */
  editable: boolean;
  /** How the board would write each entity and wire as of `bp`: what differs later was edited. */
  entities: Map<number, Json>;
  wires: Set<string>;
}

/** The same for a wire whichever of its ends comes first. */
export function wireKey(a: number, ca: number, b: number, cb: number): string {
  return a < b || (a === b && ca <= cb) ? `${a}:${ca}-${b}:${cb}` : `${b}:${cb}-${a}:${ca}`;
}

const asWritten = (e: BaseEntity): Json => exportBlueprint([e], [], { preserveIds: true }).entities![0];

function remember(view: BoardView): void {
  view.entities = new Map([...view.world.entities.values()].map((e) => [e.id, structuredClone(asWritten(e))]));
  view.wires = new Set(view.world.getAllWires().map((w) => wireKey(w.fromEntityId, w.fromConnectorId, w.toEntityId, w.toConnectorId)));
}

/** A board holding a blueprint's entities and wires. */
export function boardWorld(bp: Json): SimulationWorld {
  const world = new SimulationWorld();
  if (bp.entities?.length) {
    // without schedules the cars stay ordinary entities that can be picked and moved
    const { schedules, stock_connections, cnsim_trains, ...plain } = bp;
    world.loadBlueprintData(structuredClone(plain));
    world.touch();
  }
  return world;
}

export function openBoardView(bp: Json): BoardView {
  const view: BoardView = { world: boardWorld(bp), bp, editable: !bp.entities?.length || blueprintMajorVersion(bp) >= 2, entities: new Map(), wires: new Set() };
  remember(view);
  return view;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** `original` with the keys that differ between `before` and `now` taken from `now`. */
function patched(original: Json, before: Json, now: Json, nested?: string): Json {
  const out: Json = { ...original };
  for (const key of new Set([...Object.keys(before), ...Object.keys(now)])) {
    if (same(before[key], now[key])) continue;
    if (key === nested && isObject(now[key])) {
      out[key] = patched(isObject(original[key]) ? original[key] : {}, isObject(before[key]) ? before[key] : {}, now[key]);
    } else if (now[key] === undefined) delete out[key];
    else out[key] = structuredClone(now[key]);
    if (key === nested && isObject(out[key]) && !Object.keys(out[key]).length) delete out[key];
  }
  return out;
}

/** The blueprint with the board's edits written into it; the same object when there are none. */
export function readBoard(view: BoardView): Json {
  const { world, bp } = view;
  if (!view.editable) return bp;
  let changed = false;

  let out: Json = bp;
  const originals: Json[] = bp.entities ?? [];
  if (originals.some((e) => !world.entities.has(e.entity_number))) {
    const left = originals.filter((e) => world.entities.has(e.entity_number));
    out = renumber({ ...bp, entities: left }, new Map(left.map((e) => [e.entity_number, e.entity_number])));
    changed = true;
  }

  const entities: Json[] = (out.entities ?? []).map((original: Json) => {
    const entity = world.getEntity(original.entity_number)!;
    const before = view.entities.get(original.entity_number);
    const now = asWritten(entity);
    if (!before || same(before, now)) return original;
    changed = true;
    return patched(original, before, now, 'control_behavior');
  });
  const known = new Set(originals.map((e) => e.entity_number));
  for (const e of world.entities.values()) {
    if (known.has(e.id)) continue;
    entities.push(structuredClone(asWritten(e)));
    changed = true;
  }

  const wires = new Map(
    world.getAllWires().map((w) => [wireKey(w.fromEntityId, w.fromConnectorId, w.toEntityId, w.toConnectorId), [w.fromEntityId, w.fromConnectorId, w.toEntityId, w.toConnectorId]])
  );
  let list: number[][] | undefined = out.wires;
  if (wires.size !== view.wires.size || [...wires.keys()].some((k) => !view.wires.has(k))) {
    changed = true;
    const had = new Set<string>();
    // wires the board does not model (power) stay; the others stay while they are on the board
    list = ((out.wires ?? []) as number[][]).filter(([a, ca, b, cb]) => {
      const key = wireKey(a, ca, b, cb);
      had.add(key);
      return wires.has(key) || !view.wires.has(key);
    });
    for (const [key, w] of wires) if (!had.has(key)) list.push(w);
  }

  if (!changed) return bp;
  const result: Json = { ...out, entities };
  if (list?.length) result.wires = list;
  else delete result.wires;
  return result;
}

/** Takes the board's edits into the view; returns the blueprint, or null when nothing changed. */
export function commitBoard(view: BoardView): Json | null {
  const next = readBoard(view);
  if (next === view.bp) return null;
  view.bp = next;
  remember(view);
  return next;
}
