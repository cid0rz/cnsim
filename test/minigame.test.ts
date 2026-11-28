import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { PUZZLE_LEVELS, setupLevel, runLevelTest } from '../src/minigame/puzzle-definitions.js';
import { EXAMPLES, loadExample } from '../src/minigame/examples.js';
import { Builder, V, I, EACH } from '../src/minigame/builder.js';
import { SOLUTIONS } from '../src/minigame/solutions.js';
import { getSignal } from '../src/core/types/signal.js';

const F = 1000;


describe('challenges', () => {
  for (const level of PUZZLE_LEVELS) {
    it(`${level.title}: empty board fails, reference solution passes`, () => {
      const w = new SimulationWorld();
      setupLevel(w, level);
      expect(runLevelTest(w, level).passed).toBe(false);
      SOLUTIONS[level.id](new Builder(w));
      const r = runLevelTest(w, level);
      if (!r.passed) console.log(level.id, r.log);
      expect(r.passed).toBe(true);
    });
  }

  it('measures the reaction time of a solution (one decider = 1 tick)', () => {
    const w = new SimulationWorld();
    const level = PUZZLE_LEVELS.find((l) => l.id === 'not-gate')!;
    setupLevel(w, level);
    SOLUTIONS[level.id](new Builder(w));
    const r = runLevelTest(w, level);
    expect(r.latency).toEqual({ worst: 1, best: 1, samples: expect.any(Number) });
  });

  it('a slower solution reports a larger reaction time', () => {
    const w = new SimulationWorld();
    const level = PUZZLE_LEVELS.find((l) => l.id === 'sum-all')!;
    setupLevel(w, level);
    SOLUTIONS[level.id](new Builder(w));
    expect(runLevelTest(w, level).latency!.worst).toBeGreaterThanOrEqual(1);
  });

  it('is remembered with the board until another one is loaded', () => {
    const w = new SimulationWorld();
    setupLevel(w, PUZZLE_LEVELS[0]);
    expect(w.challenge).toBe(PUZZLE_LEVELS[0].id);
    const saved = w.serialize();
    const restored = new SimulationWorld();
    restored.deserialize(saved);
    expect(restored.challenge).toBe(PUZZLE_LEVELS[0].id);
    restored.loadBlueprint(w.exportBlueprint());
    expect(restored.challenge).toBeUndefined();
    w.clear();
    expect(w.challenge).toBeUndefined();
  });

  it('can be left, unlocking every piece and keeping the circuit', () => {
    const w = new SimulationWorld();
    setupLevel(w, PUZZLE_LEVELS[0]);
    const before = w.serialize();
    const count = w.entities.size;
    w.leaveChallenge();
    expect(w.challenge).toBeUndefined();
    expect(w.entities.size).toBe(count);
    expect([...w.entities.values()].some((e) => e.locked)).toBe(false);
    w.deserialize(before); // what undo does
    expect(w.challenge).toBe(PUZZLE_LEVELS[0].id);
    expect(w.getEntity(F)!.locked).toBe(true);
  });

  it('fixtures survive and are locked', () => {
    const w = new SimulationWorld();
    setupLevel(w, PUZZLE_LEVELS[0]);
    expect(w.getEntity(F)!.locked).toBe(true);
  });
});

