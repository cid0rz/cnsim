import { SimulationWorld } from '../core/engine/simulation-world.js';
import { ConstantCombinator } from '../core/entities/constant-combinator.js';
import { StorageChest } from '../core/entities/storage-chest.js';
import { SmallLamp } from '../core/entities/small-lamp.js';
import { SignalID, getSignal } from '../core/types/signal.js';
import { Builder, V, I } from './builder.js';
import { GenericEntity } from '../core/entities/passive.js';
import { createBench } from '../core/engine/test-bench.js';
import type { Drive } from '../core/engine/script.js';
import { HOLD, Recorder, SolutionStats, buildStats, costOf, robustDelays } from '../core/metrics.js';
import { HARD_LEVELS } from './hard-levels.js';

export interface TestReport {
  passed: boolean;
  /** Ticks the circuit takes to carry an input change to an output fixture (worst case). */
  latency?: { worst: number; best: number; samples: number };
  /** Human-readable log of each check, with the tick it looks at. */
  log: { ok: boolean; text: string; tick: number }[];
}

/** One change a level's test makes to a fixture. */
export interface FixtureChange {
  tick: number;
  id: number;
  filters?: [SignalID, number][];
  items?: [SignalID, number][];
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
  public log: TestReport['log'] = [];
  public changes: FixtureChange[] = [];
  private failed = false;
  /** Reaction times (ticks) measured between an input change and the signals changing an output fixture. */
  public latencies: number[] = [];
  private pendingSince: number | null = null;
  private lastPrint = '';
  /** Called after every tick the test runs and every change it makes to a fixture. */
  public onTick?: () => void;
  constructor(public world: SimulationWorld) {}

  /**
   * What the circuit delivers to every locked sink fixture. A lamp's own one-tick delay is left
   * out, so the reaction time counts only what the player's circuit adds.
   */
  private fingerprint(): string {
    return this.outputs().join('|');
  }
  /** The same, fixture by fixture. */
  public outputs(): string[] {
    const parts: string[] = [];
    for (const e of this.world.entities.values()) {
      if (!e.locked || e.isStaticSource) continue;
      const input = this.world.getEntityInput(e.id);
      parts.push(`${e.id}:${e instanceof SmallLamp ? e.stateFor(input) : JSON.stringify(input)}`);
    }
    return parts;
  }
  private beginInputChange() {
    this.lastPrint = this.fingerprint();
  }
  private endInputChange() {
    const now = this.fingerprint();
    if (now !== this.lastPrint) {
      this.latencies.push(0); // direct wire from the input to the fixture
      this.pendingSince = null;
    } else {
      this.pendingSince = this.world.currentTick;
    }
    this.lastPrint = now;
  }

