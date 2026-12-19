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
import { buildCtcs, PROGRAMS, PROGRAMS_RUN, RETIMINGS, SETTINGS_CTCS } from '../src/minigame/showcase/ctcs.js';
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
    expect(text(ctcs.main)).toBe(vanilla(PROGRAMS.MAIN));
    expect(text(ctcs.depot)).toBe(vanilla(PROGRAMS.DEPOT));
    expect(changed(PROGRAMS.KEY, text(ctcs.key))).toHaveLength(3);
    for (const r of Object.values(ctcs.requesters)) expect(text(r)).toBe(vanilla(PROGRAMS.REQUESTER));
    for (const p of Object.values(ctcs.providers)) expect(changed(PROGRAMS.PROVIDER, text(p))).toHaveLength(1);
    // the depot's stations differ in one line each: which of the channels they listen to
    ctcs.slots.forEach((s, k) => {
      expect(changed(PROGRAMS.STATION, text(s.fcpu))).toHaveLength(k === 0 ? 0 : 1);
      expect(text(s.fcpu)).toContain(`mov r1 mem1[${k + 1}]`);
    });
    // every retiming is said, and explained
    expect(PROGRAMS_RUN.KEY).not.toBe(PROGRAMS.KEY);
    for (const r of RETIMINGS) expect(r.why.length).toBeGreaterThan(20);
  });

  it('starts as the game would build it: the server halted, the rest running', () => {
    const { ctcs } = setUp();
    const tag = (e: any) => e.raw.tags.fcpu;
    expect(tag(ctcs.main).r).toBe(false);
    expect(tag(ctcs.key).r).toBe(true);
    expect(Object.values(ctcs.requesters).every((e) => tag(e).r === true)).toBe(true);
  });

  it('books on random channels, sends every train and starts the next round', () => {
    const { world, ctcs } = setUp();
    const departures: number[] = [];
    const seen = world.trains.states.map(() => '');
    const whites: number[] = [];
    for (let t = 1; t <= 3000; t++) {
      world.step();
      world.trains.states.forEach((s, n) => {
        if (s.status === 'moving' && seen[n] !== 'moving' && /Provider/.test(world.trains.getStop(s.target)?.raw.station ?? '')) departures.push(t);
        seen[n] = s.status;
      });
      if (ctcs.depot.debug().outputs.some((o) => /white/i.test(o.text))) whites.push(t);
    }
    // the first round books two orders of two trains, all four leave, and the depot says the round is done
    expect(departures.length).toBeGreaterThanOrEqual(5);
    expect(whites.length).toBeGreaterThanOrEqual(1);
    expect(whites[0]).toBeGreaterThan(departures[4] - 1);
    // trains went to both providers, and come home
    const names = new Set<string>();
    world.trains.states.forEach((s) => names.add(world.trains.getStop(s.stop)?.raw.station ?? ''));
    expect([...names].filter(Boolean).every((n) => /Provider|Depot/.test(n))).toBe(true);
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
