import { describe, expect, it } from 'vitest';
import { rotateEntities } from '../src/core/blueprint/workbench/arrange.js';
import { commitBoard, openBoardView, readBoard } from '../src/core/blueprint/workbench/board-sync.js';
import { contentsOf } from '../src/core/blueprint/workbench/contents.js';
import { applyAll, applyEntityChange, applyHunk, changesOf, lineDiff } from '../src/core/blueprint/workbench/diff.js';
import { NO_ORDER_CHANGES, orderLines, orderPlan } from '../src/core/blueprint/workbench/order.js';
import { rotateGroup } from '../src/core/engine/clipboard.js';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { descriptionBody, setDescription } from '../src/core/entities/base-entity.js';
import { createEntity } from '../src/core/entities/factory.js';
import { exportBlueprint, importBlueprint } from '../src/core/blueprint/serialize.js';
import { freeColor, rowColors, TRACE_COLORS } from '../src/core/probes.js';

const VERSION = 562949954076673;
const bp = (): any => ({
  item: 'blueprint',
  label: 'Test',
  version: VERSION,
  entities: [
    { entity_number: 1, name: 'constant-combinator', position: { x: 0.5, y: 0.5 }, tags: { kept: true } },
    { entity_number: 2, name: 'arithmetic-combinator', position: { x: 2.5, y: 1 }, quality: 'rare', items: [{ id: { name: 'x' } }] },
    { entity_number: 7, name: 'artillery-turret', position: { x: 6.5, y: 1.5 } },
    { entity_number: 9, name: 'medium-electric-pole', position: { x: 10.5, y: 0.5 } }
  ],
  wires: [
    [1, 1, 2, 1],
    [9, 5, 2, 5]
  ],
  tiles: [{ name: 'concrete', position: { x: 0, y: 3 } }]
});

describe('turning things in place', () => {
  const only = (n: number) => rotateEntities(bp(), new Set([n])).entities.find((e: any) => e.entity_number === n);
  it('a square entity does not move', () => {
    expect(only(7).position).toEqual({ x: 6.5, y: 1.5 });
    expect(only(7).direction).toBe(4);
  });
  it('a combinator turns on one of its tiles, and four turns bring it back', () => {
    expect(only(2).position).toEqual({ x: 3, y: 0.5 });
    let now = bp();
    for (let i = 0; i < 4; i++) now = rotateEntities(now, new Set([2]));
    expect(now.entities[1].position).toEqual({ x: 2.5, y: 1 });
  });
  it('a single rail stays where it is', () => {
    const rail = { version: VERSION, entities: [{ entity_number: 1, name: 'straight-rail', position: { x: 11, y: 3 } }] };
    expect(rotateEntities(rail, new Set([1])).entities[0].position).toEqual({ x: 11, y: 3 });
  });
  it('the board does the same, in both directions', () => {
    const comb = createEntity('arithmetic-combinator', 1, { x: 2.5, y: 1 }, 0);
    rotateGroup([comb]);
    expect(comb.position).toEqual({ x: 3, y: 0.5 });
    rotateGroup([comb], true);
    expect([comb.position, comb.direction]).toEqual([{ x: 2.5, y: 1 }, 0]);
    for (let i = 0; i < 4; i++) rotateGroup([comb], true);
    expect(comb.position).toEqual({ x: 2.5, y: 1 });
  });
});

describe('a blueprint edited on a board', () => {
  it('is the very same object when nothing was touched', () => {
    const source = bp();
    const view = openBoardView(source);
    expect(readBoard(view)).toBe(source);
    expect(commitBoard(view)).toBeNull();
  });
  it('changes only what was moved, wired or removed', () => {
    const view = openBoardView(bp());
    view.world.getEntity(7)!.position = { x: 7.5, y: 1.5 };
    view.world.addWire(1, 2, 2, 2, 'green');
    const next = commitBoard(view)!;
    expect(next.entities[0]).toEqual(bp().entities[0]);
    expect(next.entities[1]).toEqual(bp().entities[1]);
    expect(next.entities[2]).toEqual({ ...bp().entities[2], position: { x: 7.5, y: 1.5 } });
    expect(next.wires).toEqual([...bp().wires, [1, 2, 2, 2]]);
    expect(next.tiles).toEqual(bp().tiles);

    view.world.removeEntity(2);
    const after = commitBoard(view)!;
    expect(after.entities.map((e: any) => e.entity_number)).toEqual([1, 7, 9]);
    expect(after.wires).toBeUndefined();
  });
  it('takes placed entities and descriptions', () => {
    const view = openBoardView(bp());
    view.world.addEntity(createEntity('small-lamp', view.world.getNextEntityId(), { x: 12.5, y: 0.5 }, 0));
    setDescription(view.world.getEntity(1)!, 'Clock', 'counts\nup');
    const next = commitBoard(view)!;
    expect(next.entities).toHaveLength(5);
    expect(next.entities[4]).toMatchObject({ entity_number: 10, name: 'small-lamp' });
    expect(next.entities[0]).toEqual({ ...bp().entities[0], player_description: 'Clock\ncounts\nup' });
  });
  it('leaves a 1.1 blueprint alone', () => {
    const old = { version: 281479275675648, entities: [{ entity_number: 1, name: 'constant-combinator', position: { x: 0.5, y: 0.5 } }] };
    const view = openBoardView(old);
    expect(view.editable).toBe(false);
    view.world.getEntity(1)!.position = { x: 3.5, y: 0.5 };
    expect(commitBoard(view)).toBeNull();
  });
});

