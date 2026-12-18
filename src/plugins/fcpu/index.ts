/**
 * The fCPU plugin: what the mod "fcpu" does with its programmable combinator, for the simulator.
 * Written from the mod's public readme; none of the mod's own code or pictures are used or shipped.
 * The mod: https://mods.factorio.com/mod/fcpu
 */
import { registerDriver } from '../../core/mods/registry.js';
import { FcpuEntity } from './entity.js';

registerDriver({ mod: 'fcpu', entities: { fcpu: (id, position, direction) => new FcpuEntity(id, 'fcpu', position, direction) } });

export { FcpuEntity };
