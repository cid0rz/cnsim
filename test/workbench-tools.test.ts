import { describe, expect, it } from 'vitest';
import { gridOf, moveEntities, overlapping, rotateEntities, tileBlueprint, tileStep } from '../src/core/blueprint/workbench/arrange.js';
import { breakdown, PLATE_LEVEL, recipeFor } from '../src/core/blueprint/workbench/ingredients.js';
import { compareBlueprints } from '../src/core/blueprint/workbench/compare.js';
import { problemsIn } from '../src/core/blueprint/workbench/edit.js';
import { layoutOf } from '../src/core/blueprint/workbench/layout.js';
import { RECIPES } from '../src/core/types/recipe-data.js';
import { BLUEPRINT_VERSION_2_0 } from '../src/core/blueprint/serialize.js';

const bp = () => ({
  version: BLUEPRINT_VERSION_2_0,
  'snap-to-grid': { x: 4, y: 4 },
  entities: [
    { entity_number: 1, name: 'assembling-machine-1', position: { x: 1.5, y: 1.5 } },
    { entity_number: 2, name: 'inserter', position: { x: 3.5, y: 1.5 }, direction: 4 },
    { entity_number: 3, name: 'arithmetic-combinator', position: { x: 4.5, y: 1 } }
  ],
  tiles: [{ name: 'stone-path', position: { x: 0, y: 0 } }],
  wires: [[2, 1, 3, 1]]
});
const all = new Set([1, 2, 3]);

describe('blueprint workbench: arranging', () => {
  it('moves what is chosen and tells when it lands on something', () => {
    const moved = moveEntities(bp(), new Set([2]), -1, 0);
    expect(moved.entities[1].position).toEqual({ x: 2.5, y: 1.5 });
    expect(overlapping(bp(), new Set([2]))).toBe(0);
    expect(overlapping(moved, new Set([2]))).toBe(1);
  });
  it('turns on the grid, and four turns give the same shape', () => {
    const once = rotateEntities(bp(), all);
    const boxes = layoutOf(once).boxes;
    expect(boxes.every((b) => Number.isInteger(b.x0) && Number.isInteger(b.y0))).toBe(true);
    expect(boxes[2].x1 - boxes[2].x0).toBe(2);
    expect(once.entities[1].direction).toBe(8);
    expect(overlapping(once, all)).toBe(0);
    let four: any = bp();
    for (let i = 0; i < 4; i++) four = rotateEntities(four, all);
    // the middle is rounded to the grid, so the whole group may end up a tile aside
    const shape = (b: any) => b.entities.map((e: any) => ({ ...e, position: { x: e.position.x - b.entities[0].position.x, y: e.position.y - b.entities[0].position.y } }));
    expect(shape(four)).toEqual(shape(bp()));
  });
  it('turns trains by orientation and keeps rails on their grid', () => {
    const train = { version: BLUEPRINT_VERSION_2_0, entities: [{ entity_number: 1, name: 'locomotive', position: { x: 5, y: 1 }, orientation: 0.75 }, { entity_number: 2, name: 'straight-rail', position: { x: 11, y: 3 } }] };
    const turned = rotateEntities(train, new Set([1, 2]));
    expect(turned.entities[0].orientation).toBe(0);
    expect(Math.abs(turned.entities[1].position.x % 2)).toBe(1);
    expect(gridOf(['inserter'])).toBe(1);
    expect(gridOf(['inserter', 'rail-signal'])).toBe(2);
  });
  it('repeats a blueprint with its wires', () => {
    expect(tileStep(bp())).toEqual({ x: 5, y: 3, grid: 1 });
    const tiled = tileBlueprint(bp(), 3, 2, 1, 0);
    expect(tiled.entities).toHaveLength(18);
    expect(tiled.wires).toHaveLength(6);
    expect(tiled.wires[1]).toEqual([5, 1, 6, 1]);
    expect(tiled.tiles).toHaveLength(6);
    expect(tiled.entities[17].position).toEqual({ x: 4.5 + 12, y: 4 });
    expect(tiled['snap-to-grid']).toBeUndefined();
    expect(problemsIn(tiled)).toEqual([]);
    expect(overlapping(tiled, new Set(tiled.entities.map((e: any) => e.entity_number)))).toBe(0);
    expect(() => tileBlueprint(bp(), 1000, 1000)).toThrow(/too large/);
  });
});

describe('blueprint workbench: ingredients', () => {
  it('adds up the parts of the parts, in whole crafts', () => {
    const result = breakdown([{ item: 'electronic-circuit', amount: 5 }], PLATE_LEVEL);
    expect(result.steps.map((s) => [s.item, s.crafts, s.made])).toEqual([['electronic-circuit', 5, 5], ['copper-cable', 8, 16]]);
    expect(Object.fromEntries(result.inputs.map((i) => [i.item, i.amount]))).toEqual({ 'iron-plate': 5, 'copper-plate': 8 });
  });
  it('counts a shared part once, after everything that needs it', () => {
    const result = breakdown([{ item: 'assembling-machine-1', amount: 1 }, { item: 'iron-gear-wheel', amount: 1 }], PLATE_LEVEL);
    expect(result.steps.filter((s) => s.item === 'iron-gear-wheel')).toHaveLength(1);
    const at = (item: string) => result.steps.findIndex((s) => s.item === item);
    expect(at('iron-gear-wheel')).toBeGreaterThan(at('assembling-machine-1'));
  });
  it('brings in fluids and what has no recipe, and ends on every item', () => {
    const pipes = breakdown([{ item: 'processing-unit', amount: 1 }], PLATE_LEVEL);
    expect(pipes.inputs.some((i) => i.fluid && i.item === 'sulfuric-acid')).toBe(true);
    expect(breakdown([{ item: 'raw-fish', amount: 2 }], []).inputs).toEqual([{ item: 'raw-fish', amount: 2, fluid: false }]);
    const everything = Object.values(RECIPES).map(([, products]) => ({ item: products[0][0], amount: 1 }));
    expect(breakdown(everything, []).inputs.length).toBeGreaterThan(0);
    expect(recipeFor('iron-gear-wheel')).toBe('iron-gear-wheel');
  });
});

describe('blueprint workbench: comparing', () => {
  it('lines two blueprints up before telling them apart', () => {
    const other: any = moveEntities(bp(), all, 40, -7);
    other.entities = [other.entities[0], { ...other.entities[1], direction: 12 }, { entity_number: 9, name: 'small-lamp', position: { x: 50.5, y: -4.5 } }];
    const result = compareBlueprints(bp(), other);
    expect(result).toMatchObject({ offset: { x: -40, y: 7 }, same: 1, changed: [2], added: [9], removed: [3] });
    expect(result.items.map((i) => [i.item, i.before, i.after])).toEqual([['arithmetic-combinator', 1, 0], ['small-lamp', 0, 1]]);
  });
});
