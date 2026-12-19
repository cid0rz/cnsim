/**
 * Version 2 of the CTS and CTCS showcases in the simulator: three goods, the three switches, and
 * robots that take the goods back to the providers.
 */
import { describe, expect, it } from 'vitest';
import '../src/plugins/index.js';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { StorageChest } from '../src/core/entities/storage-chest.js';
import { longWires } from '../src/core/wire-reach.js';
import { ensureFcpu } from '../src/plugins/fcpu/builtin.js';
import { buildCts2, SETTINGS_CTS2 } from '../src/minigame/showcase/cts-2.js';
import { buildCtcs2, SETTINGS_CTCS2 } from '../src/minigame/showcase/ctcs-2.js';
import { runCase } from '../src/core/engine/test-bench.js';
import { SHOWCASES } from '../src/minigame/showcase/showcases.js';
import { SWITCHES } from '../src/minigame/showcase/v2.js';

type Goods = Record<number, { item: string; stock?: number; want?: number }>;

function play(world: SimulationWorld) {
  const step = (n: number) => {
    for (let i = 0; i < n; i++) world.step();
  };
  const set = (name: string) => {
    for (const s of Object.values(SWITCHES)) {
      const e = [...world.entities.values()].find((x) => (x.notes ?? '').startsWith(`${s}\nSwitch`)) as any;
      e.enabled = s === name;
      e.commitOutputs();
    }
  };
  return { step, set };
}

const held = (chests: StorageChest[], item: string) => chests.flatMap((c) => c.contents()).reduce((a, i) => a + (i.signal.name === item ? i.count : 0), 0);

function check(world: SimulationWorld, chests: (n: number) => StorageChest[], providers: Goods, requesters: Goods, ticks: number) {
  const { step, set } = play(world);
  expect(longWires(world)).toEqual([]);
  step(100);
  set(SWITCHES.once);
  step(ticks);
  for (const [n, r] of Object.entries(requesters)) expect(held(chests(Number(n)), r.item), `requester ${n}`).toBeGreaterThanOrEqual(r.want!);
  set(SWITCHES.cycle);
  step(30000);
  // round after round: still going, so the requesters' chests have been emptied and filled again
  set(SWITCHES.reset);
  step(18000);
  for (const [n, r] of Object.entries(requesters)) expect(held(chests(Number(n)), r.item), `requester ${n} after reset`).toBe(0);
  // a few items may stay in an inserter's hand
  for (const [n, p] of Object.entries(providers)) expect(held(chests(Number(n)), p.item), `provider ${n} after reset`).toBeGreaterThanOrEqual(p.stock! - 40);
  expect([...world.entities.values()].filter((e: any) => e.name === 'fcpu' && /error/.test(e.summary()))).toEqual([]);
}

describe('version 2 of the showcases', () => {
  it.each([15, 3])('CTCS 2 (seed %d) runs once, cycles and resets to the starting point', (seed) => {
    ensureFcpu();
    const world = new SimulationWorld();
    world.maxHistoryLength = 2;
    const c = buildCtcs2(world, seed);
    check(world, (n) => c.chests[n], SETTINGS_CTCS2.providers, SETTINGS_CTCS2.requesters, 12000);
  }, 300000);

  it('CTS 2 runs once, cycles and resets to the starting point', () => {
    ensureFcpu();
    const world = new SimulationWorld();
    world.maxHistoryLength = 2;
    const c = buildCts2(world);
    check(world, (n) => c.stations[n].chests, SETTINGS_CTS2.providers, SETTINGS_CTS2.requesters, 18000);
  }, 300000);

  it.each(['cts-2', 'ctcs-2'])('%s opens in the app with its track, probes and lessons that pass', (id) => {
    ensureFcpu();
    const world = new SimulationWorld();
    world.maxHistoryLength = 2;
    const probes = SHOWCASES.find((s) => s.id === id)!.build!(world);
    expect(probes.length).toBeGreaterThanOrEqual(8);
    expect([...world.entities.values()].filter((e) => e.name === 'straight-rail').length).toBeGreaterThan(100);
    expect(world.bench.cases).toHaveLength(2);
    for (const tc of world.bench.cases) {
      const failed = runCase(world, tc.id).results.filter((r) => !r.passed).map((r) => tc.checks.find((c) => c.id === r.checkId)!.note);
      expect(failed, tc.name).toEqual([]);
    }
  }, 300000);
});
