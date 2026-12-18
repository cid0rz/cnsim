import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { importMods, ImportError } from '../tools/mods/importer.js';
import { findGame } from '../tools/mods/scan.js';
import { makeZip } from '../src/core/zip.js';

// runs the installed game on a mod made here (it needs Factorio, as `npm run game-test` does)
const game = findGame();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cnsim-import-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const enc = (s: string) => new TextEncoder().encode(s);
function zipMod(info: Record<string, unknown>, files: Record<string, string>) {
  const root = `${info.name}_${info.version}`;
  fs.writeFileSync(path.join(dir, `${root}.zip`), makeZip([{ name: `${root}/info.json`, data: enc(JSON.stringify(info)) }, ...Object.entries(files).map(([n, t]) => ({ name: `${root}/${n}`, data: enc(t) }))]));
}

const DATA = `
local util = require("util")
local cc = util.table.deepcopy(data.raw["constant-combinator"]["constant-combinator"])
cc.name = "cnsim-test-cc"
cc.minable = { mining_time = 0.1, result = "cnsim-test-cc" }
local item = util.table.deepcopy(data.raw["item"]["constant-combinator"])
item.name = "cnsim-test-cc"
item.place_result = "cnsim-test-cc"
data:extend({
  cc, item,
  { type = "virtual-signal", name = "cnsim-test-signal", icon = "__cnsim-test-mod__/graphics/s.png", icon_size = 64, subgroup = "virtual-signal", order = "z[test]" },
  { type = "recipe", name = "cnsim-test-cc", ingredients = { { type = "item", name = "iron-plate", amount = 2 } }, results = { { type = "item", name = "cnsim-test-cc", amount = 1 } } }
})
`;
const LOCALE = '[entity-name]\ncnsim-test-cc=Test constant\n[virtual-signal-name]\ncnsim-test-signal=Test signal\n';

describe.skipIf(!game)('importing a mod through the game', () => {
  const minor = (game?.version ?? '2.1.0').split('.').slice(0, 2).join('.');
  const env = { ...process.env, FACTORIO_MODS: dir };

  it('reads what a mod adds, in order, with the mods it needs', async () => {
    zipMod({ name: 'cnsim-test-lib', version: '1.0.0', title: 'Test library', author: 'test', factorio_version: minor, dependencies: ['base'] }, { 'data.lua': '-- nothing' });
    zipMod({ name: 'cnsim-test-mod', version: '1.0.0', title: 'Test mod', author: 'test', factorio_version: minor, dependencies: ['base', 'cnsim-test-lib >= 1.0'] }, { 'data.lua': DATA, 'locale/en/test.cfg': LOCALE });
    const steps: string[] = [];
    const result = await importMods(['cnsim-test-mod'], { progress: (t) => steps.push(t) }, env);
    // the library adds nothing and is not offered; the mod is
    expect(result.packs.map((p) => p.mod.name)).toEqual(['cnsim-test-mod']);
    const pack = result.packs[0];
    expect(pack.entities).toHaveLength(1);
    expect(pack.entities[0]).toMatchObject({ name: 'cnsim-test-cc', label: 'Test constant', type: 'constant-combinator', sim: 'constant', wired: true, scripted: false, w: 1, h: 1, item: 'cnsim-test-cc' });
    expect(pack.signals.find((s) => s.name === 'cnsim-test-signal')).toMatchObject({ type: 'virtual', label: 'Test signal' });
    expect(pack.recipes).toEqual([{ name: 'cnsim-test-cc', ingredients: [['iron-plate', 2, false]], products: [['cnsim-test-cc', 1, false]], time: undefined }]);
    expect(pack.icons['virtual:cnsim-test-signal']).toBe('__cnsim-test-mod__/graphics/s.png');
    expect(pack.game).toBe(game!.version);
    expect(steps.join(' ')).toMatch(/Test library .*1 of 2/);
    expect(steps.join(' ')).toMatch(/Test mod .*2 of 2/);
  }, 120000);

  it('refuses a mod made for another game version, and loads it from a private copy when asked', async () => {
    zipMod({ name: 'cnsim-test-old', version: '1.0.0', title: 'Old mod', author: 'test', factorio_version: '1.1', dependencies: ['base'] }, { 'data.lua': DATA.replace(/cnsim-test-cc/g, 'cnsim-old-cc'), 'locale/en/test.cfg': '[entity-name]\ncnsim-old-cc=Old constant\n' });
    await expect(importMods(['cnsim-test-old'], {}, env)).rejects.toThrow(/cannot be loaded as they are/);
    const problems = await importMods(['cnsim-test-old'], {}, env).catch((e: ImportError) => e.problems);
    expect(problems.join(' ')).toMatch(/made for Factorio 1.1/);
    const result = await importMods(['cnsim-test-old'], { relax: true }, env);
    expect(result.packs[0].entities.map((e) => e.name)).toEqual(['cnsim-old-cc']);
    // the original is where it was, untouched
    expect(fs.existsSync(path.join(dir, 'cnsim-test-old_1.0.0.zip'))).toBe(true);
  }, 120000);

  it('says what the game said when a mod does not load', async () => {
    zipMod({ name: 'cnsim-test-bad', version: '1.0.0', title: 'Bad mod', author: 'test', factorio_version: minor, dependencies: ['base'] }, { 'data.lua': 'error("this mod is broken on purpose")' });
    const e = await importMods(['cnsim-test-bad'], {}, env).catch((x) => x as ImportError);
    expect(e).toBeInstanceOf(ImportError);
    expect(e.message).toMatch(/Bad mod did not load/);
    expect(e.problems.join(' ')).toMatch(/broken on purpose/);
  }, 120000);
});
