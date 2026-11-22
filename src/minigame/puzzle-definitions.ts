import { SimulationWorld } from '../core/engine/simulation-world.js';
import { ConstantCombinator } from '../core/entities/constant-combinator.js';
import { StorageChest } from '../core/entities/storage-chest.js';
import { SmallLamp } from '../core/entities/small-lamp.js';
import { SignalID, getSignal } from '../core/types/signal.js';
import { Builder, V, I } from './builder.js';

export interface TestReport {
  passed: boolean;
  /** Human-readable log of each check. */
  log: { ok: boolean; text: string }[];
}

export interface PuzzleLevel {
  id: string;
  title: string;
  difficulty: 'Beginner' | 'Intermediate' | 'Advanced' | 'Expert';
  description: string;
  objective: string;
  hints: string[];
  setup: (b: Builder) => void;
  /** Runs on a clone of the player's board. */
  test: (t: Tester) => void;
}

/** Test harness bound to a cloned world. Fixture ids are fixed per level. */
export class Tester {
  public log: { ok: boolean; text: string }[] = [];
  private failed = false;
  constructor(public world: SimulationWorld) {}

  setConstant(id: number, filters: [SignalID, number][]) {
    const c = this.world.getEntity(id);
    if (!(c instanceof ConstantCombinator)) throw new Error(`Fixture #${id} is missing`);
    c.enabled = true;
    c.sections = [{ enabled: true, filters: filters.map(([signal, count]) => ({ signal, count })) }];
    this.world.touch();
  }
  setChest(id: number, items: [SignalID, number][]) {
    const c = this.world.getEntity(id);
    if (!(c instanceof StorageChest)) throw new Error(`Fixture #${id} is missing`);
    c.inventory = items.map(([signal, count]) => ({ signal, count }));
    this.world.touch();
  }
  run(ticks: number) {
    for (let i = 0; i < ticks; i++) this.world.step();
  }
  /** Signal value read by a fixture (red + green input). */
  read(id: number, signal: SignalID): number {
    return getSignal(this.world.getEntityInput(id), signal);
  }
  lampOn(id: number): boolean {
    const l = this.world.getEntity(id);
    if (!(l instanceof SmallLamp)) throw new Error(`Fixture #${id} is missing`);
    return l.isActive;
  }
  check(ok: boolean, text: string) {
    if (this.failed) return;
    this.log.push({ ok, text });
    if (!ok) this.failed = true;
  }
  get passed() {
    return !this.failed && this.log.length > 0;
  }
  get stopped() {
    return this.failed;
  }
}

/** Fixture ids start at 1000 so player entities keep low ids. */
const F = 1000;

