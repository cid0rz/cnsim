/** What an imported mod cannot do here, why, and how to fix it. */
import type { ModPack, ModPackEntity } from './pack.js';
import { hasBehaviour } from './registry.js';

export type EntityStatus = 'simulated' | 'plugin' | 'scripted' | 'placeholder' | 'unwired';

export function entityStatus(mod: string, e: ModPackEntity): EntityStatus {
  if (!e.wired) return 'unwired';
  if (hasBehaviour(mod, e.name)) return 'plugin';
  if (e.scripted) return 'scripted';
  return e.sim === 'generic' ? 'placeholder' : 'simulated';
}

export function missingOf(pack: ModPack) {
  const by = (s: EntityStatus) => pack.entities.filter((e) => entityStatus(pack.mod.name, e) === s);
  return {
    /** Do nothing without a plugin, though the mod would make them work. */
    scripted: by('scripted'),
    /** Of a kind the simulator has no behaviour for: wired, but nothing comes out. */
    placeholders: by('placeholder')
  };
}

/** A plugin to start from, with every entity of the mod that does nothing yet. */
export function pluginTemplate(pack: ModPack): string {
  const { scripted, placeholders } = missingOf(pack);
  const q = (s: string) => `'${s.replace(/[\\']/g, '\\$&')}'`;
  const block = (e: ModPackEntity) =>
    [
      `    // ${e.label.replace(/\s+/g, ' ')} (${e.type}, ${e.w}x${e.h})`,
      `    ${q(e.name)}: {`,
      `      state: () => ({}),`,
      `      tick({ red, green, state, tick, settings, data }) {`,
      `        // Write here what the mod does with it. This passes on what comes in on the red wire.`,
      `        return { ...red };`,
      `      }`,
      `    }`
    ].join('\n');
  const all = [...scripted, ...placeholders];
  return `// CNSim plugin for ${pack.mod.title.replace(/\s+/g, ' ')} (${pack.mod.name} ${pack.mod.version}).
// Add it in CNSim: Mods > Plugins > Add plugin file. Plain JavaScript, no imports.
// Signals are written "type:name": 'item:iron-plate', 'virtual:signal-A', 'fluid:water'.
export default {
  mod: ${q(pack.mod.name)},
  entities: {
${all.map(block).join(',\n')}
  }
};
`;
}
