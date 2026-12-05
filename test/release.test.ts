import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
// @ts-expect-error plain scripts, no types
import { BUNDLED, ROOT, appProblems, appVersion, modFiles, modInfo, modProblems, modZip, parseChangelog, thirdPartyLicences } from '../scripts/lib/release.mjs';
// @ts-expect-error plain script, no types
import { makeZip, readZip } from '../scripts/lib/zip.mjs';
// @ts-expect-error plain script, no types
import { makeTarGz, readTarGz } from '../scripts/lib/tar.mjs';
import { WANTED_MOD, APP_VERSION, checkMod, compareVersions, parseVersion } from '../src/core/version.js';

/** What gets published, and that the numbers in its parts agree. */
describe('releases', () => {
  it('has a mod the mod portal accepts', () => {
    expect(modProblems()).toEqual([]);
  });

  it('keeps the app version and its changelog in step', () => {
    expect(appProblems()).toEqual([]);
  });

  it('gives the app and the mod one version number, released together', () => {
    expect(modInfo().version).toBe(appVersion());
  });

  it('builds the app for the mod version that is in the repository', () => {
    expect(WANTED_MOD).toBe(modInfo().version);
    expect(APP_VERSION).toBe(appVersion());
  });

  it('packs the mod as the game wants it: cnsim-bridge_x.y.z.zip around a folder of that name', () => {
    const zip = modZip();
    const { name, version } = modInfo();
    expect(zip.name).toBe(`${name}_${version}.zip`);
    const entries = readZip(zip.data) as { name: string; data: Buffer }[];
    expect(entries.map((e) => e.name).sort()).toEqual(modFiles().map((f: string) => `${name}_${version}/${f}`).sort());
    const info = JSON.parse(entries.find((e) => e.name === `${name}_${version}/info.json`)!.data.toString());
    expect(info.version).toBe(version);
    // nothing of the test runner, and no other game's art, goes along
    expect(entries.some((e) => /test|node_modules/.test(e.name))).toBe(false);
    expect(entries.every((e) => /\.(lua|json|txt|cfg|png)$|\/LICENSE$/.test(e.name))).toBe(true);
  });

  it('writes zips that read back exactly, keeping the executable bit', () => {
    const files = [
      { name: 'a/one.txt', data: Buffer.from('uno '.repeat(1000)) },
      { name: 'a/ünï.txt', data: Buffer.from('') },
      { name: 'a/run.sh', data: Buffer.from('#!/bin/sh\n'), mode: 0o755 }
    ];
    const back = readZip(makeZip(files)) as { name: string; data: Buffer; mode: number }[];
    expect(back.map((e) => e.name)).toEqual(files.map((f) => f.name));
    expect(back.map((e) => e.data.toString())).toEqual(files.map((f) => f.data.toString()));
    expect(back.map((e) => e.mode)).toEqual([0o644, 0o644, 0o755]);
    expect(makeZip(files).equals(makeZip(files))).toBe(true);
  });

  it('writes .tar.gz files that read back exactly, keeping the executable bit', () => {
    const files = [
      { name: 'a/one.txt', data: Buffer.from('uno '.repeat(1000)), mode: 0o644 },
      { name: 'a/empty', data: Buffer.alloc(0), mode: 0o644 },
      { name: 'a/node/node', data: Buffer.alloc(512, 7), mode: 0o755 }
    ];
    const back = readTarGz(makeTarGz(files)) as { name: string; data: Buffer; mode: number }[];
    expect(back.map((e) => [e.name, e.mode, e.data.toString('hex')])).toEqual(files.map((f) => [f.name, f.mode, f.data.toString('hex')]));
    expect(makeTarGz(files).equals(makeTarGz(files))).toBe(true);
    expect(() => makeTarGz([{ name: 'x'.repeat(101), data: Buffer.alloc(0) }])).toThrow(/too long/);
  });

  it('reads the changelog format of the mod portal, and says what is wrong', () => {
    const line = '-'.repeat(99);
    const good = `${line}\nVersion: 1.2.0\nDate: 2026-01-02\n  Features:\n    - one\n      continued\n  Bugfixes:\n    - two\n${line}\nVersion: 1.1.0\n  Changes:\n    - three\n`;
    const parsed = parseChangelog(good);
    expect(parsed.problems).toEqual([]);
    expect(parsed.versions.map((v: { version: string }) => v.version)).toEqual(['1.2.0', '1.1.0']);
    expect(parsed.versions[0].categories.Features).toEqual(['one', 'continued']);
    expect(parseChangelog(`${line}\nVersion: 1.2\n  Wishes:\n    - x\n`).problems).toHaveLength(2);
    expect(parseChangelog(`${line}\nnot a version\n`).problems).toHaveLength(1);
    expect(parseChangelog(`${line}\nVersion: 1.0.0\nDate: 02/01/2026\n`).problems[0]).toMatch(/YYYY-MM-DD/);
  });

  it('compares versions', () => {
    expect(parseVersion('0.7.0-beta')).toEqual([0, 7, 0]);
    expect(parseVersion('x')).toBeUndefined();
    expect(compareVersions('0.10.0', '0.9.5')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('0.6.0', '0.7.0')).toBeLessThan(0);
    expect(compareVersions(undefined, '0.7.0')).toBeUndefined();
    expect(checkMod('0.6.0', '0.7.0')).toBe('older');
    expect(checkMod('0.7.0', '0.7.0')).toBe('ok');
    expect(checkMod('0.8.1', '0.7.0')).toBe('newer');
    expect(checkMod(undefined, '0.7.0')).toBe('unknown');
  });

  it('ships the licences of the libraries built into the app', () => {
    const text = thirdPartyLicences() as string;
    for (const name of BUNDLED) expect(text).toContain(`${name} `);
    expect(text).toContain('Permission is hereby granted');
    // every library the app imports at run time is covered
    const dependencies = Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).dependencies).filter((d) => !d.startsWith('@types/') && !/^(typescript|vite|@vitejs\/plugin-react)$/.test(d));
    for (const dependency of dependencies) expect(BUNDLED, dependency).toContain(dependency);
  });

  it('keeps the game\'s art out of what is packaged', () => {
    // the packaging refuses a build with a factorio/ folder; the config keeps the public folder out
    const config = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
    expect(config).toMatch(/publicDir: false/);
    expect(fs.readFileSync(path.join(ROOT, 'scripts', 'package.mjs'), 'utf8')).toMatch(/must never be published/);
  });
});
