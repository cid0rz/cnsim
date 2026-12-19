/**
 * The CTCS showcase run in the simulator: the author's six fCPU programs book orders on random
 * channels and the depot's stations send the trains of the board built by
 * src/minigame/showcase/ctcs.ts.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import '../src/plugins/index.js';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { runCase } from '../src/core/engine/test-bench.js';
import { appliedPacks } from '../src/core/mods/registry.js';
import { ensureFcpu } from '../src/plugins/fcpu/builtin.js';
import { FcpuEntity } from '../src/plugins/fcpu/entity.js';
import { ctcsBoard } from '../src/minigame/showcase/ctcs-board.js';
import { ADDITIONS, buildCtcs, PROGRAMS, PROGRAMS_RUN, RETIMINGS, SETTINGS_CTCS } from '../src/minigame/showcase/ctcs.js';
import { vanilla } from '../src/minigame/showcase/cts.js';
import { SHOWCASES } from '../src/minigame/showcase/showcases.js';

function setUp(seed?: number) {
  ensureFcpu();
  const world = new SimulationWorld();
  world.maxHistoryLength = 2;
  const ctcs = buildCtcs(world, seed);
  return { world, ctcs };
}

/** The text lines that differ between two versions of a program. */
const changed = (a: string, b: string) => vanilla(a).split('\n').flatMap((l, i) => (l !== b.split('\n')[i] ? [i + 1] : []));

describe('CTCS showcase', () => {
  it('runs the author’s programs, with the few lines the board retimes and the station’s own channel', () => {
    const { ctcs } = setUp();
    const text = (e: any) => e.programText as string;
    expect(changed(PROGRAMS.MAIN, text(ctcs.main))).toHaveLength(1);
    expect(text(ctcs.depot)).toBe(vanilla(PROGRAMS.DEPOT));
    expect(changed(PROGRAMS.KEY, text(ctcs.key))).toHaveLength(4);
    // the stations' programs differ from the author's by the listed changes and nothing else
    const undone = (name: 'REQUESTER' | 'PROVIDER', run: string) => [...RETIMINGS, ...ADDITIONS].filter((r) => r.program === name).reduceRight((t, r) => t.replace(r.to, r.from), run);
    for (const r of Object.values(ctcs.requesters)) expect(undone('REQUESTER', text(r))).toBe(vanilla(PROGRAMS.REQUESTER));
    for (const p of Object.values(ctcs.providers)) expect(undone('PROVIDER', text(p))).toBe(vanilla(PROGRAMS.PROVIDER));
    // the depot's stations differ in one line each: which of the channels they listen to
    ctcs.slots.forEach((s, k) => {
      expect(changed(PROGRAMS.STATION, text(s.fcpu))).toHaveLength(k === 0 ? 0 : 1);
      expect(text(s.fcpu)).toContain(`mov r1 mem1[${k + 1}]`);
    });
    // every retiming is said, and explained
    expect(PROGRAMS_RUN.KEY).not.toBe(PROGRAMS.KEY);
    for (const r of [...RETIMINGS, ...ADDITIONS]) expect(r.why.length).toBeGreaterThan(20);
  });

  it('starts as the game would build it: the server halted, the rest running', () => {
    const { ctcs } = setUp();
    const tag = (e: any) => e.raw.tags.fcpu;
    expect(tag(ctcs.main).r).toBe(false);
    expect(tag(ctcs.key).r).toBe(true);
    expect(Object.values(ctcs.requesters).every((e) => tag(e).r === true)).toBe(true);
  });

  it('books on random channels, loads, delivers and brings every train home', () => {
    const { world, ctcs } = setUp();
    let white = 0;
    let rounds = 0;
    let grey = false;
    for (let t = 1; t <= 9000; t++) {
      world.step();
      const now = ctcs.main.debug().outputs.some((o) => /grey/i.test(o.text));
      if (now && !grey) rounds++;
      grey = now;
      if (!white && ctcs.depot.debug().outputs.some((o) => /white/i.test(o.text))) white = t;
    }
    const wood = (n: number) => ctcs.chests[n].reduce((sum, chest) => sum + chest.contents().reduce((a, i) => a + i.count, 0), 0);
    // each requester has what it lacked, taken out of the providers' chests, to within what the inserters overshoot
    expect(wood(1)).toBeGreaterThanOrEqual(1000);
    expect(wood(2)).toBeGreaterThanOrEqual(2000);
    expect(wood(1) + wood(2) + wood(7) + wood(8)).toBe(10000);
    expect(white).toBeGreaterThan(0);
    // the rounds go on after the orders are served, though nobody asks for anything: no station is left waiting for ever
    expect(rounds).toBeGreaterThan(10);
    expect(world.trains.states.every((s) => world.trains.getStop(s.stop)?.raw.station === 'Depot' && s.status !== 'moving')).toBe(true);
  }, 300000);

  it('is the same every time, and the seed changes the dice', () => {
    const grab = (seed: number) => {
      const { world, ctcs } = setUp(seed);
      const bus: string[] = [];
      for (let t = 1; t <= 60; t++) {
        world.step();
        bus.push(JSON.stringify(world.getNetworkSignals(ctcs.key.id, 1)));
      }
      return bus.join('|');
    };
    expect(grab(3)).toBe(grab(3));
    const others = [1, 2, 4, 5, 6].map(grab);
    expect(others.some((o) => o !== grab(3))).toBe(true);
  }, 120000);

  it('has lessons that pass, and a wrong one fails', () => {
    ensureFcpu();
    const world = new SimulationWorld();
    world.maxHistoryLength = 2;
    const probes = ctcsBoard(world);
    expect(probes.length).toBeGreaterThanOrEqual(6);
    expect(world.bench.cases).toHaveLength(7);
    for (const tc of world.bench.cases) {
      const result = runCase(world, tc.id);
      expect(result.results).toHaveLength(tc.checks.length);
      const failed = result.results.filter((r) => !r.passed).map((r) => ({ ...r, note: tc.checks.find((c) => c.id === r.checkId)!.note }));
      expect(failed, tc.name).toEqual([]);
    }
    world.bench.cases[0].checks[0].value = 7;
    expect(runCase(world, world.bench.cases[0].id).results.some((r) => !r.passed)).toBe(true);
  }, 900000);

  it('is listed with the showcases and builds into an empty board', () => {
    const entry = SHOWCASES.find((s) => s.id === 'ctcs')!;
    expect(entry.build).toBeTypeOf('function');
    const world = new SimulationWorld();
    expect(entry.build!(world).length).toBeGreaterThan(0);
    const cpus = [...world.entities.values()].filter((e) => e.name === 'fcpu');
    // server (2), depot (1), requesters (2), providers (2), one station for each channel (4)
    expect(cpus).toHaveLength(2 + 1 + 2 + 2 + SETTINGS_CTCS.channels.length);
    expect(cpus.every((e) => e instanceof FcpuEntity)).toBe(true);
    expect(appliedPacks().some((p) => p.mod.name === 'fcpu')).toBe(true);
  });

  it('has the programs as files', () => {
    for (const f of ['CCMain-S', 'CCKey-S', 'CCREQ', 'CCPROV', 'DEPOTMAIN', 'D-Station']) expect(fs.existsSync(`showcases/ctcs/programs/${f}.asm`)).toBe(true);
  });
});
