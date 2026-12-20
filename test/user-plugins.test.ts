import { describe, expect, it } from 'vitest';
import { pluginData } from '../src/core/mods/plugin-data.js';
import { applyPack, hasBehaviour, removePack } from '../src/core/mods/registry.js';
import { readPack } from '../src/core/mods/pack.js';
import { entityStatus, missingOf, pluginTemplate } from '../src/core/mods/report.js';
import { addPlugin, cleanSignals, driverOf, evaluatePlugin, listPlugins, removePlugin, restorePlugins } from '../src/core/mods/user-plugins.js';
import { createEntity } from '../src/core/entities/factory.js';
import { catalogEntry } from '../src/core/entity-catalog.js';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { ConstantCombinator } from '../src/core/entities/constant-combinator.js';
import { WireConnectorId } from '../src/core/graph/connector.js';

const entity = (name: string, type: string, sim: string, scripted: boolean) => ({ name, label: name, type, sim, scripted, w: 1, h: 2, wired: true });
const pack = readPack({
  format: 1,
  mod: { name: 'up-mod', version: '1.0.0', title: "A mod's title" },
  entities: [entity('up-counter', 'arithmetic-combinator', 'arithmetic', true), entity('up-arm', 'inserter', 'generic', false), entity('up-lamp', 'lamp', 'lamp', false)]
});

const memory = () => {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) };
};

const COUNTER = `export default { mod: 'up-mod', entities: { 'up-counter': {
  state: () => ({ n: 0 }),
  tick({ red, state }) { state.n++; return { 'virtual:signal-A': state.n, 'item:iron-plate': (red['item:iron-plate'] || 0) * 2 }; }
} } };`;

describe('what a plugin can ask about the game', () => {
  it('knows stack sizes and recipes, and hands out copies', () => {
    expect(pluginData.stackSize('item:iron-plate:rare')).toBe(100);
    expect(pluginData.stackSize('virtual:signal-A')).toBeUndefined();
    expect(pluginData.stackSize('constructor')).toBeUndefined();
    const gear = pluginData.recipe('recipe:iron-gear-wheel')!;
    expect(gear).toEqual({ ingredients: { 'item:iron-plate': 2 }, products: { 'item:iron-gear-wheel': 1 } });
    gear.ingredients['item:iron-plate'] = 0;
    expect(pluginData.recipe('iron-gear-wheel')!.ingredients['item:iron-plate']).toBe(2);
    expect(pluginData.recipesFor('item:iron-gear-wheel')).toContain('iron-gear-wheel');
  });

  it('is given to tick()', async () => {
    const driver = driverOf(await evaluatePlugin("export default { mod: 'm', entities: { e: { tick: ({ data }) => ({ 'virtual:signal-S': data.stackSize('item:iron-plate') }) } } };"));
    const world = new SimulationWorld();
    world.addEntity(driver.entities.e(1, { x: 0, y: 0 }, 0));
    world.step();
    expect(world.getEntity(1)!.ownSignals()).toEqual({ 'virtual:signal-S': 100 });
  });
});

describe('what is missing from an imported mod', () => {
  it('says which entities need a plugin and writes a template that runs', async () => {
    applyPack(pack);
    try {
      expect(missingOf(pack).scripted.map((e) => e.name)).toEqual(['up-counter']);
      expect(missingOf(pack).placeholders.map((e) => e.name)).toEqual(['up-arm']);
      const driver = driverOf(await evaluatePlugin(pluginTemplate(pack)));
      expect(driver.mod).toBe('up-mod');
      expect(Object.keys(driver.entities)).toEqual(['up-counter', 'up-arm']);
    } finally {
      removePack('up-mod');
    }
  });
});

describe("a player's plugin", () => {
  it('runs on the board, steps back, and is kept and removed', async () => {
    const store = memory();
    applyPack(pack);
    try {
      expect(await addPlugin(store, 'counter.js', COUNTER)).toBe('up-mod');
      expect(hasBehaviour('up-mod', 'up-counter')).toBe(true);
      expect(entityStatus('up-mod', pack.entities[0])).toBe('plugin');
      expect(catalogEntry('up-counter')?.simulated).toBe(true);

      const world = new SimulationWorld();
      const source = new ConstantCombinator(1, { x: 0, y: 0 }, 4, [{ enabled: true, filters: [{ signal: { type: 'item', name: 'iron-plate' }, count: 21 }] }]);
      world.addEntity(source);
      const counter = createEntity('up-counter', 2, { x: 3, y: 0 });
      world.addEntity(counter);
      world.addWire(source.id, WireConnectorId.CircuitRed, counter.id, WireConnectorId.CombinatorInputRed);
      for (let i = 0; i < 3; i++) world.step();
      expect(counter.summary()).toBe('run by your plugin');
      expect(counter.ownSignals()).toEqual({ 'virtual:signal-A': 3, 'item:iron-plate': 42 });
      world.stepBackward();
      world.step();
      expect(counter.ownSignals()['virtual:signal-A']).toBe(3);

      expect(listPlugins(store).map((p) => p.mod)).toEqual(['up-mod']);
      removePlugin(store, 'up-mod');
      expect(hasBehaviour('up-mod', 'up-counter')).toBe(false);
      await restorePlugins(store);
      expect(hasBehaviour('up-mod', 'up-counter')).toBe(false);
    } finally {
      removePack('up-mod');
    }
  });

  it('refuses what is not a plugin, and puts only real signals on wires', async () => {
    const store = memory();
    await expect(addPlugin(store, 'x.js', 'export default 3')).rejects.toThrow('export default');
    await expect(addPlugin(store, 'x.js', 'const (')).rejects.toThrow('does not run');
    await expect(addPlugin(store, 'x.js', "export default { mod: 'm', entities: { a: {} } }")).rejects.toThrow('tick');
    expect(listPlugins(store)).toEqual([]);
    expect(cleanSignals({ 'virtual:signal-A': 2.9, 'item:wood': 0 })).toEqual({ 'virtual:signal-A': 2 });
    expect(() => cleanSignals({ wood: 1 })).toThrow('not a signal');
  });
});
