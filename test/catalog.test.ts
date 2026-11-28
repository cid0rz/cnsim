import { describe, it, expect } from 'vitest';
import { ENTITY_CATALOG, isWireable, catalogEntry, enableBehavior } from '../src/core/entity-catalog.js';
import { createEntity } from '../src/core/entities/factory.js';
import { footprintFor, pins, terminals } from '../src/core/geometry.js';
import { importBlueprint, exportBlueprint } from '../src/core/blueprint/serialize.js';
import { GenericEntity } from '../src/core/entities/passive.js';
import { StorageChest } from '../src/core/entities/storage-chest.js';

describe('entity catalogue', () => {
  it('has unique names and sane sizes', () => {
    const names = ENTITY_CATALOG.map((e) => e.name);
    expect(new Set(names).size).toBe(names.length);
    for (const e of ENTITY_CATALOG) {
      expect(e.w).toBeGreaterThan(0);
      expect(e.h).toBeGreaterThan(0);
    }
  });

  it('swaps footprint when a non-square entity faces east/west', () => {
    expect(footprintFor('splitter', 0)).toEqual({ w: 2, h: 1 });
    expect(footprintFor('splitter', 4)).toEqual({ w: 1, h: 2 });
    expect(footprintFor('assembling-machine-2', 4)).toEqual({ w: 3, h: 3 });
    expect(footprintFor('rocket-silo', 0)).toEqual({ w: 9, h: 9 });
    expect(footprintFor('arithmetic-combinator', 0)).toEqual({ w: 1, h: 2 });
    expect(footprintFor('some-modded-thing', 0)).toEqual({ w: 1, h: 1 });
  });

  it('only entities with a circuit connector have pins', () => {
    expect(isWireable('inserter')).toBe(true);
    expect(isWireable('train-stop')).toBe(true);
    expect(isWireable('straight-rail')).toBe(false);
    expect(isWireable('splitter')).toBe(true); // since Factorio 2.1
    expect(isWireable('gate')).toBe(false); // gates are wired through walls
    expect(isWireable('unknown-mod-entity')).toBe(true);
    expect(pins(createEntity('inserter', 1, { x: 0.5, y: 0.5 }))).toHaveLength(2);
    expect(pins(createEntity('straight-rail', 2, { x: 1, y: 1 }))).toHaveLength(0);
    expect(terminals(createEntity('gate', 3, { x: 0.5, y: 0.5 }))).toHaveLength(0);
  });

  it('offers enable conditions only where the game keeps them', () => {
    for (const name of ['foundry', 'stack-inserter', 'boiler', 'land-mine', 'turbo-transport-belt']) expect(enableBehavior(name)?.kind, name).toBe('enable');
    for (const name of ['lab', 'biolab', 'splitter', 'roboport', 'gate']) expect(enableBehavior(name), name).toBeUndefined();
  });

  it('logistic chests behave like chests', () => {
    expect(createEntity('requester-chest', 1, { x: 0.5, y: 0.5 })).toBeInstanceOf(StorageChest);
  });

  it('rotatable flag follows the catalogue for placeholders', () => {
    expect(createEntity('inserter', 1, { x: 0.5, y: 0.5 }).rotatable).toBe(true);
    expect(createEntity('assembling-machine-1', 2, { x: 1.5, y: 1.5 }).rotatable).toBe(false);
    expect(catalogEntry('inserter')?.cn).toBeTruthy();
  });

  it('keeps wired placeholder entities and their settings through a blueprint round trip', () => {
    const bp: any = {
      blueprint: {
        entities: [
          { entity_number: 1, name: 'constant-combinator', position: { x: 0.5, y: 0.5 } },
          { entity_number: 2, name: 'inserter', position: { x: 2.5, y: 0.5 }, direction: 4, control_behavior: { circuit_enable_disable: true } },
          { entity_number: 3, name: 'train-stop', position: { x: 5, y: 2 }, station: 'Mine' }
        ],
        wires: [[1, 1, 2, 1]],
        item: 'blueprint',
        version: 562949954076673
      }
    };
    const { entities, wires } = importBlueprint(bp.blueprint);
    expect(entities.find((e) => e.name === 'inserter')).toBeInstanceOf(GenericEntity);
    expect(wires).toHaveLength(1);
    const out = exportBlueprint(entities, wires.map((w) => ({ fromEntityId: w.from, fromConnectorId: w.fromConnector, toEntityId: w.to, toConnectorId: w.toConnector })));
    const ins = out.entities!.find((e: any) => e.name === 'inserter') as any;
    // the old spelling is still read, and rewritten to the one the game understands
    expect(ins.control_behavior.circuit_enabled).toBe(true);
    expect(ins.control_behavior.circuit_enable_disable).toBeUndefined();
    expect(ins.direction).toBe(4);
    expect((out.entities!.find((e: any) => e.name === 'train-stop') as any).station).toBe('Mine');
    expect(out.wires).toHaveLength(1);
  });
});
