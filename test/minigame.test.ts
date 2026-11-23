import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { PUZZLE_LEVELS, setupLevel, runLevelTest } from '../src/minigame/puzzle-definitions.js';
import { EXAMPLES, loadExample } from '../src/minigame/examples.js';
import { Builder, V, I, EACH } from '../src/minigame/builder.js';
import { getSignal } from '../src/core/types/signal.js';

const F = 1000;

/** Reference solutions: prove every challenge is solvable with real Factorio mechanics. */
const SOLUTIONS: Record<string, (b: Builder) => void> = {
  'not-gate': (b) => {
    const d = b.decider(4, 2, { conditions: [{ first_signal: I('iron-plate'), comparator: '=', constant: 0 }], outputs: [{ signal: V('check'), copy_count_from_input: false, constant: 1 }] });
    b.wire('red', b.world.getEntity(F)!, d, 'io', 'input').wire('red', d, b.world.getEntity(F + 1)!);
  },
  window: (b) => {
    const d = b.decider(4, 2, {
      conditions: [
        { first_signal: I('iron-plate'), comparator: '≥', constant: 100 },
        { first_signal: I('iron-plate'), comparator: '≤', constant: 200, compare_type: 'and' }
      ],
      outputs: [{ signal: V('S'), copy_count_from_input: false, constant: 1 }]
    });
    b.wire('red', b.world.getEntity(F)!, d, 'io', 'input').wire('red', d, b.world.getEntity(F + 1)!);
  },
  'clock-60': (b) => {
    const c = b.constant(2, 2, [[V('T'), 1]]);
    const d = b.decider(4, 2, { conditions: [{ first_signal: V('T'), comparator: '<', constant: 60 }], outputs: [{ signal: V('T'), copy_count_from_input: true }] });
    b.wire('green', c, d, 'io', 'input').wire('red', d, d, 'output', 'input').wire('red', d, b.world.getEntity(F)!);
  },
  'edge-detector': (b) => {
    const s = b.world.getEntity(F)!;
    const delay = b.arithmetic(3, 0, { first_signal: V('S'), operation: '*', second_constant: -1, output_signal: V('S') });
    const det = b.decider(6, 2, { conditions: [{ first_signal: V('S'), comparator: '>', constant: 0 }], outputs: [{ signal: V('P'), copy_count_from_input: false, constant: 1 }] });
    b.wire('green', s, delay, 'io', 'input').wire('green', s, det, 'io', 'input').wire('red', delay, det, 'output', 'input').wire('red', det, b.world.getEntity(F + 1)!);
  },
  'sr-latch': (b) => {
    const d = b.decider(5, 2, {
      conditions: [
        { first_signal: V('A'), comparator: '<', constant: 20 },
        { first_signal: V('B'), comparator: '>', constant: 0, compare_type: 'or' },
        { first_signal: V('A'), comparator: '≤', constant: 80, compare_type: 'and' }
      ],
      outputs: [{ signal: V('B'), copy_count_from_input: false, constant: 1 }]
    });
    b.wire('green', b.world.getEntity(F)!, d, 'io', 'input').wire('red', d, d, 'output', 'input').wire('red', d, b.world.getEntity(F + 1)!);
  },
  'each-filter': (b) => {
    const d = b.decider(4, 2, { conditions: [{ first_signal: EACH, comparator: '>', constant: 1000 }], outputs: [{ signal: EACH, copy_count_from_input: true }] });
    b.wire('red', b.world.getEntity(F)!, d, 'io', 'input').wire('red', d, b.world.getEntity(F + 1)!);
  },
  'sum-all': (b) => {
    const a = b.arithmetic(4, 2, { first_signal: EACH, operation: '+', second_constant: 0, output_signal: V('T') });
    b.wire('red', b.world.getEntity(F)!, a, 'io', 'input').wire('red', a, b.world.getEntity(F + 1)!);
  },
  'item-types': (b) => {
    const sc = b.selector(4, 2, { operation: 'count', count_signal: V('C') });
    b.wire('red', b.world.getEntity(F)!, sc, 'io', 'input').wire('red', sc, b.world.getEntity(F + 1)!);
  },
  mux: (b) => {
    const ren = b.arithmetic(10, 2, { first_signal: EACH, operation: '+', second_constant: 0, output_signal: V('O') });
    (['A', 'B', 'C'] as const).forEach((n, i) => {
      const d = b.decider(5, i * 2, { conditions: [{ first_signal: V('S'), comparator: '=', constant: i + 1 }], outputs: [{ signal: V(n), copy_count_from_input: true }] });
      b.wire('red', b.world.getEntity(F)!, d, 'io', 'input').wire('red', b.world.getEntity(F + 1)!, d, 'io', 'input').wire('green', d, ren);
    });
    b.wire('red', ren, b.world.getEntity(F + 2)!);
  },
  blinker: (b) => {
    const c = b.constant(0, 0, [[V('T'), 1]]);
    const clk = b.decider(3, 0, { conditions: [{ first_signal: V('T'), comparator: '<', constant: 60 }], outputs: [{ signal: V('T'), copy_count_from_input: true }] });
    const d = b.decider(7, 2, { conditions: [{ first_signal: V('T'), comparator: '<', constant: 30 }], outputs: [{ signal: V('L'), copy_count_from_input: false, constant: 1 }] });
    b.wire('green', c, clk, 'io', 'input').wire('red', clk, clk, 'output', 'input').wire('red', clk, d).wire('red', d, b.world.getEntity(F)!);
  },
  register: (b) => {
    const v = b.world.getEntity(F)!, w = b.world.getEntity(F + 1)!;
    const hold = b.decider(5, 0, {
      conditions: [{ first_signal: V('W'), first_signal_networks: { red: false, green: true }, comparator: '=', constant: 0 }],
      outputs: [{ signal: V('V'), copy_count_from_input: true, networks: { red: true, green: false } }]
    });
    const write = b.decider(5, 4, {
      conditions: [{ first_signal: V('W'), first_signal_networks: { red: false, green: true }, comparator: '>', constant: 0 }],
      outputs: [{ signal: V('V'), copy_count_from_input: true, networks: { red: false, green: true } }]
    });
    for (const d of [hold, write]) b.wire('green', v, d, 'io', 'input').wire('green', w, d, 'io', 'input');
    b.wire('red', hold, hold, 'output', 'input').wire('red', write, hold, 'output', 'input').wire('red', hold, b.world.getEntity(F + 2)!);
  },
  'pulse-counter': (b) => {
    const s = b.world.getEntity(F)!;
    const delay = b.arithmetic(3, 0, { first_signal: V('S'), operation: '*', second_constant: -1, output_signal: V('S') });
    const edge = b.decider(6, 2, { conditions: [{ first_signal: V('S'), comparator: '>', constant: 0 }], outputs: [{ signal: V('C'), copy_count_from_input: false, constant: 1 }] });
    const acc = b.arithmetic(10, 2, { first_signal: V('C'), operation: '+', second_constant: 0, output_signal: V('C') });
    b.wire('green', s, delay, 'io', 'input').wire('green', s, edge, 'io', 'input').wire('red', delay, edge, 'output', 'input');
    b.wire('green', edge, acc).wire('red', acc, acc, 'output', 'input').wire('red', acc, b.world.getEntity(F + 1)!);
  },
  'selector-max': (b) => {
    const sel = b.selector(4, 2, { operation: 'select', select_max: false, index_constant: 0 });
    const ren = b.arithmetic(7, 2, { first_signal: EACH, operation: '+', second_constant: 0, output_signal: V('M') });
    for (const id of [F, F + 1, F + 2]) b.wire('red', b.world.getEntity(id)!, sel, 'io', 'input');
    b.wire('green', sel, ren).wire('green', ren, b.world.getEntity(F + 3)!);
  }
};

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