describe('descriptions', () => {
  it('keep their body when the label changes, and survive a blueprint without a label', () => {
    for (const label of ['Name', '']) {
      const e = createEntity('constant-combinator', 1, { x: 0.5, y: 0.5 }, 0);
      setDescription(e, label, 'line one\nline two');
      const back = importBlueprint(exportBlueprint([e], [])).entities[0];
      expect([back.customName ?? '', descriptionBody(back)]).toEqual([label, 'line one\nline two']);
      setDescription(back, 'Other', descriptionBody(back));
      expect(exportBlueprint([back], []).entities![0].player_description).toBe('Other\nline one\nline two');
    }
  });
  it('can be typed on the board and are saved with it', () => {
    const w = new SimulationWorld();
    w.addEntity(createEntity('small-lamp', 1, { x: 0.5, y: 0.5 }, 0));
    setDescription(w.getEntity(1)!, 'Alarm', 'on when low');
    const saved = new SimulationWorld();
    saved.deserialize(w.serialize());
    expect(descriptionBody(saved.getEntity(1)!)).toBe('on when low');
  });
});

describe('probe colours', () => {
  it('take the least used colour', () => {
    expect(freeColor([])).toBe(TRACE_COLORS[0]);
    expect(freeColor([TRACE_COLORS[1], TRACE_COLORS[0]])).toBe(TRACE_COLORS[2]);
    expect(freeColor([...TRACE_COLORS, TRACE_COLORS[0]])).toBe(TRACE_COLORS[1]);
  });
  it('keep the further traces of a pin clear of other probes', () => {
    const a = { color: TRACE_COLORS[0] }, b = { color: TRACE_COLORS[1] };
    const colors = rowColors([{ probe: a, index: 0 }, { probe: a, index: 1 }, { probe: a, index: 2 }, { probe: b, index: 0 }]);
    expect(new Set(colors).size).toBe(4);
    expect(colors[3]).toBe(TRACE_COLORS[1]);
  });
});

