/** The imported packs, kept in the browser: applied again each time the app opens. */
import type { Store } from '../board-store.js';
import { ModPack, readPack } from './pack.js';
import { applyPack, removePack } from './registry.js';

export const PACKS_KEY = 'cnsim.modpacks.v1';

export function listPacks(store: Store): ModPack[] {
  try {
    const raw = JSON.parse(store.getItem(PACKS_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((p) => {
      try {
        return [readPack(p)];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

/** Keeps a pack in place of the one of the same mod and applies it. Throws when the browser will not store it. */
export function savePack(store: Store, pack: ModPack): void {
  const all = listPacks(store).filter((p) => p.mod.name !== pack.mod.name);
  all.push(pack);
  store.setItem(PACKS_KEY, JSON.stringify(all));
  applyPack(pack);
}

export function deletePack(store: Store, mod: string): void {
  store.setItem(PACKS_KEY, JSON.stringify(listPacks(store).filter((p) => p.mod.name !== mod)));
  removePack(mod);
}

/** Applies every kept pack: called once when the app starts, before any board is opened. */
export function restorePacks(store: Store): ModPack[] {
  const all = listPacks(store);
  for (const p of all) applyPack(p);
  return all;
}