export const PUZZLE_LEVELS: PuzzleLevel[] = [
  {
    id: 'not-gate',
    title: '1 · The inverter',
    difficulty: 'Beginner',
    description: 'Factories often need to react when something is missing. A warning lamp should light up when the chest runs empty.',
    objective: 'The lamp (condition: check > 0) must be ON when the chest holds no iron plates and OFF when it holds any.',
    hints: [
      'A decider combinator can output a constant 1 on a signal of your choice.',
      'Condition "Iron plate = 0" → output "Check = 1" (constant). Wire chest → decider input, decider output → lamp.'
    ],
    setup: (b) => {
      b.chest(0, 2, [], { name: 'Supply chest', locked: true, id: F });
      b.lamp(10, 2, { first_signal: V('check'), comparator: '>', constant: 0 }, { name: 'Warning lamp', locked: true, id: F + 1 });
    },
    test: (t) => {
      const cases: [number, boolean][] = [[0, true], [50, false], [1, false], [0, true], [10000, false]];
      for (const [n, on] of cases) {
        t.setChest(F, n ? [[I('iron-plate'), n]] : []);
        t.run(4);
        t.check(t.lampOn(F + 1) === on, `${n} iron plates → lamp ${on ? 'ON' : 'OFF'}`);
      }
    }
  },
  {
    id: 'window',
    title: '2 · The comfort zone',
    difficulty: 'Beginner',
    description: 'Steam should be produced only while the buffer is neither too low nor too full. Factorio 2.0 deciders can combine several conditions.',
    objective: 'Light the lamp (condition: S > 0) only while 100 ≤ iron ≤ 200.',
    hints: ['Use one decider with two conditions joined by AND.', 'Iron ≥ 100 AND Iron ≤ 200 → S = 1.'],
    setup: (b) => {
      b.chest(0, 2, [], { name: 'Buffer', locked: true, id: F });
      b.lamp(10, 2, { first_signal: V('S'), comparator: '>', constant: 0 }, { name: 'Pump enable', locked: true, id: F + 1 });
    },
    test: (t) => {
      const cases: [number, boolean][] = [[0, false], [99, false], [100, true], [150, true], [200, true], [201, false], [5000, false]];
      for (const [n, on] of cases) {
        t.setChest(F, n ? [[I('iron-plate'), n]] : []);
        t.run(4);
        t.check(t.lampOn(F + 1) === on, `${n} iron → lamp ${on ? 'ON' : 'OFF'}`);
      }
    }
  },
  {
    id: 'clock-60',
    title: '3 · One-second clock',
    difficulty: 'Intermediate',
    description: 'Factorio runs at 60 ticks per second. A clock is the heartbeat for timers and sequencers.',
    objective: 'Feed signal T into the output pole so that it counts up by exactly 1 every tick and repeats with a period of 60 ticks.',
    hints: [
      'A combinator whose output is wired back into its own input remembers its value (each pass takes one tick).',
      'Constant T=1 → decider "T < 60 → T (input count)" with its output looped to its input.'
    ],
    setup: (b) => {
      b.pole(10, 2, { name: 'Output (T)', locked: true, id: F });
    },
    test: (t) => {
      t.run(120);
      const seq: number[] = [];
      for (let i = 0; i < 180; i++) {
        t.run(1);
        seq.push(t.read(F, V('T')));
      }
      t.check(seq.some((v) => v !== 0), 'Signal T reaches the output pole');
      let incOk = true;
      let wraps = 0;
      for (let i = 1; i < seq.length; i++) {
        if (seq[i] === seq[i - 1] + 1) continue;
        if (seq[i] < seq[i - 1]) wraps++;
        else incOk = false;
      }
      t.check(incOk, 'T increases by 1 every tick between resets');
      t.check(seq.every((v, i) => i < 60 || v === seq[i - 60]), 'The sequence repeats every 60 ticks');
      t.check(wraps >= 2, 'T wraps around (at least twice in 180 ticks)');
    }
  },
  {
    id: 'edge-detector',
    title: '4 · Rising-edge detector',
    difficulty: 'Advanced',
    description: 'Inserters and counters often need a single 1-tick pulse when something switches on, not a level that stays high.',
    objective: 'When S on the input combinator turns on (0 → 1), output P = 1 on the output pole for exactly one tick. Nothing should happen while S stays on or turns off.',
    hints: [
      'Combinators delay by one tick. Compare S with a delayed copy of itself.',
      'Arithmetic "S × −1 → S" acts as a delay line; add it to the live S on one network: the sum is 1 only on the first tick.'
    ],
    setup: (b) => {
      b.constant(0, 2, [], { name: 'Input S', locked: true, id: F });
      b.pole(12, 2, { name: 'Output (P)', locked: true, id: F + 1 });
    },
    test: (t) => {
      t.setConstant(F, []);
      t.run(5);
      for (let round = 1; round <= 3; round++) {
        t.setConstant(F, [[V('S'), 1]]);
        let pulses = 0;
        for (let i = 0; i < 10; i++) {
          t.run(1);
          if (t.read(F + 1, V('P')) === 1) pulses++;
          else if (t.read(F + 1, V('P')) !== 0) pulses += 100;
        }
        t.check(pulses === 1, `Rising edge #${round}: P = 1 for exactly one tick (saw ${pulses >= 100 ? 'wrong values' : pulses + ' ticks'})`);
        t.setConstant(F, []);
        let falling = 0;
        for (let i = 0; i < 8; i++) {
          t.run(1);
          if (t.read(F + 1, V('P')) !== 0) falling++;
        }
        t.check(falling === 0, `Falling edge #${round}: no output`);
      }
    }
  },
  {
    id: 'sr-latch',
    title: '5 · Backup power latch',
    difficulty: 'Advanced',
    description: 'Turn on backup steam when accumulators drop below 20% and keep it on until they are above 80% — a classic SR latch with hysteresis.',
    objective: 'The lamp (condition: B > 0) turns ON when charge A < 20, stays ON while charge rises, turns OFF once A > 80 and stays OFF until A < 20 again.',
    hints: [
      'You need memory: a decider whose output feeds back into its input.',
      'Set = A < 20, Reset = A > 80. One way: decider with conditions "A < 20 OR (B > 0 AND A ≤ 80)" → B = 1, output looped back.'
    ],
    setup: (b) => {
      b.constant(0, 2, [[V('A'), 50]], { name: 'Charge A', locked: true, id: F });
      b.lamp(12, 2, { first_signal: V('B'), comparator: '>', constant: 0 }, { name: 'Backup steam', locked: true, id: F + 1 });
    },
    test: (t) => {
      const seq: [number, boolean][] = [[50, false], [10, true], [40, true], [79, true], [81, false], [50, false], [21, false], [5, true], [60, true], [95, false]];
      for (const [a, on] of seq) {
        t.setConstant(F, [[V('A'), a]]);
        t.run(5);
        t.check(t.lampOn(F + 1) === on, `charge ${a} → lamp ${on ? 'ON' : 'OFF'}`);
      }
    }
  },
  {
    id: 'each-filter',
    title: '6 · Overflow filter',
    difficulty: 'Intermediate',
    description: 'Only items above 1000 should be sent to the overflow train. Use Each to process every item at once.',
    objective: 'Output every item from the chest whose amount is above 1000 — with its amount — to the output pole. Nothing else may appear there.',
    hints: ['Decider with condition "Each > 1000" and output "Each (input count)".'],
    setup: (b) => {
      b.chest(0, 2, [], { name: 'Storage', locked: true, id: F });
      b.pole(10, 2, { name: 'Overflow', locked: true, id: F + 1 });
    },
    test: (t) => {
      const sets: [SignalID, number][][] = [
        [[I('iron-plate'), 1500], [I('copper-plate'), 400], [I('coal'), 1001]],
        [[I('stone'), 1000], [I('steel-plate'), 9000]],
        []
      ];
      for (const items of sets) {
        t.setChest(F, items);
        t.run(4);
        const got = t.world.getEntityInput(F + 1);
        const want = Object.fromEntries(items.filter(([, n]) => n > 1000).map(([s, n]) => [`item:${s.name}`, n]));
        const ok = JSON.stringify(Object.entries(got).sort()) === JSON.stringify(Object.entries(want).sort());
        t.check(ok, `${items.length ? items.map(([s, n]) => `${s.name}=${n}`).join(', ') : 'empty chest'} → ${Object.keys(want).length ? Object.entries(want).map(([k, v]) => `${k.split(':')[1]}=${v}`).join(', ') : 'nothing'}`);
      }
    }
  },
  {
    id: 'selector-max',
    title: '7 · Lowest stock alarm',
    difficulty: 'Expert',
    description: 'The Factorio 2.0 selector combinator can sort signals. Find which resource is running lowest.',
    objective: 'Output the amount of the scarcest item (among the three chests) as signal M on the output pole.',
    hints: [
      'Wire all chests to one network: their contents add up per item.',
      'Selector "ascending, index 0" picks the smallest item; an arithmetic "Each + 0 → M" renames it to M.'
    ],
    setup: (b) => {
      b.chest(0, 0, [[I('iron-plate'), 320]], { name: 'Iron', locked: true, id: F });
      b.chest(0, 2, [[I('copper-plate'), 850]], { name: 'Copper', locked: true, id: F + 1 });
      b.chest(0, 4, [[I('steel-plate'), 190]], { name: 'Steel', locked: true, id: F + 2 });
      b.pole(12, 2, { name: 'Output (M)', locked: true, id: F + 3 });
    },
    test: (t) => {
      const cases: [number, number, number][] = [[320, 850, 190], [5, 900, 40], [700, 30, 800], [111, 112, 113]];
      for (const [a, b, c] of cases) {
        t.setChest(F, [[I('iron-plate'), a]]);
        t.setChest(F + 1, [[I('copper-plate'), b]]);
        t.setChest(F + 2, [[I('steel-plate'), c]]);
        t.run(5);
        const m = t.read(F + 3, V('M'));
        const want = Math.min(a, b, c);
        const others = Object.keys(t.world.getEntityInput(F + 3)).filter((k) => k !== 'virtual:signal-M');
        t.check(m === want && others.length === 0, `iron ${a}, copper ${b}, steel ${c} → M = ${want} (got ${m}${others.length ? ` + ${others.length} extra signal(s)` : ''})`);
      }
    }
  }
];

export function setupLevel(world: SimulationWorld, level: PuzzleLevel) {
  world.clear();
  level.setup(new Builder(world));
  world.resetSimulation();
}

export function runLevelTest(world: SimulationWorld, level: PuzzleLevel): TestReport {
  const clone = world.clone();
  clone.resetSimulation();
  const t = new Tester(clone);
  try {
    level.test(t);
  } catch (e: any) {
    t.check(false, e?.message ?? String(e));
  }
  return { passed: t.passed, log: t.log };
}
