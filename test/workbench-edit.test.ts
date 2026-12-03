import { describe, expect, it } from 'vitest';
import { addToBook, jsonErrorAt, keepEntities, moveInBook, namesIn, parseEdit, problemsIn, removeFromBook, replaceName, replaceNode, replaceWarning, setDetails, strip } from '../src/core/blueprint/workbench/edit.js';
import { listNodes } from '../src/core/blueprint/workbench/document.js';

const bp = () => ({
  label: 'Edit me',
  mystery: { kept: true },
  entities: [
    { entity_number: 1, name: 'decider-combinator', position: { x: 0.5, y: 0 }, control_behavior: { decider_conditions: { conditions: [{ first_signal: { type: 'virtual', name: 'signal-A' }, comparator: '>' }], outputs: [{ signal: { name: 'iron-plate' } }] } } },
    { entity_number: 2, name: 'constant-combinator', position: { x: 2.5, y: 0.5 }, control_behavior: { sections: { sections: [{ index: 1, filters: [{ index: 1, name: 'iron-plate', quality: 'normal', comparator: '=', count: 5 }] }] } } },
    { entity_number: 3, name: 'assembling-machine-2', position: { x: 6.5, y: 0.5 }, recipe: 'iron-gear-wheel', items: [{ id: { name: 'speed-module' }, items: { in_inventory: [{ inventory: 4, stack: 0 }] } }], player_description: 'gears' },
    { entity_number: 4, name: 'locomotive', position: { x: 10, y: 0 } },
    { entity_number: 5, name: 'cargo-wagon', position: { x: 17, y: 0 } }
  ],
  tiles: [{ name: 'stone-path', position: { x: 0, y: 3 } }],
  wires: [[1, 1, 2, 1], [2, 2, 3, 2]],
  schedules: [{ locomotives: [4], schedule: { records: [] } }],
  stock_connections: [{ stock: 4, back: 5 }, { stock: 5, front: 4 }]
});

describe('blueprint workbench: edits', () => {
  it('removing entities renumbers the rest and everything that points at them', () => {
    const source = bp();
    const next = keepEntities(source, (e) => e.name !== 'constant-combinator' && e.name !== 'cargo-wagon');
    expect(next.entities.map((e: any) => [e.entity_number, e.name])).toEqual([[1, 'decider-combinator'], [2, 'assembling-machine-2'], [3, 'locomotive']]);
    expect(next.wires).toEqual([]);
    expect(next.schedules[0].locomotives).toEqual([3]);
    expect(next.stock_connections).toEqual([{ stock: 3 }]);
    expect(next.mystery).toEqual({ kept: true });
    expect(source.entities).toHaveLength(5);
    expect(problemsIn(next)).toEqual([]);
  });
  it('replaces entities, tiles, recipes and modules', () => {
    expect(replaceName(bp(), 'entity', 'assembling-machine-2', 'assembling-machine-3').changed).toBe(1);
    expect(replaceName(bp(), 'tile', 'stone-path', 'concrete').bp.tiles[0].name).toBe('concrete');
    expect(replaceName(bp(), 'recipe', 'iron-gear-wheel', 'pipe').bp.entities[2].recipe).toBe('pipe');
    expect(replaceName(bp(), 'module', 'speed-module', 'speed-module-3').bp.entities[2].items[0].id.name).toBe('speed-module-3');
    expect(replaceName(bp(), 'entity', 'nothing', 'inserter')).toMatchObject({ changed: 0 });
    expect(replaceWarning('entity', 'assembling-machine-2', 'assembling-machine-3')).toBeUndefined();
    expect(replaceWarning('entity', 'inserter', 'assembling-machine-3')).toMatch(/3×3/);
  });
  it('replaces a signal wherever it is written, and no entity names', () => {
    expect(namesIn(bp(), 'signal')).toEqual([{ name: 'item:iron-plate', count: 2 }, { name: 'virtual:signal-A', count: 1 }]);
    const { bp: next, changed } = replaceName(bp(), 'signal', 'item:iron-plate', 'virtual:signal-B');
    expect(changed).toBe(2);
    expect(next.entities[0].control_behavior.decider_conditions.outputs[0].signal).toEqual({ type: 'virtual', name: 'signal-B' });
    expect(next.entities[1].control_behavior.sections.sections[0].filters[0]).toMatchObject({ type: 'virtual', name: 'signal-B', count: 5 });
    expect(next.entities.map((e: any) => e.name)).toEqual(bp().entities.map((e) => e.name));
  });
  it('changes quality and strips parts', () => {
    const rare = replaceName(bp(), 'quality', 'normal', 'rare').bp;
    expect(rare.entities.every((e: any) => e.quality === 'rare')).toBe(true);
    expect(rare.entities[2].items[0].id.quality).toBe('rare');
    expect(strip(bp(), 'tiles').tiles).toBeUndefined();
    expect(strip(bp(), 'modules').entities[2].items).toBeUndefined();
    expect(strip(bp(), 'wires').wires).toBeUndefined();
    expect(strip(bp(), 'descriptions').entities[2].player_description).toBeUndefined();
  });
  it('sets details and keeps the rest', () => {
    const next = setDetails(bp(), { label: 'New', description: '', icons: ['item:rail', undefined, 'virtual:signal-A'] });
    expect(next).toMatchObject({ label: 'New', mystery: { kept: true }, icons: [{ index: 1, signal: { name: 'rail' } }, { index: 3, signal: { type: 'virtual', name: 'signal-A' } }] });
    expect('description' in next).toBe(false);
  });
  it('reorders, removes and adds in a book', () => {
    const child = (label: string, index: number) => ({ index, blueprint: { label } });
    const root = { blueprint_book: { label: 'B', active_index: 0, blueprints: [child('a', 0), child('b', 1), child('c', 5)] } };
    const labels = (r: any) => listNodes(r).slice(1).map((n) => `${n.label}@${(r.blueprint_book.blueprints[n.path[0]] as any).index}`);
    const moved = moveInBook(root, [0], 1);
    expect(moved.path).toEqual([1]);
    expect(labels(moved.root)).toEqual(['b@0', 'a@1', 'c@5']);
    expect((moved.root.blueprint_book as any).active_index).toBe(1);
    expect(labels(removeFromBook(root, [1]))).toEqual(['a@0', 'c@1']);
    expect(labels(addToBook(root, [], { blueprint: { label: 'd' } }))).toEqual(['a@0', 'b@1', 'c@5', 'd@6']);
    expect(listNodes(replaceNode(root, [2], { label: 'z' }))[3].label).toBe('z');
  });
  it('refuses edited text the game could not read', () => {
    expect(parseEdit('{\n "entities": [,]\n}')).toMatchObject({ error: expect.stringMatching(/Not valid JSON at line 2/) });
    for (const good of ['{"a":[1,-2.5e3,true,null,"x\\n"],"b":{}}', ' [] ']) expect(jsonErrorAt(good)).toBeUndefined();
    for (const [bad, at] of [['[1,]', 3], ['{"a" 1}', 5], ['{"a":1', 6], ['[1] 2', 4], ['{a:1}', 1]] as const) expect(jsonErrorAt(bad), bad).toBe(at);
    expect(parseEdit(JSON.stringify({ entities: [{ entity_number: 1, name: 'x' }] }))).toMatchObject({ error: expect.stringMatching(/position/) });
    expect(parseEdit(JSON.stringify({ entities: [], wires: [[1, 1, 2, 1]] }))).toMatchObject({ error: expect.stringMatching(/not there/) });
    expect(parseEdit(JSON.stringify(bp()))).toEqual({ data: bp() });
  });
});
