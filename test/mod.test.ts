import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const mod = path.join(root, 'factorio-mod', 'cnsim-bridge');
/** Any Lua will do: the mod is run against a stand-in for the game. */
const lua = ['lua5.2', 'lua', 'lua5.4', 'luajit'].find((name) => spawnSync(name, ['-v']).status === 0);

describe('the Factorio mod', () => {
  it.skipIf(!lua)('lets only admins control a multiplayer game, judged by who asks (needs Lua)', () => {
    const run = spawnSync(lua!, [path.join(root, 'test', 'mod', 'permissions.lua'), mod], { encoding: 'utf8' });
    expect(run.stdout + run.stderr).toBe('');
    expect(run.status).toBe(0);
  });

  it.skipIf(!lua)('shares one watch between the apps of several players, each served by its own game (needs Lua)', () => {
    const run = spawnSync(lua!, [path.join(root, 'test', 'mod', 'sharing.lua'), mod], { encoding: 'utf8' });
    expect(run.stdout + run.stderr).toBe('');
    expect(run.status).toBe(0);
  });
});
