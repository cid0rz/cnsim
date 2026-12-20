import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compareVersionText, describeProblem, fitsGame, Installed, parseDependency, plan, satisfies } from '../tools/mods/deps.js';
import { listInstalled, byName, findGame } from '../tools/mods/scan.js';
import { openSource, ModSource } from '../tools/mods/source.js';
import { buildPack, readLocale, scriptedNames } from '../tools/mods/build-pack.js';
import { fingerprints } from '../tools/mods/dump.js';
import { planFor } from '../tools/mods/importer.js';
import { createMods, iconFile } from '../tools/mods/mods-plugin.js';
import http from 'node:http';
import { makeZip } from '../src/core/zip.js';
import { isEmptyPack, readPack } from '../src/core/mods/pack.js';
import { applyPack, registerDriver, removePack } from '../src/core/mods/registry.js';
import { ScriptedEntity } from '../src/core/mods/scripted.js';
import { createEntity } from '../src/core/entities/factory.js';
import { catalogEntry, isWireable } from '../src/core/entity-catalog.js';
import { findSignalCatalogEntry } from '../src/core/types/signal-catalog.js';
import { ITEM_DATA } from '../src/core/types/game-data.js';
import { RECIPES } from '../src/core/types/recipe-data.js';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { footprint, pins, terminals } from '../src/core/geometry.js';
import { listPacks, savePack, deletePack, restorePacks } from '../src/core/mods/store.js';
import { ConstantCombinator } from '../src/core/entities/constant-combinator.js';
import { ArithmeticCombinator } from '../src/core/entities/arithmetic-combinator.js';
import { GenericEntity } from '../src/core/entities/passive.js';
import { signalKey } from '../src/core/types/signal.js';

