import { describe, expect, it } from 'vitest';
import { documentString, findNode, listNodes, nodeString, openDocument } from '../src/core/blueprint/workbench/document.js';
import { contentsCsv, contentsOf, stacksFor, trainPlan } from '../src/core/blueprint/workbench/contents.js';
import { NO_ORDER_CHANGES, orderLines, orderString } from '../src/core/blueprint/workbench/order.js';
import { BLUEPRINT_VERSION_2_0 } from '../src/core/blueprint/serialize.js';
import { encodeBlueprintString } from '../src/core/blueprint/decoder.js';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { ConstantCombinator } from '../src/core/entities/constant-combinator.js';

const bp = {
  item: 'blueprint',
  label: 'Parts',
  version: BLUEPRINT_VERSION_2_0,
  entities: [
    { entity_number: 1, name: 'assembling-machine-2', position: { x: 0.5, y: 0.5 }, recipe: 'iron-gear-wheel', items: [{ id: { name: 'speed-module', quality: 'rare' }, items: { in_inventory: [{ inventory: 4, stack: 0 }, { inventory: 4, stack: 1 }] } }] },
    { entity_number: 2, name: 'curved-rail-a', position: { x: 10, y: 0 } },
    { entity_number: 3, name: 'straight-rail', position: { x: 14, y: 0 } },
    { entity_number: 4, name: 'inserter', position: { x: 2.5, y: 0.5 }, quality: 'uncommon' },
    { entity_number: 5, name: 'mod-thing', position: { x: 5.5, y: 0.5 } }
  ],
  tiles: [
    { name: 'stone-path', position: { x: 0, y: 3 } },
    { name: 'stone-path', position: { x: 1, y: 3 } },
    { name: 'refined-hazard-concrete-left', position: { x: 2, y: 3 } }
  ],
  schedules: [{ locomotives: [1], schedule: {} }]
};
const book = { blueprint_book: { label: 'Book', item: 'blueprint-book', blueprints: [{ index: 0, blueprint: bp }, { index: 1, blueprint_book: { label: 'Inner', blueprints: [{ index: 0, blueprint: { label: 'Deep', entities: [] } }] } }] } };

const countOf = (key: string) => contentsOf(bp).rows.find((r) => r.key === key)?.count;

describe('blueprint workbench: documents', () => {
  it('lists the books and blueprints and keeps everything it was given', () => {
    const root = openDocument(encodeBlueprintString(book));
    expect(listNodes(root).map((n) => [n.path.join('.'), n.label])).toEqual([['', 'Book'], ['0', 'Parts'], ['1', 'Inner'], ['1.0', 'Deep']]);
    expect(openDocument(documentString(root))).toEqual(book);
    expect(openDocument(nodeString(findNode(root, [0])!))).toEqual({ blueprint: bp });
  });
  it('refuses text that is no blueprint', () => {
    expect(() => openDocument('{"hello": 1}')).toThrow(/not a blueprint/);
  });
});

describe('blueprint workbench: contents', () => {
  it('counts the items that place entities and tiles, and what goes inside', () => {
    expect(countOf('rail')).toBe(4);
    expect(countOf('assembling-machine-2')).toBe(1);
    expect(countOf('inserter:uncommon')).toBe(1);
    expect(countOf('speed-module:rare')).toBe(2);
    expect(countOf('stone-brick')).toBe(2);
    expect(countOf('refined-hazard-concrete')).toBe(1);
    const c = contentsOf(bp);
    expect(c.unknown).toEqual([{ kind: 'entity', name: 'mod-thing', count: 1 }]);
    expect(c.rows.find((r) => r.item === 'speed-module')!.from).toEqual({ entity: 0, tile: 0, inside: 2, stored: 0 });
    expect(contentsCsv(c)).toContain('rail,normal,4,1,4,0,0,0');
  });
  it('reads the item requests and renames of a 1.1 blueprint', () => {
    const c = contentsOf({ version: 281479275675648, entities: [{ entity_number: 1, name: 'stack-inserter', position: { x: 0, y: 0 }, items: { 'speed-module': 2 } }] });
    expect(c.legacy).toBe(true);
    expect(c.rows.map((r) => [r.item, r.count])).toEqual([['speed-module', 2], ['bulk-inserter', 1]]);
  });
  it('keeps modules and fuels apart from other stored contents', () => {
    const plan = (item: string, inventory: number, count: number) => ({ id: { name: item }, items: { in_inventory: [{ inventory, stack: 0, count }] } });
    const c = contentsOf({
      version: BLUEPRINT_VERSION_2_0,
      entities: [
        { entity_number: 1, name: 'steel-chest', position: { x: 0, y: 0 }, items: [plan('coal', 1, 7), plan('iron-plate', 1, 9)] },
        { entity_number: 2, name: 'stone-furnace', position: { x: 2, y: 0 }, items: [plan('coal', 1, 3)] }
      ]
    });
    expect(c.rows.find((r) => r.item === 'coal')).toMatchObject({ count: 10, from: { inside: 10, stored: 0 } });
    expect(c.rows.find((r) => r.item === 'iron-plate')).toMatchObject({ count: 9, from: { inside: 0, stored: 9 } });
    const without = orderLines(c, { ...NO_ORDER_CHANGES, stored: false });
    expect(without.map((l) => l.item)).not.toContain('iron-plate');
  });
  it('plans wagons by whole stacks', () => {
    expect(stacksFor('rail', 101)).toBe(2);
    expect(trainPlan([{ item: 'rail', count: 4001 }], 'normal', 2)).toEqual({ stacks: 41, slotsPerWagon: 40, wagons: 2, trains: 1 });
    expect(trainPlan([{ item: 'rail', count: 4001 }], 'legendary', 1).trains).toBe(1);
    expect(trainPlan([], 'normal', 2).trains).toBe(0);
  });
});

describe('blueprint workbench: order', () => {
  it('multiplies, excludes, adds and subtracts stock', () => {
    const lines = orderLines(contentsOf(bp), { copies: 3, excluded: ['inserter:uncommon'], extras: [{ item: 'rail', quality: 'normal', count: 5 }], have: { 'stone-brick': 4, 'assembling-machine-2': 10 } });
    const of = (key: string) => lines.find((l) => l.key === key)!;
    expect(of('rail')).toMatchObject({ needed: 17, count: 17 });
    expect(of('stone-brick')).toMatchObject({ needed: 6, count: 2 });
    expect(of('assembling-machine-2').count).toBe(0);
    expect(of('inserter:uncommon')).toMatchObject({ excluded: true, count: 0 });
  });
  it('is a constant combinator the board reads back', () => {
    const world = new SimulationWorld();
    world.loadBlueprint(orderString(orderLines(contentsOf(bp), NO_ORDER_CHANGES), 'Order: Parts'));
    const [combinator] = [...world.entities.values()] as ConstantCombinator[];
    expect(combinator.customName).toBe('Order: Parts');
    expect(combinator.getEmittedSignals()).toMatchObject({ 'item:rail': 4, 'item:speed-module:rare': 2, 'item:stone-brick': 2 });
  });
});
