/**
 * Copying the settings of one entity onto another, as the game's Shift+right click and Shift+left
 * click do. The settings travel in their blueprint form, so everything an export would keep is copied.
 */
import { SimulationWorld } from './simulation-world.js';
import { BaseEntity } from '../entities/base-entity.js';
import { StorageChest } from '../entities/storage-chest.js';
import { exportBlueprint, importBlueprint } from '../blueprint/serialize.js';
import { normalizeSignal } from '../types/signal.js';

export interface Settings {
  name: string;
  kind: BaseEntity['kind'];
  /** The entity as a blueprint has it. */
  data: any;
}

/** What belongs to the entity itself and not to its settings. */
const OWN = ['entity_number', 'name', 'position', 'direction', 'quality', 'mirror', 'wires', 'neighbours', 'tags'];

const asData = (e: BaseEntity): any => exportBlueprint([e], [], { includeSimState: true, preserveIds: true }).entities![0];

export function copySettings(source: BaseEntity): Settings {
  return { name: source.name, kind: source.kind, data: JSON.parse(JSON.stringify(asData(source))) };
}

/** Same sort of entity: any chest takes another chest's settings; placeholders only their own kind. */
export function takesSettings(settings: Settings, target: BaseEntity): boolean {
  return settings.name === target.name || (settings.kind === target.kind && target.kind !== 'generic');
}

/**
 * Gives an entity the copied settings, keeping its place, facing and wires. Returns whether it could:
 * not onto another sort of entity, nor onto a locked fixture.
 */
export function pasteSettings(world: SimulationWorld, settings: Settings, targetId: number): boolean {
  const target = world.getEntity(targetId);
  if (!target || target.locked || !takesSettings(settings, target)) return false;
  const mine = asData(target);
  const merged: any = {};
  for (const [key, value] of Object.entries(settings.data)) if (!OWN.includes(key)) merged[key] = value;
  for (const key of OWN) if (mine[key] !== undefined) merged[key] = mine[key];
  merged.cnsim = settings.data.cnsim ? { ...settings.data.cnsim, locked: undefined } : undefined;
  const next = importBlueprint({ item: 'blueprint', entities: [JSON.parse(JSON.stringify(merged))] }).entities[0];
  if (!next) return false;
  next.id = target.id;
  next.position = { ...target.position };
  next.direction = target.direction;
  const contents = merged.cnsim?.inventory;
  if (next instanceof StorageChest) {
    next.inventory = (contents ?? []).map((i: any) => ({ signal: normalizeSignal(i.signal)!, count: i.count })).filter((i: any) => i.signal);
    next.commitOutputs();
  }
  // a combinator keeps what it is putting out until its next tick, as in the game
  if (!next.isStaticSource) next.setActiveOutputs(new Map(target.getAllActiveOutputs().map((o) => [o.connectorId, o.signals])));
  world.entities.set(next.id, next);
  world.touch();
  return true;
}