  setConstant(id: number, filters: [SignalID, number][]) {
    const c = this.world.getEntity(id);
    if (!(c instanceof ConstantCombinator)) throw new Error(`Fixture #${id} is missing`);
    this.changes.push({ tick: this.world.currentTick, id, filters });
    this.beginInputChange();
    c.enabled = true;
    c.sections = [{ enabled: true, filters: filters.map(([signal, count]) => ({ signal, count })) }];
    this.world.touch();
    this.endInputChange();
    this.onTick?.();
  }
  setChest(id: number, items: [SignalID, number][]) {
    const c = this.world.getEntity(id);
    if (!(c instanceof StorageChest)) throw new Error(`Fixture #${id} is missing`);
    this.changes.push({ tick: this.world.currentTick, id, items });
    this.beginInputChange();
    c.inventory = items.map(([signal, count]) => ({ signal, count }));
    this.world.touch();
    this.endInputChange();
    this.onTick?.();
  }
  run(ticks: number) {
    for (let i = 0; i < ticks; i++) {
      this.world.step();
      if (this.pendingSince !== null) {
        const fp = this.fingerprint();
        if (fp !== this.lastPrint) {
          this.latencies.push(this.world.currentTick - this.pendingSince);
          this.pendingSince = null;
          this.lastPrint = fp;
        }
      }
      this.onTick?.();
    }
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
  /** Whether the enable / close / open condition of a placeholder entity currently holds. */
  conditionMet(id: number): boolean {
    const g = this.world.getEntity(id);
    if (!(g instanceof GenericEntity)) throw new Error(`Fixture #${id} is missing`);
    return g.conditionMet;
  }
  /** Value a placeholder entity reads for a "set from circuit" control (e.g. the train limit). */
  control(id: number, field: string): number | undefined {
    const g = this.world.getEntity(id);
    if (!(g instanceof GenericEntity)) throw new Error(`Fixture #${id} is missing`);
    return g.controlValues[field];
  }
  check(ok: boolean, text: string) {
    if (this.failed) return;
    this.log.push({ ok, text, tick: this.world.currentTick });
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

const LEVELS: PuzzleLevel[] = [
  {
    id: 'not-gate',
    title: 'The inverter',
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
    title: 'The comfort zone',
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
    title: 'One-second clock',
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
    title: 'Rising-edge detector',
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
    title: 'Backup power latch',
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
    title: 'Overflow filter',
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
    title: 'Lowest stock alarm',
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

/** Extra levels (added later); merged into PUZZLE_LEVELS in difficulty order below. */
const MORE_LEVELS: PuzzleLevel[] = [
  {
    id: 'sum-all',
    title: 'Inventory total',
    difficulty: 'Beginner',
    description: 'The logistics manager wants one number: how many items are in the warehouse in total, whatever they are.',
    objective: 'Output the sum of all items in the chest as signal T on the output pole (and nothing else).',
    hints: ['An arithmetic combinator with Each as input and a specific output signal sums the results.', 'Arithmetic "Each + 0 → T".'],
    setup: (b) => {
      b.chest(0, 2, [[I('iron-plate'), 120], [I('coal'), 30]], { name: 'Warehouse', locked: true, id: F });
      b.pole(10, 2, { name: 'Output (T)', locked: true, id: F + 1 });
    },
    test: (t) => {
      const sets: [SignalID, number][][] = [
        [[I('iron-plate'), 120], [I('coal'), 30]],
        [[I('stone'), 7], [I('copper-plate'), 1000], [I('steel-plate'), 3], [I('wood'), 90]],
        [[I('electronic-circuit'), 1]],
        []
      ];
      for (const items of sets) {
        t.setChest(F, items);
        t.run(4);
        const want = items.reduce((a, [, n]) => a + n, 0);
        const got = t.world.getEntityInput(F + 1);
        const extra = Object.keys(got).filter((k) => k !== 'virtual:signal-T');
        t.check(t.read(F + 1, V('T')) === want && extra.length === 0, `${items.length} item type(s) → T = ${want} (got ${t.read(F + 1, V('T'))}${extra.length ? `, plus ${extra.length} extra signal(s)` : ''})`);
      }
    }
  },
  {
    id: 'item-types',
    title: 'How many kinds?',
    difficulty: 'Beginner',
    description: 'A sushi belt should carry at most a few item types. Count how many different items are present, regardless of amounts.',
    objective: 'Output the number of distinct item types in the chest as signal C on the output pole.',
    hints: ['The Factorio 2.0 selector combinator has a "count inputs" mode.', 'Selector → Count inputs, output signal C.'],
    setup: (b) => {
      b.chest(0, 2, [[I('iron-plate'), 5]], { name: 'Belt sample', locked: true, id: F });
      b.pole(10, 2, { name: 'Output (C)', locked: true, id: F + 1 });
    },
    test: (t) => {
      const sets: [SignalID, number][][] = [
        [[I('iron-plate'), 5]],
        [[I('iron-plate'), 5], [I('copper-plate'), 5000], [I('coal'), 1]],
        [[I('stone'), 1], [I('wood'), 1], [I('steel-plate'), 1], [I('battery'), 1], [I('plastic-bar'), 9]],
        []
      ];
      for (const items of sets) {
        t.setChest(F, items);
        t.run(4);
        t.check(t.read(F + 1, V('C')) === items.length, `${items.length} kind(s) → C = ${items.length} (got ${t.read(F + 1, V('C'))})`);
      }
    }
  },
  {
    id: 'mux',
    title: 'Channel selector',
    difficulty: 'Intermediate',
    description: 'A single display should show one of three sensor readings, chosen by a selector switch. This is a multiplexer.',
    objective: 'Output O on the output pole: the value of A when S = 1, of B when S = 2, of C when S = 3, and nothing for any other S. No other signals may reach the pole.',
    hints: [
      'One decider per channel: condition "S = 1" → output A (input count).',
      'The channels never overlap, so you can add them on one wire and rename with an arithmetic "Each + 0 → O".'
    ],
    setup: (b) => {
      b.constant(0, 0, [[V('A'), 10], [V('B'), 20], [V('C'), 30]], { name: 'Sensors A B C', locked: true, id: F });
      b.constant(0, 4, [[V('S'), 1]], { name: 'Selector S', locked: true, id: F + 1 });
      b.pole(14, 2, { name: 'Output (O)', locked: true, id: F + 2 });
    },
    test: (t) => {
      const data: [number, number, number][] = [[10, 20, 30], [-5, 777, 0], [123456, -1, 42]];
      for (const [a, bb, c] of data) {
        t.setConstant(F, [[V('A'), a], [V('B'), bb], [V('C'), c]]);
        for (const sv of [1, 2, 3, 0, 4]) {
          t.setConstant(F + 1, sv ? [[V('S'), sv]] : []);
          t.run(5);
          const want = sv === 1 ? a : sv === 2 ? bb : sv === 3 ? c : 0;
          const got = t.read(F + 2, V('O'));
          const extra = Object.keys(t.world.getEntityInput(F + 2)).filter((k) => k !== 'virtual:signal-O');
          t.check(got === want && extra.length === 0, `A=${a} B=${bb} C=${c}, S=${sv} → O = ${want} (got ${got}${extra.length ? ` + ${extra.length} extra` : ''})`);
        }
      }
    }
  },
  {
    id: 'blinker',
    title: 'Warning beacon',
    difficulty: 'Intermediate',
    description: 'A beacon should blink slowly: half a second on, half a second off, forever.',
    objective: 'Make the lamp (condition L > 0) repeat a 60-tick cycle: ON for exactly 30 consecutive ticks, OFF for the other 30.',
    hints: ['Start from a 60-tick clock (see challenge "One-second clock").', 'Clock T cycling 0–59 → decider "T < 30 → L = 1" → lamp.'],
    setup: (b) => {
      b.lamp(12, 2, { first_signal: V('L'), comparator: '>', constant: 0 }, { name: 'Beacon', locked: true, id: F });
    },
    test: (t) => {
      t.run(120);
      const seq: boolean[] = [];
      for (let i = 0; i < 240; i++) {
        t.run(1);
        seq.push(t.lampOn(F));
      }
      const on = seq.slice(0, 60).filter(Boolean).length;
      t.check(on > 0, 'The lamp turns on at some point');
      t.check(on === 30, `ON for 30 of every 60 ticks (got ${on})`);
      let changes = 0;
      for (let i = 1; i <= 60; i++) if (seq[i] !== seq[i - 1]) changes++;
      t.check(changes === 2, `Switches exactly twice per cycle, i.e. one block of 30 (got ${changes} switches)`);
      t.check(seq.every((v, i) => i < 60 || v === seq[i - 60]), 'The pattern repeats every 60 ticks');
    }
  },
  {
    id: 'register',
    title: 'Memory register',
    difficulty: 'Advanced',
    description: 'Remember a number: when the write signal W is on, store the current V; when W is off, keep showing the last stored value.',
    objective: 'The output pole must show signal V = the value of V at the last tick W was > 0 (0 before the first write), even after the input V changes. A single-tick write must work.',
    hints: [
      'Two deciders on one red feedback loop: one keeps the loop value while W = 0, the other loads the input while W > 0.',
      'Use 2.0 wire selection: input V and W arrive on green, the stored V lives on red. Hold: "W(green) = 0 → V copied from red". Write: "W(green) > 0 → V copied from green".'
    ],
    setup: (b) => {
      b.constant(0, 0, [[V('V'), 0]], { name: 'Input V', locked: true, id: F });
      b.constant(0, 4, [], { name: 'Write W', locked: true, id: F + 1 });
      b.pole(14, 2, { name: 'Stored (V)', locked: true, id: F + 2 });
    },
    test: (t) => {
      const read = () => t.read(F + 2, V('V'));
      t.setConstant(F, [[V('V'), 5]]);
      t.setConstant(F + 1, []);
      t.run(6);
      t.check(read() === 0, `before any write: V = 0 (got ${read()})`);
      const write = (v: number, ticks: number) => {
        t.setConstant(F, [[V('V'), v]]);
        t.setConstant(F + 1, [[V('W'), 1]]);
        t.run(ticks);
        t.setConstant(F + 1, []);
      };
      write(5, 1);
      t.run(6);
      t.check(read() === 5, `1-tick write of 5 → V = 5 (got ${read()})`);
      t.setConstant(F, [[V('V'), 99]]);
      t.run(10);
      t.check(read() === 5, `input changes to 99 without W → still 5 (got ${read()})`);
      write(-7, 4);
      t.setConstant(F, [[V('V'), 3]]);
      t.run(8);
      t.check(read() === -7, `4-tick write of −7, then input 3 → V = −7 (got ${read()})`);
      write(123456, 1);
      t.setConstant(F, []);
      t.run(8);
      t.check(read() === 123456, `write 123456, input removed → V = 123456 (got ${read()})`);
    }
  },
  {
    id: 'pulse-counter',
    title: 'Button press counter',
    difficulty: 'Expert',
    description: 'Count how many times a button is pressed. Holding the button down still counts as one press.',
    objective: 'The output pole must show C = number of times S went from 0 to non-zero so far, no matter how long S stays on.',
    hints: [
      'Combine a rising-edge detector (challenge "Rising-edge detector") with an accumulator.',
      'Edge detector outputs C = 1 for one tick; an arithmetic "C + 0 → C" with its output looped to its input adds the pulses up.'
    ],
    setup: (b) => {
      b.constant(0, 2, [], { name: 'Button S', locked: true, id: F });
      b.pole(16, 2, { name: 'Count (C)', locked: true, id: F + 1 });
    },
    test: (t) => {
      const press = (len: number) => {
        t.setConstant(F, [[V('S'), 1]]);
        t.run(len);
        t.setConstant(F, []);
        t.run(6);
      };
      t.run(5);
      t.check(t.read(F + 1, V('C')) === 0, 'no presses → C = 0');
      const lens = [1, 3, 20, 1, 7];
      lens.forEach((len, i) => {
        press(len);
        const got = t.read(F + 1, V('C'));
        t.check(got === i + 1, `press #${i + 1} held for ${len} tick(s) → C = ${i + 1} (got ${got})`);
      });
    }
  },
  {
    id: 'rocket-full',
    title: 'Rocket ready',
    difficulty: 'Intermediate',
    description: 'A rocket silo lifts 1 000 kg. Rocket fuel weighs 10 kg per item, so a rocket holds 100 of them. A lamp should tell the loaders when a full rocket of fuel is waiting in the chest.',
    objective: "The lamp (condition: check > 0) must be ON exactly while the chest holds at least one rocket's worth of rocket fuel, as computed by a selector combinator (not a hard-coded 100).",
    hints: [
      'The selector combinator has a "Rocket capacity" mode: for every item on its input it outputs how many fit into one rocket.',
      'Chest → selector gives you the capacity; the chest itself still gives the stock. A decider can compare a signal on the red wire with the same signal on the green wire (use the red/green buttons on each side of the condition).',
      'Wire the chest to the decider with red and the selector output to the decider with green: condition "Rocket fuel (red) ≥ Rocket fuel (green)" → output Check = 1. Careful: with an empty chest both sides are 0, so also require Rocket fuel (red) > 0 (AND).'
    ],
    setup: (b) => {
      b.chest(0, 2, [], { name: 'Fuel chest', locked: true, id: F });
      b.lamp(12, 2, { first_signal: V('check'), comparator: '>', constant: 0 }, { name: 'Rocket ready', locked: true, id: F + 1 });
    },
    test: (t) => {
      const cases: [number, boolean][] = [[0, false], [99, false], [100, true], [250, true], [40, false], [100, true]];
      for (const [n, on] of cases) {
        t.setChest(F, n ? [[I('rocket-fuel'), n]] : []);
        t.run(6);
        t.check(t.lampOn(F + 1) === on, `${n} rocket fuel → lamp ${on ? 'ON' : 'OFF'}`);
      }
    }
  },
  {
    id: 'restock',
    title: 'Smart restocking',
    difficulty: 'Advanced',
    description: 'An inserter refills a chest from a buffer. It must not flip on and off around a single threshold: start refilling when the chest drops below 100 iron plates, and keep going until it reaches 500.',
    objective: "The inserter's enable condition is \"Check > 0\". Produce Check = 1 to run it: ON below 100, stays ON until the stock reaches 500, then OFF (hysteresis).",
    hints: [
      'This is a latch with two thresholds: the output feeds back on itself.',
      'One decider: (iron < 100) OR (iron < 500 AND Check > 0) → Check = 1, with its output wired back to its own input.',
      'Use separate wires: chest → decider input on green, decider output → decider input and → inserter on red.'
    ],
    setup: (b) => {
      b.chest(0, 2, [], { name: 'Stock chest', locked: true, id: F });
      b.generic(12, 2, 'inserter', {
        name: 'Refill inserter',
        locked: true,
        id: F + 1,
        dir: 4,
        setup: (g) => {
          g.useCondition = true;
          g.condition = { first_signal: V('check'), comparator: '>', constant: 0 };
        }
      });
    },
    test: (t) => {
      const seq: [number, boolean][] = [[600, false], [300, false], [90, true], [300, true], [499, true], [500, false], [450, false], [99, true], [100, true], [500, false]];
      for (const [n, on] of seq) {
        t.setChest(F, n ? [[I('iron-plate'), n]] : []);
        t.run(5);
        t.check(t.conditionMet(F + 1) === on, `stock ${n} → inserter ${on ? 'ON' : 'OFF'}`);
      }
    }
  },
  {
    id: 'train-limit',
    title: 'Train limit controller',
    difficulty: 'Advanced',
    description: 'A loading station should accept one train per 1 000 iron ore in the depot, but never more than 4 at the same time, so the queue cannot block the junction.',
    objective: 'The train stop reads its limit from signal L. Output L = floor(ore / 1000), capped at 4.',
    hints: [
      'Divide with an arithmetic combinator: Iron ore / 1000 → L.',
      'To cap at 4 use two deciders on the result: "L ≤ 4 → copy L" and "L > 4 → output L = 4 (constant)". Only one of them is active, so their outputs can share a wire.',
      "Wire: chest → arithmetic; arithmetic output → both deciders' inputs; both deciders' outputs → the train stop."
    ],
    setup: (b) => {
      b.chest(0, 2, [], { name: 'Ore depot', locked: true, id: F });
      b.generic(14, 2, 'train-stop', {
        name: 'Loading station',
        locked: true,
        id: F + 1,
        setup: (g) => {
          g.controlFlags.trains_limit_signal = true;
          g.controlSignals.trains_limit_signal = V('L');
        }
      });
    },
    test: (t) => {
      const cases: [number, number][] = [[0, 0], [999, 0], [1000, 1], [3500, 3], [4000, 4], [9000, 4], [250000, 4], [2000, 2]];
      for (const [ore, want] of cases) {
        t.setChest(F, ore ? [[I('iron-ore'), ore]] : []);
        t.run(8);
        const got = t.control(F + 1, 'trains_limit_signal') ?? 0;
        t.check(got === want, `${ore} ore → train limit ${want} (got ${got})`);
      }
    }
  }
];

const ORDER = [
  'not-gate', 'window', 'sum-all', 'item-types',
  'clock-60', 'each-filter', 'mux', 'blinker', 'rocket-full',
  'edge-detector', 'sr-latch', 'register', 'restock', 'train-limit',
  'selector-max', 'pulse-counter',
  ...HARD_LEVELS.map((l) => l.id)
];

export const PUZZLE_LEVELS: PuzzleLevel[] = ORDER.map((id) => [...LEVELS, ...MORE_LEVELS, ...HARD_LEVELS].find((l) => l.id === id)!);

export function setupLevel(world: SimulationWorld, level: PuzzleLevel) {
  world.clear();
  level.setup(new Builder(world));
  world.challenge = level.id;
  world.resetSimulation();
}

/**
 * Runs a level's test on a copy of the board, without the player's own stimuli: `delay` ticks
 * after the start, and with `watch` set up on the tester before it begins.
 */
function testRun(world: SimulationWorld, level: PuzzleLevel, delay = 0, watch?: (t: Tester) => void): Tester {
  const clone = world.clone();
  clone.bench = createBench();
  clone.touch();
  clone.resetSimulation();
  const t = new Tester(clone);
  watch?.(t);
  try {
    if (delay) t.run(delay);
    level.test(t);
  } catch (e: any) {
    t.check(false, e?.message ?? String(e));
  }
  return t;
}

/**
 * The figures about a solution of a level: whether it passes the test, still does when it starts
 * later, and settles; what was built; how fast it answers and what it costs, watching the fixtures
 * the circuit feeds.
 */
export function measureLevel(world: SimulationWorld, level: PuzzleLevel, report: TestReport = runLevelTest(world, level)): SolutionStats {
  const built = Array.from(world.entities.values()).filter((e) => !e.locked).map((e) => e.id);
  const build = buildStats(world, built, true);
  let rec: Recorder | undefined;
  // the inputs left as the test leaves them for a while, to show whether the outputs settle
  const held: PuzzleLevel = { ...level, test: (t) => (level.test(t), t.run(HOLD)) };
  testRun(world, held, 0, (t) => {
    t.world.maxHistoryLength = 2;
    const r = new Recorder(() => String(t.changes.length), () => t.outputs(), costOf(t.world, built));
    rec = r;
    r.sample(0);
    t.onTick = () => r.sample(t.world.currentTick);
  });
  let robust: SolutionStats['robust'];
  if (report.passed) {
    const delays = robustDelays(level.id);
    robust = { passed: true, delays };
    for (const delay of delays) {
      if (!testRun(world, level, delay).passed) {
        robust = { passed: false, delays, failed: { delay } };
        break;
      }
    }
  }
  return { correct: report.passed, robust, build, timing: rec?.stats() };
}

export function runLevelTest(world: SimulationWorld, level: PuzzleLevel): TestReport {
  const t = testRun(world, level);
  const l = t.latencies;
  return { passed: t.passed, log: t.log, latency: l.length ? { worst: Math.max(...l), best: Math.min(...l), samples: l.length } : undefined };
}

/** What a level's test does and finds, tick by tick, to be shown on the board. */
export interface LevelRun {
  report: TestReport;
  changes: FixtureChange[];
  /** The tick the test ends at. */
  end: number;
  drive: Drive;
}

export function recordLevel(world: SimulationWorld, level: PuzzleLevel): LevelRun {
  const t = testRun(world, level);
  const changes = t.changes;
  return { report: { passed: t.passed, log: t.log }, changes, end: t.world.currentTick, drive: driveOf(world, changes) };
}

/** Sets the fixtures of a board as a recorded test did. */
function driveOf(world: SimulationWorld, changes: FixtureChange[]): Drive {
  const ids = Array.from(new Set(changes.map((c) => c.id)));
  // the fixtures' own settings, to start from and to give back
  const own = new Map<number, unknown>();
  for (const id of ids) {
    const e = world.getEntity(id);
    if (e instanceof ConstantCombinator) own.set(id, { enabled: e.enabled, sections: e.sections });
    else if (e instanceof StorageChest) own.set(id, { inventory: e.inventory });
  }
  const restore = (w: SimulationWorld) => {
    for (const [id, settings] of own) {
      const e = w.getEntity(id);
      if (e) Object.assign(e, settings);
    }
  };
  return {
    ids,
    restore,
    apply(w, tick, reached) {
      restore(w);
      // stepping from a tick also makes the changes of that tick; the board shown at it does not have them
      for (const c of changes) {
        if (c.tick > tick || (c.tick === tick && !reached)) break;
        const e = w.getEntity(c.id);
        if (c.filters && e instanceof ConstantCombinator) {
          e.enabled = true;
          e.sections = [{ enabled: true, filters: c.filters.map(([signal, count]) => ({ signal, count })) }];
        } else if (c.items && e instanceof StorageChest) e.inventory = c.items.map(([signal, count]) => ({ signal, count }));
      }
    }
  };
}