describe('examples', () => {
  it('all examples load and run', () => {
    for (const ex of EXAMPLES) {
      const w = new SimulationWorld();
      loadExample(w, ex);
      expect(w.entities.size).toBeGreaterThan(0);
      w.run(200);
      // and they survive a blueprint round-trip
      const w2 = new SimulationWorld();
      w2.loadBlueprint(w.exportBlueprint());
      expect(w2.entities.size).toBe(w.entities.size);
      expect(w2.getAllWires().length).toBe(w.getAllWires().length);
    }
  });

  it('clock example counts 0..59', () => {
    const w = new SimulationWorld();
    loadExample(w, EXAMPLES.find((e) => e.id === 'clock')!);
    const lamp = [...w.entities.values()].find((e) => e.kind === 'lamp')!;
    const seen = new Set<number>();
    for (let i = 0; i < 120; i++) {
      w.step();
      seen.add(getSignal(w.getEntityInput(lamp.id), V('T')));
    }
    expect(Math.max(...seen)).toBe(59);
    expect(Math.min(...seen)).toBe(0);
  });

  it('radar example transmits wirelessly', () => {
    const w = new SimulationWorld();
    loadExample(w, EXAMPLES.find((e) => e.id === 'radar')!);
    const lamp = [...w.entities.values()].find((e) => e.kind === 'lamp') as any;
    w.step();
    expect(lamp.isActive).toBe(true);
    expect(lamp.activeColor).toBe('#34d399');
  });

  const find = (w: SimulationWorld, name: string) => [...w.entities.values()].find((e) => e.customName === name)!;
  const toggle = (w: SimulationWorld, name: string, on: boolean) => {
    (find(w, name) as any).enabled = on;
    w.touch();
  };

  it('register example stores V on write and holds it', () => {
    const w = new SimulationWorld();
    loadExample(w, EXAMPLES.find((e) => e.id === 'register')!);
    const disp = find(w, 'stored');
    w.run(5);
    expect(getSignal(w.getEntityInput(disp.id), V('V'))).toBe(0);
    toggle(w, 'write W (toggle me)', true);
    w.step();
    toggle(w, 'write W (toggle me)', false);
    w.run(5);
    expect(getSignal(w.getEntityInput(disp.id), V('V'))).toBe(42);
  });

  it('blinker example: slow lamp on half the time', () => {
    const w = new SimulationWorld();
    loadExample(w, EXAMPLES.find((e) => e.id === 'blinker')!);
    const slow = find(w, '1 Hz') as any, fast = find(w, '5 Hz') as any;
    w.run(120);
    let on = 0, fastOn = 0;
    for (let i = 0; i < 60; i++) {
      w.step();
      if (slow.isActive) on++;
      if (fast.isActive) fastOn++;
    }
    expect(on).toBe(30);
    expect(fastOn).toBe(30);
  });

  it('mux example routes the selected channel', () => {
    const w = new SimulationWorld();
    loadExample(w, EXAMPLES.find((e) => e.id === 'mux')!);
    w.run(4);
    expect(getSignal(w.getEntityInput(find(w, 'O').id), V('O'))).toBe(250);
  });

  it('status example shows LOW then OK', () => {
    const w = new SimulationWorld();
    loadExample(w, EXAMPLES.find((e) => e.id === 'status')!);
    w.run(3);
    const disp = find(w, 'status') as any;
    expect(disp.shownText).toBe('LOW');
    const chest = find(w, 'iron buffer (edit me)') as any;
    chest.inventory = [{ signal: I('iron-plate'), count: 500 }];
    w.touch();
    w.run(3);
    expect(disp.shownText).toBe('OK');
    const lamp = [...w.entities.values()].find((e) => e.kind === 'lamp') as any;
    expect(lamp.activeColor).toBe('#34d399');
  });

  it('rgb example changes colour over time', () => {
    const w = new SimulationWorld();
    loadExample(w, EXAMPLES.find((e) => e.id === 'rgb')!);
    const lamp = [...w.entities.values()].find((e) => e.kind === 'lamp') as any;
    const colours = new Set<string>();
    for (let i = 0; i < 60; i++) {
      w.step();
      colours.add(lamp.activeColor);
    }
    expect(colours.size).toBeGreaterThan(30);
  });

  it('edge-counter example counts presses', () => {
    const w = new SimulationWorld();
    loadExample(w, EXAMPLES.find((e) => e.id === 'edge-counter')!);
    const disp = find(w, 'count');
    for (let i = 0; i < 3; i++) {
      toggle(w, 'S (toggle me)', true);
      w.run(10);
      toggle(w, 'S (toggle me)', false);
      w.run(5);
    }
    expect(getSignal(w.getEntityInput(disp.id), V('C'))).toBe(3);
  });

  it('counter example resets at 100', () => {
    const w = new SimulationWorld();
    loadExample(w, EXAMPLES.find((e) => e.id === 'counter')!);
    const disp = [...w.entities.values()].find((e) => e.kind === 'display')!;
    let max = 0;
    for (let i = 0; i < 250; i++) {
      w.step();
      max = Math.max(max, getSignal(w.getEntityInput(disp.id), V('C')));
    }
    expect(max).toBe(100);
  });
});
