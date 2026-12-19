/**
 * The CTS showcase run in the simulator: the author's six fCPU programs book orders and send the
 * trains of the board built by src/minigame/showcase/cts.ts.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import '../src/plugins/index.js';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { runCase } from '../src/core/engine/test-bench.js';
import { StorageChest } from '../src/core/entities/storage-chest.js';
import { appliedPacks, applyPack, removePack } from '../src/core/mods/registry.js';
import { FCPU_STAND_IN, ensureFcpu } from '../src/plugins/fcpu/builtin.js';
import { ctsBoard } from '../src/minigame/showcase/cts-board.js';
import { buildCts, Cts, PROGRAMS_RUN, SETTINGS_CTS } from '../src/minigame/showcase/cts.js';
import { SHOWCASES } from '../src/minigame/showcase/showcases.js';

function setUp() {
  ensureFcpu();
  const world = new SimulationWorld();
  world.maxHistoryLength = 2;
  const cts = buildCts(world);
  const total = (ids: number[]) => ids.reduce((sum, id) => sum + (world.getEntity(id) as StorageChest).contents().reduce((a, c) => a + c.count, 0), 0);
  const chestTotal = (n: number) => total(cts.stations[n].chests.map((c) => c.id));
  const at = (n: number) => world.trains.getStop(world.trains.states[n].stop)?.raw.station as string | undefined;
  /** What each train carries when it leaves a provider. */
  const loads: { tick: number; train: number; items: number; to?: string }[] = [];
  const seen = world.trains.states.map(() => 'idle');
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      world.step();
      world.trains.states.forEach((s, n) => {
        if (s.status === 'moving' && seen[n] !== 'moving' && /Provider/.test(world.trains.getStop(s.from)?.raw.station ?? '')) {
          loads.push({ tick: world.currentTick, train: n + 1, items: Object.values(world.trains.cargo(n)).reduce((a, b) => a + b, 0), to: world.trains.getStop(s.target)?.raw.station });
        }
        seen[n] = s.status;
      });
    }
  };
  return { world, cts, chestTotal, at, loads, run };
}

