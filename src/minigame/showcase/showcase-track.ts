/**
 * The railway under the fCPU showcases in the app. In the game it is laid by script, and the
 * exported demo blueprint has every rail and signal of it: they are copied from there, moved to
 * where the board built in code stands (an entity both have tells how far apart they are).
 */
import { decodeBlueprintString } from '../../core/blueprint/decoder.js';
import { importBlueprint } from '../../core/blueprint/serialize.js';
import { SimulationWorld } from '../../core/engine/simulation-world.js';

const TRACK = new Set(['straight-rail', 'curved-rail-a', 'curved-rail-b', 'rail-signal', 'rail-chain-signal']);
const LANDMARK = 'Power-on';
const firstLine = (text: string | undefined) => (text ?? '').split('\n')[0];

export function layTrack(world: SimulationWorld, demo: string, landmark = LANDMARK): void {
  const bp = decodeBlueprintString(demo.trim()).blueprint!;
  const theirs = bp.entities!.find((e) => firstLine(e.player_description) === landmark);
  const mine = [...world.entities.values()].find((e) => firstLine(e.notes ?? e.customName) === landmark);
  if (!theirs || !mine) throw new Error(`the landmark "${landmark}" is lost: the track cannot be placed`);
  const dx = mine.position.x - theirs.position.x;
  const dy = mine.position.y - theirs.position.y;
  const { entities } = importBlueprint({ ...bp, entities: bp.entities!.filter((e) => TRACK.has(e.name)), wires: [], schedules: [] });
  for (const rail of entities) {
    rail.id = world.getNextEntityId();
    rail.position = { x: rail.position.x + dx, y: rail.position.y + dy };
    world.addEntity(rail);
  }
}
