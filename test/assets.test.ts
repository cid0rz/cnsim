import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CONFIG_FILE, PACK_FOLDER, exportPack, resolveAssets } from '../tools/factorio/assets.js';
import { assetReply } from '../tools/factorio/assets-plugin.js';
import viteConfig from '../vite.config.js';

const made: string[] = [];
afterAll(() => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

/** A temporary folder holding the given files. */
const folder = (files: Record<string, string> = {}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cnsim-assets-'));
  made.push(root);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
};
/** The parts of a Factorio installation the icons are read from. */
const game = () =>
  folder({
    'data/base/graphics/icons/iron-plate.png': 'iron',
    'data/base/graphics/icons/fluid/water.png': 'water',
    'data/base/graphics/icons/signal/signal_A.png': 'A',
    'data/base/prototypes/signal.lua': '  name = "signal-A",\n  icon = "__base__/graphics/icons/signal/signal_A.png",\n',
    // an item whose picture is named otherwise, and the masks a filled barrel's icon is made of
    'data/base/graphics/icons/fluid/barreling/empty-barrel.png': 'barrel',
    'data/base/graphics/icons/fluid/barreling/barrel-side-mask.png': 'side',
    'data/base/graphics/icons/fluid/barreling/barrel-hoop-top-mask.png': 'hoop',
    'data/base/prototypes/item.lua': '  {\n    type = "item",\n    name = "barrel",\n    icon = "__base__/graphics/icons/fluid/barreling/empty-barrel.png",\n  },\n  {\n    name = "iron-plate",\n    icon = "__base__/graphics/icons/somewhere-else.png",\n  },\n'
  });
const configured = (assets: string) => folder({ [CONFIG_FILE]: JSON.stringify({ assets }) });

describe('where the icons come from', () => {
  it('is the installed game by default, read in place', () => {
    const install = game();
    const set = resolveAssets(folder(), ['/nowhere', install]);
    expect(set.kind).toBe('game');
    expect(set.manifest).toEqual({
      signal: { 'signal-A': 'icons/base/signal/signal_A.png' },
      // a picture named after the item comes first; otherwise the prototype's own icon
      item: { 'iron-plate': 'icons/base/iron-plate.png', barrel: 'icons/base/fluid/barreling/empty-barrel.png' },
      fluid: { water: 'icons/base/fluid/water.png' },
      layer: { 'barrel-side-mask': 'icons/base/fluid/barreling/barrel-side-mask.png', 'barrel-hoop-top-mask': 'icons/base/fluid/barreling/barrel-hoop-top-mask.png' }
    });
    expect(set.files.get('icons/base/iron-plate.png')).toBe(path.join(install, 'data/base/graphics/icons/iron-plate.png'));
  });

  it('can be another installation, or its data folder', () => {
    const install = game();
    for (const setting of [install, path.join(install, 'data')]) expect(resolveAssets(configured(setting), []).kind).toBe('game');
  });

  it('can be a folder of exported icons, also relative to the project', () => {
    const project = configured('my-icons');
    exportPack(resolveAssets(folder(), [game()]), path.join(project, 'my-icons'));
    const set = resolveAssets(project, [game()]);
    expect(set.kind).toBe('pack');
    expect(fs.readFileSync(set.files.get(set.manifest!.item['iron-plate'])!, 'utf8')).toBe('iron');
    // the barrel masks travel with an export
    expect(fs.readFileSync(set.files.get(set.manifest!.layer['barrel-side-mask'])!, 'utf8')).toBe('side');
  });

  it('falls back to an export in the project when there is no game', () => {
    const project = folder();
    expect(resolveAssets(project, []).kind).toBe('none');
    exportPack(resolveAssets(project, [game()]), path.join(project, PACK_FOLDER));
    expect(resolveAssets(project, []).kind).toBe('pack');
  });

  it('can be turned off, and a wrong folder is not replaced by the game', () => {
    expect(resolveAssets(configured('none'), [game()]).kind).toBe('none');
    const wrong = resolveAssets(configured('/no/such/folder'), [game()]);
    expect(wrong.kind).toBe('none');
    expect(wrong.note.replace(/\\/g, '/')).toContain('/no/such/folder');
  });

  it('says so when the configuration cannot be read, and carries on', () => {
    const set = resolveAssets(folder({ [CONFIG_FILE]: '{ assets: ' }), [game()]);
    expect(set.kind).toBe('game');
    expect(set.note).toContain(`${CONFIG_FILE} is ignored`);
  });

  it('serves nothing outside the folder, whatever a manifest says', () => {
    const outside = folder({ 'secret.png': 'secret', 'secret.txt': 'secret' });
    const pack = folder({ 'ok.png': 'ok', 'notes.txt': 'x' });
    fs.symlinkSync(path.join(outside, 'secret.png'), path.join(pack, 'link.png'));
    const escape = path.relative(pack, path.join(outside, 'secret.png'));
    fs.writeFileSync(
      path.join(pack, 'manifest.json'),
      JSON.stringify({ item: { a: 'ok.png', b: escape, c: 'link.png', d: path.join(outside, 'secret.png'), e: 'notes.txt' } })
    );
    const set = resolveAssets(configured(pack), []);
    expect(set.manifest!.item).toEqual({ a: 'ok.png' });
    expect(assetReply(set, '/ok.png')).toMatchObject({ status: 200, type: 'image/png' });
    for (const url of ['/notes.txt', `/${escape}`, '/%2e%2e/secret.png', '/link.png', '/', '/%']) expect(assetReply(set, url)).toEqual({ status: 404 });
  });

  it('answers 404 for the manifest when there are no icons', () => {
    expect(assetReply(resolveAssets(folder(), []), '/manifest.json')).toEqual({ status: 404 });
  });

  it('exports only into an empty folder or an earlier export', () => {
    const set = resolveAssets(folder(), [game()]);
    const busy = folder({ 'keep.txt': 'mine' });
    expect(() => exportPack(set, busy)).toThrow(/not empty/);
    expect(fs.readdirSync(busy)).toEqual(['keep.txt']);
    const out = path.join(folder(), 'out');
    exportPack(set, out);
    exportPack(set, out);
    expect(fs.existsSync(path.join(out, 'icons/base/iron-plate.png'))).toBe(true);
  });

  it('is never copied into a build', () => {
    expect((viteConfig as { publicDir?: unknown }).publicDir).toBe(false);
  });
});