describe('CTS showcase', () => {
  it('runs the author’s programs unchanged, apart from the goods a requester asks for', () => {
    const { cts } = setUp();
    const text = (e: any) => e.programText as string;
    expect(text(cts.stations[1].main)).toBe(PROGRAMS_RUN.SERVER_MAIN);
    expect(text(cts.stations[1].aux)).toBe(PROGRAMS_RUN.SERVER_AUX);
    for (const n of [4, 5]) {
      expect(text(cts.stations[n].main)).toBe(PROGRAMS_RUN.PROVIDER);
      expect(text(cts.stations[n].aux)).toBe(PROGRAMS_RUN.PROVIDER_AUX);
    }
    for (const n of [2, 3]) expect(text(cts.stations[n].aux)).toBe(PROGRAMS_RUN.REQUESTER_AUX);
    expect(text(cts.stations[2].main)).toBe(PROGRAMS_RUN.REQUESTER);
    // requester 3 wants iron plates: the one line the author's readme says to change
    expect(text(cts.stations[3].main)).toBe(PROGRAMS_RUN.REQUESTER.replace('[item=wood]', '[item=iron-plate]'));
    expect(text(cts.stations[3].main).split('\n').filter((l, i) => l !== PROGRAMS_RUN.REQUESTER.split('\n')[i])).toHaveLength(1);
  });

  it('books, loads, delivers and brings every train home', () => {
    const { cts, chestTotal, loads, run, world } = setUp();
    expect(chestTotal(4)).toBe(6000);
    run(12000);
    // 2000 wood: three trains, each carrying its third (the aux fCPU lets one go at 2000 / 3 = 666)
    const wood = loads.filter((l) => l.to?.includes('signal-2'));
    expect(wood).toHaveLength(3);
    for (const l of wood) expect(l.items, `train ${l.train}`).toBeGreaterThanOrEqual(666);
    for (const l of wood) expect(l.items).toBeLessThan(700);
    expect(chestTotal(2)).toBe(wood.reduce((a, l) => a + l.items, 0));
    expect(chestTotal(2)).toBeGreaterThanOrEqual(2000);
    // what left the provider's chests is in the requester's, apart from what the four inserters hold in their hands
    expect(6000 - chestTotal(4) - chestTotal(2)).toBeGreaterThanOrEqual(0);
    expect(6000 - chestTotal(4) - chestTotal(2)).toBeLessThanOrEqual(20);
    // iron plates: one train is enough, and it carries the whole 2000
    const iron = loads.filter((l) => l.to?.includes('signal-3'));
    expect(iron).toHaveLength(1);
    expect(iron[0].items).toBe(2000);
    expect(chestTotal(3)).toBe(2000);
    // every train is back in a depot slot, empty, and every aux fCPU has gone back to sleep
    world.trains.states.forEach((s, n) => {
      expect(world.trains.describe(n), `train ${n + 1}`).toBe('Waiting at Depot');
      expect(world.trains.cargo(n)).toEqual({});
    });
    for (const s of Object.values(cts.stations)) expect((s.aux as any).debug().status, `${s.role} ${s.number}`).toBe('halted');
  }, 400000);

  it('asks again once what was delivered has been used', () => {
    const { cts, chestTotal, loads, run } = setUp();
    run(12000);
    const first = loads.length;
    for (const c of cts.stations[2].chests) {
      c.inventory = [];
      c.held = [];
    }
    expect(chestTotal(2)).toBe(0);
    // the requester looks at its stock once a minute
    run(12000);
    expect(loads.length - first).toBeGreaterThanOrEqual(3);
    expect(chestTotal(2)).toBeGreaterThanOrEqual(2000);
  }, 400000);

  it('is the same board as a blueprint, with its programs and its trains', () => {
    const { world, run } = setUp();
    const text = world.exportBlueprint('CTS');
    const again = new SimulationWorld();
    again.maxHistoryLength = 2;
    expect(again.loadBlueprint(text).join(' ')).not.toMatch(/fcpu/);
    expect(again.trains.trains).toHaveLength(SETTINGS_CTS.slots.length);
    // a blueprint does not carry what the chests hold
    for (const chest of [...again.entities.values()].filter((e): e is StorageChest => e instanceof StorageChest)) {
      const was = [...world.entities.values()].find((e) => e instanceof StorageChest && e.position.x === chest.position.x && e.position.y === chest.position.y) as StorageChest;
      chest.inventory = was.inventory;
    }
    again.resetSimulation();
    run(300);
    for (let i = 0; i < 300; i++) again.step();
    // the first train has set off for provider 4 in both
    expect(world.trains.states.map((s) => s.status)).toEqual(again.trains.states.map((s) => s.status));
    expect(world.trains.describe(0)).toMatch(/\[4\] Provider/);
    expect(again.trains.describe(0)).toBe(world.trains.describe(0));
  });

  it('teaches in five lessons that pass, and the lessons can fail', () => {
    const world = new SimulationWorld();
    world.maxHistoryLength = 2;
    const probes = ctsBoard(world);
    expect(probes.length).toBeGreaterThanOrEqual(6);
    expect(world.bench.cases).toHaveLength(5);
    for (const tc of world.bench.cases) {
      const result = runCase(world, tc.id);
      expect(result.results).toHaveLength(tc.checks.length);
      const failed = result.results.filter((r) => !r.passed).map((r) => ({ ...r, note: tc.checks.find((c) => c.id === r.checkId)!.note }));
      expect(failed, tc.name).toEqual([]);
    }
    // a wrong expectation is caught
    world.bench.cases[0].checks[0].value = 7;
    expect(runCase(world, world.bench.cases[0].id).results.some((r) => !r.passed)).toBe(true);
  }, 300000);

  it('is listed with the showcases and builds into an empty board', () => {
    const entry = SHOWCASES.find((s) => s.id === 'cts')!;
    expect(entry.build).toBeTypeOf('function');
    const world = new SimulationWorld();
    expect(entry.build!(world).length).toBeGreaterThan(0);
    expect([...world.entities.values()].filter((e) => e.name === 'fcpu')).toHaveLength(10);
  });

  it('uses the player’s own import of the mod when there is one', () => {
    removePack('fcpu');
    ensureFcpu();
    expect(appliedPacks().find((p) => p.mod.name === 'fcpu')?.mod.version).toBe('0');
    const own = { ...FCPU_STAND_IN, mod: { ...FCPU_STAND_IN.mod, version: '0.4.65' } };
    applyPack(own);
    ensureFcpu();
    expect(appliedPacks().find((p) => p.mod.name === 'fcpu')?.mod.version).toBe('0.4.65');
    removePack('fcpu');
    ensureFcpu();
  });

  it('keeps the author’s programs and licence next to the board', () => {
    for (const f of ['server_main', 'server_aux', 'REQU', 'requ_aux', 'PROV', 'prov_aux']) expect(fs.existsSync(`showcases/cts/programs/${f}.asm`)).toBe(true);
  });
});