describe('changes as text', () => {
  const other = () => {
    const next = bp();
    // the same ground elsewhere: one entity set up differently, one gone, one new, one wire more
    next.entities[0].player_description = 'Source';
    next.entities.splice(3, 1);
    next.entities.push({ entity_number: 3, name: 'small-lamp', position: { x: 12.5, y: 0.5 } });
    next.wires = [[1, 1, 2, 1], [2, 3, 3, 1]];
    next.entities = next.entities.map((e: any) => ({ ...e, position: { x: e.position.x + 20, y: e.position.y } }));
    return next;
  };

  it('marks lines like git does', () => {
    expect(lineDiff(['a', 'b', 'c'], ['a', 'x', 'c'])).toEqual([' a', '-b', '+x', ' c']);
  });
  it('tells what was added, modified and removed, rewired entities included', () => {
    const changes = changesOf(bp(), other());
    expect([...changes.removed]).toEqual([9]);
    expect([...changes.added]).toEqual([10]);
    expect([...changes.changed].sort()).toEqual([1, 2]);
    expect(changes.hunks.map((h) => h.id)).toEqual(['changed-1', 'added-10', 'removed-9', 'wires']);
  });
  it('applied whole, leaves nothing to apply', () => {
    const changes = changesOf(bp(), other());
    const merged = applyAll(bp(), changes.hunks);
    const left = changesOf(merged, other());
    expect(left.hunks).toEqual([]);
    expect(merged.entities.find((e: any) => e.entity_number === 2).items).toEqual(bp().entities[1].items);
  });
  it('can be edited before it is applied, and says what is wrong with an edit', () => {
    const [hunk, added] = changesOf(bp(), other()).hunks;
    const text = hunk.lines.join('\n').replace('Source', 'Mine');
    expect(applyHunk(bp(), hunk, text).entities[0].player_description).toBe('Mine');
    expect(() => applyHunk(bp(), hunk, '+{ "name": ')).toThrow(/not valid JSON/);
    // nothing left means no entity
    expect(applyHunk(bp(), added, '').entities).toHaveLength(4);
    const wires = changesOf(bp(), other()).hunks[3];
    expect(() => applyHunk(bp(), wires)).toThrow(/apply its change first/);
  });
  it('one entity at a time, as a right click on it applies it, with its wires', () => {
    let now = bp();
    // the new lamp comes with its wire to the combinator, which is here
    const added = applyEntityChange(now, changesOf(now, other()), 10)!;
    expect(added.done).toMatch(/^Added: #10 small-lamp/);
    expect(added.bp.entities.find((e: any) => e.entity_number === 10)).toMatchObject({ name: 'small-lamp', position: { x: 12.5, y: 0.5 } });
    expect(added.bp.wires).toContainEqual([2, 3, 10, 1]);
    now = added.bp;
    // the pole goes, and its copper wire with it
    const removed = applyEntityChange(now, changesOf(now, other()), 9)!;
    expect(removed.bp.entities.some((e: any) => e.entity_number === 9)).toBe(false);
    expect(removed.bp.wires).toEqual([[1, 1, 2, 1], [2, 3, 10, 1]]);
    now = removed.bp;
    // set up as there: only that entity changes
    const set = applyEntityChange(now, changesOf(now, other()), 1)!;
    expect(set.bp.entities[0].player_description).toBe('Source');
    now = set.bp;
    // nothing is left to take, and an entity that is the same has nothing to apply
    expect(changesOf(now, other()).hunks).toEqual([]);
    expect(applyEntityChange(now, changesOf(now, other()), 2)).toBeUndefined();
  });
});

describe('an order with things crafted at the other end', () => {
  const contents = contentsOf({
    entities: [
      { entity_number: 1, name: 'assembling-machine-1', position: { x: 1.5, y: 1.5 } },
      { entity_number: 2, name: 'inserter', position: { x: 3.5, y: 0.5 } }
    ]
  } as any);
  const send = (options: Parameters<typeof orderPlan>[1]) => Object.fromEntries(orderPlan(contents, options).send.map((l) => [l.key, l.count]));

  it('is the items themselves until something is crafted', () => {
    expect(send(NO_ORDER_CHANGES)).toEqual(Object.fromEntries(orderLines(contents, NO_ORDER_CHANGES).map((l) => [l.key, l.count])));
    expect(orderPlan(contents, NO_ORDER_CHANGES).craft).toEqual([]);
  });
  it('replaces a crafted item by its ingredients', () => {
    const options = { ...NO_ORDER_CHANGES, craft: { inserter: true } };
    expect(send(options)).toEqual({ 'assembling-machine-1': 1, 'electronic-circuit': 1, 'iron-gear-wheel': 1, 'iron-plate': 1 });
    expect(orderPlan(contents, options).craft).toMatchObject([{ item: 'inserter', toCraft: 1, crafts: 1 }]);
  });
  it('goes down to plates, taking off what is already there', () => {
    const options = { ...NO_ORDER_CHANGES, level: 'plates' as const };
    const all = send(options);
    expect(Object.keys(all).sort()).toEqual(['copper-plate', 'iron-plate']);
    const stocked = send({ ...options, have: { 'electronic-circuit': 100 } });
    expect(stocked['iron-plate']).toBeLessThan(all['iron-plate']);
    expect(stocked['copper-plate']).toBeUndefined();
  });
  it('leaves an excluded item and its ingredients off the order', () => {
    const options = { ...NO_ORDER_CHANGES, craft: { inserter: true }, excluded: ['inserter'] };
    expect(send(options)).toEqual({ 'assembling-machine-1': 1 });
    expect(orderPlan(contents, options).craft).toMatchObject([{ item: 'inserter', toCraft: 0 }]);
  });
});

describe('an entity turned or nudged between two blueprints', () => {
  it('is a modified one, not one gone and another new', () => {
    const turned = rotateEntities(bp(), new Set([2]));
    const changes = changesOf(bp(), turned);
    expect([changes.added.size, changes.removed.size, [...changes.changed]]).toEqual([0, 0, [2]]);
    expect(changes.hunks.map((h) => h.id)).toEqual(['changed-2']);
    expect(changesOf(applyAll(bp(), changes.hunks), turned).hunks).toEqual([]);
  });
});
