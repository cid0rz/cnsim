/**
 * A saved board: the circuit with its test cases (SimulationWorld.serialize) plus what the app keeps
 * with it, the probes. The same text is autosaved, kept under a name, written to a file and put in
 * share links.
 */
import { SimulationWorld } from './engine/simulation-world.js';
import type { Probe } from './probes.js';

export interface Board {
  probes: Probe[];
  /** The name the board was last saved or opened as. */
  name?: string;
}

export function packBoard(world: SimulationWorld, board: Board): string {
  const data = JSON.parse(world.serialize());
  if (board.probes.length) data.cnsim_probes = board.probes;
  if (board.name) data.cnsim_name = board.name;
  return JSON.stringify(data);
}

const isObject = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The parsed board; throws when the text is something else, before anything is changed. */
function parse(text: string): Record<string, any> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This is not a CNSim board: the text is not readable.');
  }
  const entities = isObject(data) && data.item === 'blueprint' ? (data.entities ?? []) : null;
  const sound =
    Array.isArray(entities) &&
    entities.every(
      (e: any) => isObject(e) && typeof e.name === 'string' && Number.isInteger(e.entity_number) && Number.isFinite(e.position?.x) && Number.isFinite(e.position?.y)
    );
  if (!sound) throw new Error('This is not a CNSim board.');
  return data as Record<string, any>;
}

/** Probes whose entity is still there; anything malformed is left out. */
function readProbes(raw: unknown, world: SimulationWorld): Probe[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (p: any): p is Probe =>
      isObject(p) &&
      typeof p.id === 'string' &&
      typeof p.color === 'string' &&
      Number.isInteger(p.connectorId) &&
      (p.mode === 'network' || p.mode === 'output' || (p.mode === 'status' && typeof p.status === 'string')) &&
      (p.signal === undefined || typeof p.signal?.name === 'string') &&
      (p.names === undefined || (isObject(p.names) && Object.values(p.names).every((n) => typeof n === 'string'))) &&
      !!world.getEntity(p.entityId as number) &&
      (p.heights === undefined || (isObject(p.heights) && Object.values(p.heights).every((h) => Number.isFinite(h)))) &&
      (p.under === undefined || typeof p.under === 'string')
  );
}

/** The probes and name written in a saved board, without loading its circuit. */
export function boardInfo(text: string): Board {
  const data = parse(text);
  return { probes: Array.isArray(data.cnsim_probes) ? data.cnsim_probes : [], name: typeof data.cnsim_name === 'string' ? data.cnsim_name : undefined };
}

/** Loads a saved board into a world. Throws, leaving the world as it was, if it cannot be read. */
export function openBoard(world: SimulationWorld, text: string): Board {
  const data = parse(text);
  new SimulationWorld().deserialize(text); // a trial run: a failure here must not damage `world`
  world.deserialize(text);
  return { probes: readProbes(data.cnsim_probes, world), name: typeof data.cnsim_name === 'string' ? data.cnsim_name : undefined };
}

/** Whether there is anything in a saved board that would be a loss. */
export function hasContent(text: string): boolean {
  try {
    const data = parse(text);
    return !!data.entities?.length || !!data.cnsim_bench?.cases?.length;
  } catch {
    return false;
  }
}
