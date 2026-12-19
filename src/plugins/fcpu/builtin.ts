/**
 * The few facts about the mod's combinator that the simulator needs to place it on a board (its name
 * and size), for boards that carry fCPU programs, such as the CTS showcase, when the player has not
 * imported the mod. A pack imported from the player's own copy replaces it and brings the pictures.
 * Nothing here comes from the mod's files.
 */
import { appliedPacks, applyPack } from '../../core/mods/registry.js';
import { readPack } from '../../core/mods/pack.js';

export const FCPU_STAND_IN = readPack({
  format: 1,
  mod: { name: 'fcpu', version: '0', title: 'fCPU (stand-in)' },
  entities: [{ name: 'fcpu', label: 'Programmable combinator', type: 'arithmetic-combinator', w: 2, h: 2, category: 'logic', sim: 'arithmetic', wired: true, rotatable: true, scripted: true }],
  notes: ['Placeholder made by the simulator so that boards with fCPU programs open. Import the fCPU mod to get its pictures.']
});

/** Makes sure the fCPU can be placed: the player's own import when there is one, else the stand-in. */
export function ensureFcpu(): void {
  if (!appliedPacks().some((p) => p.mod.name === 'fcpu')) applyPack(FCPU_STAND_IN);
}