const folders: string[] = [];
const temp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cnsim-modtest-'));
  folders.push(d);
  return d;
};
afterEach(() => {
  for (const d of folders.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const enc = (s: string) => new TextEncoder().encode(s);
/** A mod as a zip in a mods folder, the way the portal's files are named. */
function zipMod(folder: string, info: Record<string, unknown>, files: Record<string, string> = {}) {
  const root = `${info.name}_${info.version}`;
  const entries = [{ name: `${root}/info.json`, data: enc(JSON.stringify(info)) }, ...Object.entries(files).map(([n, t]) => ({ name: `${root}/${n}`, data: enc(t) }))];
  fs.writeFileSync(path.join(folder, `${root}.zip`), makeZip(entries));
}

const inst = (name: string, version: string, deps: string[] = ['base'], factorioVersion = '2.1'): Installed => ({ name, version, dependencies: deps, factorioVersion });
const library = (...mods: Installed[]) => {
  const map = new Map<string, Installed[]>();
  for (const m of mods) map.set(m.name, [...(map.get(m.name) ?? []), m]);
  return map;
};

describe('mod dependencies', () => {
  it('reads every form of a dependency string', () => {
    expect(parseDependency('base >= 2.1.21')).toMatchObject({ name: 'base', kind: 'required', op: '>=', version: '2.1.21' });
    expect(parseDependency('? quality')).toMatchObject({ name: 'quality', kind: 'optional' });
    expect(parseDependency('(?) booktorio >= 1.0.0')).toMatchObject({ name: 'booktorio', kind: 'hidden-optional', op: '>=' });
    expect(parseDependency('! bad-mod')).toMatchObject({ name: 'bad-mod', kind: 'incompatible' });
    expect(parseDependency('~ late-mod')).toMatchObject({ name: 'late-mod', kind: 'required', noOrder: true });
    expect(parseDependency('flib')).toMatchObject({ name: 'flib', kind: 'required', op: undefined });
    expect(parseDependency('some mod with spaces >= 1')).toMatchObject({ name: 'some mod with spaces', version: '1' });
  });

  it('compares versions', () => {
    expect(compareVersionText('0.17.2', '0.17.10')).toBeLessThan(0);
    expect(compareVersionText('1.0', '1.0.0')).toBe(0);
    expect(satisfies('0.16.5', { op: '>=', version: '0.17' })).toBe(false);
    expect(satisfies('0.17.1', { op: '>=', version: '0.17' })).toBe(true);
    expect(satisfies('1.2.3', {})).toBe(true);
    expect(fitsGame('2.0', '2.1.24')).toBe(false);
    expect(fitsGame('2.1', '2.1.24')).toBe(true);
  });

  it('puts what a mod needs before it, and picks the newest version that fits', () => {
    const lib = library(inst('flib', '0.16.5'), inst('flib', '0.17.2', ['base']), inst('fcpu', '0.5.1', ['base >= 2.1.21', 'flib >= 0.17', '? informatron', '! rival']), inst('informatron', '1.0.0'));
    const p = plan(['fcpu'], lib, '2.1.24');
    expect(p.problems).toEqual([]);
    expect(p.order.map((m) => `${m.name} ${m.version}`)).toEqual(['flib 0.17.2', 'fcpu 0.5.1']);
    expect(p.optional).toEqual(['informatron']);
  });

  it('says what is wrong, all of it at once', () => {
    const lib = library(inst('flib', '0.16.5', ['base'], '2.0'), inst('fcpu', '0.5.1', ['base >= 2.1.30', 'flib >= 0.17', 'ghost'], '2.0'));
    const p = plan(['fcpu'], lib, '2.1.24');
    const text = p.problems.map(describeProblem).join('\n');
    expect(text).toMatch(/ghost is needed by fcpu and is not installed/);
    expect(text).toMatch(/fcpu needs flib >= 0.17, and 0.16.5 is what is installed/);
    expect(text).toMatch(/fcpu needs base >= 2.1.30/);
    expect(text).toMatch(/fcpu is made for Factorio 2.0, and the game here is 2.1.24/);
  });

  it('finds mods that cannot go together, and ones that need each other', () => {
    const lib = library(inst('a', '1.0.0', ['b', '! c']), inst('b', '1.0.0'), inst('c', '1.0.0'));
    expect(plan(['a', 'c'], lib, '2.1.24').problems).toEqual([{ kind: 'incompatible', mod: 'a', with: 'c' }]);
    const loop = library(inst('x', '1.0.0', ['y']), inst('y', '1.0.0', ['x']));
    expect(plan(['x'], loop, '2.1.24').problems.some((q) => q.kind === 'cycle')).toBe(true);
  });
});

describe('reading the mods folder', () => {
  it('lists zips and folders with what they have, and the game\'s own enabled list', () => {
    const dir = temp();
    zipMod(dir, { name: 'alpha', version: '1.2.0', title: 'Alpha', factorio_version: '2.1', dependencies: ['base', '? beta'] }, { 'data.lua': '-- data', 'control.lua': '-- run' });
    zipMod(dir, { name: 'alpha', version: '1.3.0', title: 'Alpha', factorio_version: '2.1' }, { 'data.lua': '-- data' });
    fs.mkdirSync(path.join(dir, 'beta_0.1.0'));
    fs.writeFileSync(path.join(dir, 'beta_0.1.0', 'info.json'), JSON.stringify({ name: 'beta', version: '0.1.0', title: 'Beta', factorio_version: '2.1' }));
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'not a mod');
    fs.writeFileSync(path.join(dir, 'broken.zip'), 'not a zip');
    fs.writeFileSync(path.join(dir, 'mod-list.json'), JSON.stringify({ mods: [{ name: 'alpha', enabled: true }, { name: 'beta', enabled: false }] }));
    const list = listInstalled(dir);
    expect(list.map((m) => `${m.name} ${m.version}`)).toEqual(['alpha 1.3.0', 'alpha 1.2.0', 'beta 0.1.0']);
    const old = list.find((m) => m.version === '1.2.0')!;
    expect(old).toMatchObject({ title: 'Alpha', enabled: true, hasData: true, hasControl: true, dependencies: ['base', '? beta'] });
    expect(list.find((m) => m.name === 'beta')).toMatchObject({ enabled: false, hasData: false, hasControl: false });
    expect(byName(list).get('alpha')).toHaveLength(2);
  });

  it('reads one file out of a zip, however large the rest', () => {
    const dir = temp();
    zipMod(dir, { name: 'big', version: '1.0.0' }, { 'graphics/huge.png': 'x'.repeat(400_000), 'locale/en/big.cfg': '[entity-name]\nbig-thing=Big thing\n' });
    const source = openSource(path.join(dir, 'big_1.0.0.zip'))!;
    expect(source.files().sort()).toEqual(['graphics/huge.png', 'info.json', 'locale/en/big.cfg']);
    expect(source.read('locale/en/big.cfg')!.toString()).toContain('Big thing');
    expect(source.read('missing')).toBeUndefined();
    expect(openSource(path.join(dir, 'nothing.zip'))).toBeUndefined();
  });

  it('plans from what is installed', () => {
    const dir = temp();
    zipMod(dir, { name: 'flib', version: '0.16.5', title: 'Lib', factorio_version: '2.0' });
    zipMod(dir, { name: 'fcpu', version: '0.5.1', title: 'fCPU', factorio_version: '2.1', dependencies: ['base', 'flib >= 0.17'] });
    const { view } = planFor(['fcpu'], listInstalled(dir), '2.1.24');
    expect(view.problems.map((p) => p.kind)).toEqual(['too-old']);
    expect(view.onlyVersion).toBe(false);
    const only = planFor(['flib'], listInstalled(dir), '2.1.24').view;
    expect(only.onlyVersion).toBe(true);
  });

  it('hands out pictures of installed mods and refuses to leave them', () => {
    const dir = temp();
    zipMod(dir, { name: 'pics', version: '1.0.0' }, { 'graphics/a.png': 'PNGDATA' });
    const env = { ...process.env, FACTORIO_MODS: dir };
    expect(iconFile('__pics__/graphics/a.png', env)?.toString()).toBe('PNGDATA');
    expect(iconFile('__pics__/graphics/missing.png', env)).toBeUndefined();
    expect(iconFile('__pics__/../info.json', env)).toBeUndefined();
    expect(iconFile('__pics__/graphics/a.txt', env)).toBeUndefined();
    expect(iconFile('not a path', env)).toBeUndefined();
  });
});

/** A small stand-in for the game's prototype table after a mod: a scripted combinator, a plain one, a chest, a signal, an item, a recipe. */
function dumpWithMod() {
  const box = (w: number, h: number) => [[-w / 2, -h / 2], [w / 2, h / 2]];
  const before = {
    'arithmetic-combinator': { 'arithmetic-combinator': { name: 'arithmetic-combinator', selection_box: box(1, 2) } },
    item: { 'iron-plate': { name: 'iron-plate', stack_size: 100 } },
    recipe: { old: { name: 'old' } },
    technology: { recycling: { name: 'recycling', old: true } }
  };
  const after: any = JSON.parse(JSON.stringify(before));
  after['arithmetic-combinator'].brain = { name: 'brain', selection_box: box(2, 2), circuit_wire_max_distance: 9 };
  after['arithmetic-combinator']['brain-helper'] = { name: 'brain-helper', selection_box: box(1, 1), circuit_wire_max_distance: 9 };
  after['decider-combinator'] = { 'fast-decider': { name: 'fast-decider', selection_box: box(1, 2), circuit_wire_max_distance: 9, icon: '__demo__/graphics/fd.png' } };
  after.container = { 'big-chest': { name: 'big-chest', selection_box: box(2, 2), circuit_wire_max_distance: 9 }, 'plain-box': { name: 'plain-box', selection_box: box(1, 1) } };
  after.item.brain = { name: 'brain', stack_size: 10, place_result: 'brain', icon: '__demo__/graphics/brain.png' };
  after.item['fast-decider'] = { name: 'fast-decider', stack_size: 50, place_result: 'fast-decider' };
  after.item['big-chest'] = { name: 'big-chest', stack_size: 50, place_result: 'big-chest' };
  after.item['plain-box'] = { name: 'plain-box', stack_size: 50, place_result: 'plain-box' };
  after.item['demo-ore'] = { name: 'demo-ore', stack_size: 200, weight: 5000, icons: [{ icon: '__demo__/graphics/ore.png' }] };
  after.item['secret-thing'] = { name: 'secret-thing', stack_size: 1, hidden: true };
  after['virtual-signal'] = { 'signal-demo': { name: 'signal-demo', icon: '__demo__/graphics/demo.png' } };
  after.fluid = { 'demo-gas': { name: 'demo-gas' } };
  after.recipe.brain = { name: 'brain', ingredients: [{ type: 'item', name: 'iron-plate', amount: 5 }, { type: 'fluid', name: 'demo-gas', amount: 10 }], results: [{ type: 'item', name: 'brain', amount: 1 }], energy_required: 4 };
  after.technology.recycling = { name: 'recycling', old: false };
  return { before, after };
}

const memorySource = (files: Record<string, string>): ModSource => ({
  location: 'memory',
  kind: 'folder',
  files: () => Object.keys(files),
  read: (f) => (f in files ? Buffer.from(files[f]) : undefined),
  size: () => 0
});
const listing = { name: 'demo', version: '1.0.0', title: 'Demo', author: 'Someone', description: 'A demo.', factorioVersion: '2.1', dependencies: ['base'], location: '', enabled: true, hasData: true, hasControl: true, size: 0 };

describe('the importer\'s server', () => {
  /** The importer on a real local server, as the app's own server runs it. */
  async function serve(env: NodeJS.ProcessEnv) {
    const mods = createMods(env);
    const server = http.createServer((req, res) => void mods.handle(req, res, () => { res.statusCode = 404; res.end('elsewhere'); }));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as import('node:net').AddressInfo;
    return { base: `http://localhost:${port}`, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
  }

  it('hands out a picture whole, and stays up for the next request', async () => {
    const dir = temp();
    zipMod(dir, { name: 'pics', version: '1.0.0' }, { 'graphics/a.png': 'PNGDATA'.repeat(500) });
    const s = await serve({ ...process.env, FACTORIO_MODS: dir });
    try {
      for (let i = 0; i < 3; i++) {
        const r = await fetch(`${s.base}/mods/api/icon?path=${encodeURIComponent('__pics__/graphics/a.png')}`);
        expect(r.status).toBe(200);
        expect(r.headers.get('content-type')).toBe('image/png');
        expect(await r.text()).toBe('PNGDATA'.repeat(500));
      }
      expect((await fetch(`${s.base}/mods/api/icon?path=${encodeURIComponent('__pics__/graphics/none.png')}`)).status).toBe(404);
      expect((await fetch(`${s.base}/something-else`)).status).toBe(404);
    } finally {
      await s.close();
    }
  });

  it('lists the mods, plans a choice, and refuses a page that is not the app', async () => {
    const dir = temp();
    zipMod(dir, { name: 'alpha', version: '1.0.0', title: 'Alpha', factorio_version: '2.1', dependencies: ['base', 'ghost'] }, { 'data.lua': '--' });
    const s = await serve({ ...process.env, FACTORIO_MODS: dir });
    try {
      const overview = await (await fetch(`${s.base}/mods/api/overview`)).json();
      expect(overview.folder).toBe(dir);
      expect(overview.mods.map((m: { name: string }) => m.name)).toEqual(['alpha']);
      const plan = async (body: unknown, type = 'application/json') => fetch(`${s.base}/mods/api/plan`, { method: 'POST', headers: { 'Content-Type': type }, body: JSON.stringify(body) });
      // planning needs the game's version: where there is no game, as on GitHub, it says so
      const answer = await plan({ names: ['alpha'] });
      const planned = await answer.json();
      if (findGame()) expect(planned.problems.map((p: { text: string }) => p.text).join(' ')).toMatch(/ghost is needed by alpha/);
      else expect(answer.status).toBe(409);
      expect((await plan({ names: [] })).status).toBe(400);
      expect((await plan({ names: ['../x'] })).status).toBe(400);
      expect((await plan({ names: ['alpha'] }, 'text/plain')).status).toBe(415);
      // a request that names another site is not the app
      const strange = await fetch(`${s.base}/mods/api/overview`, { headers: { Origin: 'https://evil.example' } });
      expect(strange.status).toBe(403);
    } finally {
      await s.close();
    }
  });
});

describe('turning what a mod adds into a pack', () => {
  it('reads the mod\'s English texts', () => {
    const source = memorySource({ 'locale/en/a.cfg': '[entity-name]\nbrain=Brain __1__\n; a comment\n[item-name]\nbrain=The brain [item=brain]\n', 'locale/de/a.cfg': '[entity-name]\nbrain=Gehirn\n' });
    expect(readLocale(source)).toEqual({ 'entity-name': { brain: 'Brain __1__' }, 'item-name': { brain: 'The brain [item=brain]' } });
  });

  it('finds the entities whose own scripts move them', () => {
    const source = memorySource({ 'control.lua': 'script.on_event(defines.events.on_tick, function() local e = surface.find_entities_filtered{name = "brain"} end)', 'prototypes/entity.lua': 'name = "big-chest"', 'data.lua': 'name = "fast-decider"' });
    expect([...scriptedNames(source, ['brain', 'big-chest', 'fast-decider'])]).toEqual(['brain']);
  });

  it('finds a name a script puts together from a prefix, but not by one of the game\'s own names', () => {
    const source = memorySource({ 'lib/constants.lua': "local prefix = 'hg__' local name = 'stack-combinator' local base = 'arithmetic-combinator'" });
    const found = scriptedNames(source, ['hg__stack-combinator', 'small-arithmetic-combinator'], new Set(['arithmetic-combinator']));
    expect([...found]).toEqual(['hg__stack-combinator']);
  });

  it('keeps what a player can place, as the simulator can use it, and leaves helpers out', () => {
    const { before, after } = dumpWithMod();
    const source = memorySource({ 'locale/en/demo.cfg': '[entity-name]\nbrain=Brain\n[item-name]\nfast-decider=Fast decider\ndemo-ore=Demo ore\n[virtual-signal-name]\nsignal-demo=Demo signal\n', 'control.lua': 'local x = "brain"' });
    const pack = buildPack(listing, source, after, fingerprints(after), fingerprints(before), '2.1.24', 1234);
    expect(pack.entities.map((e) => e.name).sort()).toEqual(['big-chest', 'brain', 'fast-decider', 'plain-box']);
    const brain = pack.entities.find((e) => e.name === 'brain')!;
    expect(brain).toMatchObject({ label: 'Brain', w: 2, h: 2, sim: 'arithmetic', wired: true, scripted: true, rotatable: true, category: 'logic', item: 'brain', reach: 9 });
    expect(pack.entities.find((e) => e.name === 'fast-decider')).toMatchObject({ label: 'Fast decider', sim: 'decider', scripted: false, w: 1, h: 2 });
    expect(pack.entities.find((e) => e.name === 'big-chest')).toMatchObject({ sim: 'container', w: 2, h: 2, category: 'logistics', scripted: false });
    // nothing wires to it, so it is only recognised
    expect(pack.entities.find((e) => e.name === 'plain-box')).toMatchObject({ wired: false });
    expect(pack.notes.join(' ')).toMatch(/1 other entity .*helpers/);
    expect(pack.notes.join(' ')).toMatch(/does nothing unless a plugin for demo/);
    expect(pack.signals.map((s) => `${s.type}:${s.name}`).sort()).toEqual(['fluid:demo-gas', 'item:big-chest', 'item:brain', 'item:demo-ore', 'item:fast-decider', 'item:plain-box', 'virtual:signal-demo']);
    expect(pack.signals.find((s) => s.name === 'demo-ore')).toMatchObject({ label: 'Demo ore', stack: 200, weight: 5000 });
    expect(pack.signals.find((s) => s.name === 'signal-demo')!.label).toBe('Demo signal');
    expect(pack.recipes).toEqual([{ name: 'brain', ingredients: [['iron-plate', 5, false], ['demo-gas', 10, true]], products: [['brain', 1, false]], time: 4 }]);
    expect(pack.icons).toMatchObject({ 'entity:brain': '__demo__/graphics/brain.png', 'item:demo-ore': '__demo__/graphics/ore.png', 'virtual:signal-demo': '__demo__/graphics/demo.png' });
    expect(pack.changed).toEqual({ technology: 1 });
    expect(pack.created).toBe(1234);
    expect(isEmptyPack(pack)).toBe(false);
  });

  it('makes nothing of a mod that adds nothing', () => {
    const { before } = dumpWithMod();
    const pack = buildPack(listing, undefined, before as any, fingerprints(before as any), fingerprints(before as any), '2.1.24');
    expect(isEmptyPack(pack)).toBe(true);
  });

  it('survives storage: a pack read back is what was written, and a damaged one is refused', () => {
    const { before, after } = dumpWithMod();
    const pack = buildPack(listing, memorySource({}), after, fingerprints(after), fingerprints(before), '2.1.24');
    expect(readPack(JSON.parse(JSON.stringify(pack)))).toEqual(pack);
    expect(() => readPack({ format: 2 })).toThrow(/not a CNSim mod pack/);
    expect(() => readPack({ format: 1, mod: { name: '../../x' } })).toThrow(/damaged/);
    const rough = readPack({ format: 1, mod: { name: 'm', version: '1' }, entities: [{ name: 'e', w: 9999, h: -3, sim: 'nonsense', wired: 'yes' }, { name: '' }, 5], icons: { 'item:x': '__m__/../../etc/passwd', 'item:y': '__m__/a.png' } });
    expect(rough.entities).toHaveLength(1);
    expect(rough.entities[0]).toMatchObject({ w: 64, h: 1, sim: 'generic', wired: false });
    expect(rough.icons).toEqual({ 'item:y': '__m__/a.png' });
  });
});

describe('a mod on the board', () => {
  const sample = () => {
    const { before, after } = dumpWithMod();
    return buildPack(listing, memorySource({ 'control.lua': '"brain"' }), after, fingerprints(after), fingerprints(before), '2.1.24');
  };

  it('adds its entities, signals, items and recipes, and takes them away again', () => {
    expect(catalogEntry('big-chest')).toBeUndefined();
    applyPack(sample());
    expect(catalogEntry('big-chest')).toMatchObject({ label: 'big-chest' === 'x' ? '' : 'Big chest', w: 2, h: 2, mod: 'demo' });
    expect(isWireable('big-chest')).toBe(true);
    expect(isWireable('plain-box')).toBe(false);
    expect(catalogEntry('plain-box')!.hidden).toBe(true);
    expect(findSignalCatalogEntry({ type: 'virtual', name: 'signal-demo' })).toMatchObject({ label: 'Signal demo', mod: 'demo' });
    expect(ITEM_DATA['demo-ore']).toEqual([200, 5000]);
    expect(RECIPES.brain).toBeDefined();
    removePack('demo');
    expect(catalogEntry('big-chest')).toBeUndefined();
    expect(findSignalCatalogEntry({ type: 'virtual', name: 'signal-demo' })).toBeUndefined();
    expect(ITEM_DATA['demo-ore']).toBeUndefined();
    expect(RECIPES.brain).toBeUndefined();
    expect(createEntity('fast-decider', 1, { x: 0, y: 0 })).toBeInstanceOf(GenericEntity);
  });

  it('builds the entities of a mod as the simulator\'s own kinds when its scripts do not move them', () => {
    applyPack(sample());
    const decider = createEntity('fast-decider', 7, { x: 3, y: 3 }, 4);
    expect(decider.name).toBe('fast-decider');
    expect(decider.kind).toBe('decider');
    expect(decider.isCombinator).toBe(true);
    const chest = createEntity('big-chest', 8, { x: 0, y: 0 });
    expect(chest.name).toBe('big-chest');
    expect(chest.kind).toBe('chest');
    removePack('demo');
  });

  it('shows a script-driven combinator as a placeholder with an input and an output', () => {
    applyPack(sample());
    const brain = createEntity('brain', 9, { x: 5, y: 5 }, 4) as GenericEntity;
    expect(brain).toBeInstanceOf(GenericEntity);
    expect(brain.combinatorLike).toBe(true);
    expect(brain.isCombinator).toBe(true);
    expect(footprint(brain)).toEqual({ w: 2, h: 2 });
    const t = terminals(brain);
    expect(t.map((x) => x.kind)).toEqual(['input', 'output']);
    // at the ends of a body two tiles long, as a combinator's are
    expect(t[1].x - t[0].x).toBeCloseTo(1.24);
    expect(pins(brain)).toHaveLength(4);
    expect(brain.getConnectors().map((c) => c.terminal)).toEqual(['input', 'input', 'output', 'output']);
    // it can be wired and still does nothing but pass its blueprint settings through
    const w = new SimulationWorld();
    const source = new ConstantCombinator(1, { x: 0, y: 5 }, 4, [{ enabled: true, filters: [{ signal: { type: 'virtual', name: 'signal-A' }, count: 3 }] }]);
    w.addEntity(source);
    w.addEntity(brain);
    w.addWire(1, 1, 9, 1, 'red');
    w.step();
    w.step();
    expect(w.getNetworkSignals(9, 1)[signalKey({ type: 'virtual', name: 'signal-A' })]).toBe(3);
    removePack('demo');
  });

  it('lets a plugin give the entity the behaviour its mod\'s scripts have', () => {
    class Doubler extends ScriptedEntity {
      protected run(inputs: { red: Record<string, number>; green: Record<string, number> }) {
        return Object.fromEntries(Object.entries(inputs.red).map(([k, v]) => [k, v * 2]));
      }
      protected reset() {}
    }
    applyPack(sample());
    expect(catalogEntry('brain')!.simulated).toBeUndefined();
    registerDriver({ mod: 'demo', entities: { brain: (id, p, d) => new Doubler(id, 'brain', p, d) } });
    expect(catalogEntry('brain')!.simulated).toBe(true);
    const w = new SimulationWorld();
    const a = { type: 'virtual' as const, name: 'signal-A' };
    w.addEntity(new ConstantCombinator(1, { x: 0, y: 5 }, 4, [{ enabled: true, filters: [{ signal: a, count: 4 }] }]));
    w.addEntity(createEntity('brain', 2, { x: 5, y: 5 }, 4));
    w.addEntity(new ArithmeticCombinator(3, { x: 10, y: 5 }, 4, { first_signal: a, operation: '+', second_constant: 1, output_signal: a }));
    w.addWire(1, 1, 2, 1, 'red');
    w.addWire(2, 3, 3, 1, 'red');
    for (let i = 0; i < 6; i++) w.step();
    // the plugin doubles 4, a tick later; the combinator after it adds 1, a tick later still
    expect(w.getEntity(3)!.getActiveOutputSignals(3)[signalKey(a)]).toBe(9);
    removePack('demo');
    registerDriver({ mod: 'demo', entities: {} });
  });

  it('is kept in the browser and comes back when the app opens', () => {
    const data = new Map<string, string>();
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
    savePack(store, sample());
    expect(catalogEntry('big-chest')).toBeDefined();
    removePack('demo');
    expect(catalogEntry('big-chest')).toBeUndefined();
    expect(restorePacks(store).map((p) => p.mod.name)).toEqual(['demo']);
    expect(catalogEntry('big-chest')).toBeDefined();
    deletePack(store, 'demo');
    expect(listPacks(store)).toEqual([]);
    expect(catalogEntry('big-chest')).toBeUndefined();
    data.set('cnsim.modpacks.v1', '{broken');
    expect(listPacks(store)).toEqual([]);
  });
});
