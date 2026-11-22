import { SimulationWorld } from '../core/engine/simulation-world.js';
import { Builder, V, I, EACH } from './builder.js';

export interface Example {
  id: string;
  title: string;
  description: string;
  build: (b: Builder) => void;
}

export const EXAMPLES: Example[] = [
  {
    id: 'clock',
    title: 'Clock (0 → 59)',
    description: 'Classic decider clock: T counts up every tick and resets after 59. A lamp blinks for the second half of each cycle.',
    build: (b) => {
      const one = b.constant(0, 0, [[V('T'), 1]], { name: '+1 per tick' });
      const clk = b.decider(2, 0, {
        conditions: [{ first_signal: V('T'), comparator: '<', constant: 60 }],
        outputs: [{ signal: V('T'), copy_count_from_input: true }]
      }, { name: 'T < 60 → T' });
      const lamp = b.lamp(6, 0, { first_signal: V('T'), comparator: '≥', constant: 30 }, { name: 'T ≥ 30' });
      b.wire('green', one, clk, 'io', 'input');
      b.wire('red', clk, clk, 'output', 'input');
      b.wire('red', clk, lamp, 'output', 'io');
    }
  },
  {
    id: 'sr-latch',
    title: 'SR latch (memory cell)',
    description: 'Set with S, reset with R. The decider output loops back to its input to remember the state. Toggle the S / R constant combinators (double-click → ON/OFF) and step the simulation.',
    build: (b) => {
      const s = b.constant(0, 0, [[V('S'), 1]], { name: 'SET (toggle me)' });
      s.enabled = false;
      const r = b.constant(0, 2, [[V('R'), 1]], { name: 'RESET (toggle me)' });
      r.enabled = false;
      const latch = b.decider(3, 1, {
        conditions: [{ first_signal: V('S'), comparator: '>', second_signal: V('R') }],
        outputs: [{ signal: V('S'), copy_count_from_input: false, constant: 1 }]
      }, { name: 'S > R → S=1' });
      const lamp = b.lamp(7, 1, { first_signal: V('S'), comparator: '>', constant: 0 }, { name: 'State' });
      b.wire('green', s, latch, 'io', 'input');
      b.wire('green', r, latch, 'io', 'input');
      b.wire('red', latch, latch, 'output', 'input');
      b.wire('red', latch, lamp);
      s.commitOutputs();
      r.commitOutputs();
    }
  },
  {
    id: 'edge',
    title: 'Rising-edge pulse generator',
    description: 'Outputs P=1 for exactly one tick when S turns on: compares the live S with a one-tick-delayed copy (an arithmetic combinator used as a delay line).',
    build: (b) => {
      const s = b.constant(0, 1, [[V('S'), 1]], { name: 'S (toggle me)' });
      s.enabled = false;
      const delay = b.arithmetic(3, 0, { first_signal: V('S'), operation: '*', second_constant: -1, output_signal: V('S') }, { name: 'delayed −S' });
      const det = b.decider(6, 1, {
        conditions: [{ first_signal: V('S'), comparator: '>', constant: 0 }],
        outputs: [{ signal: V('P'), copy_count_from_input: false, constant: 1 }]
      }, { name: 'S+(−S_prev) > 0 → P' });
      const lamp = b.lamp(10, 1, { first_signal: V('P'), comparator: '>', constant: 0 }, { name: 'pulse' });
      b.wire('green', s, delay, 'io', 'input');
      b.wire('green', s, det, 'io', 'input');
      b.wire('red', delay, det, 'output', 'input');
      b.wire('red', det, lamp);
      s.commitOutputs();
    }
  },
  {
    id: 'filter',
    title: 'Each filter + selector',
    description: 'A chest feeds a decider that passes every item above 100 (Each → Each), then a selector picks the largest one.',
    build: (b) => {
      const chest = b.chest(0, 1, [[I('iron-plate'), 340], [I('copper-plate'), 80], [I('coal'), 150], [I('stone'), 20], [I('steel-plate'), 610]], { name: 'stock' });
      const f = b.decider(2, 1, {
        conditions: [{ first_signal: EACH, comparator: '>', constant: 100 }],
        outputs: [{ signal: EACH, copy_count_from_input: true }]
      }, { name: 'Each > 100' });
      const sel = b.selector(5, 1, { operation: 'select', select_max: true, index_constant: 0 }, { name: 'max' });
      const cnt = b.selector(5, 3, { operation: 'count', count_signal: V('C') }, { name: 'count' });
      const p1 = b.pole(8, 1, { name: 'largest' });
      const p2 = b.pole(8, 3, { name: 'how many' });
      b.wire('red', chest, f, 'io', 'input');
      b.wire('green', f, sel);
      b.wire('green', f, cnt);
      b.wire('red', sel, p1);
      b.wire('red', cnt, p2);
    }
  },
  {
    id: 'radar',
    title: 'Radar wireless link',
    description: 'Factorio 2.0 radars share a red and a green channel per surface. Signals wired into one radar come out of every other radar.',
    build: (b) => {
      const src = b.constant(0, 1, [[V('W'), 42], [V('green'), 1]], { name: 'transmitter' });
      const r1 = b.radar(2, 0);
      const r2 = b.radar(14, 0);
      const lamp = b.lamp(18, 1, { first_signal: V('W'), comparator: '=', constant: 42 }, { name: 'receiver', colors: true });
      b.wire('red', src, r1);
      b.wire('red', r2, lamp);
    }
  },
  {
    id: 'counter',
    title: 'Tick counter with auto-reset',
    description: 'While the input is ON it adds C=1 on the green wire; the decider holds C on its red feedback loop and resets when C reaches 100. Shows Factorio 2.0 per-wire input selection.',
    build: (b) => {
      const input = b.constant(0, 0, [[V('C'), 1]], { name: 'input (toggle me)' });
      const mem = b.decider(3, 0, {
        conditions: [{ first_signal: V('C'), first_signal_networks: { red: true, green: false }, comparator: '<', constant: 100 }],
        outputs: [{ signal: V('C'), copy_count_from_input: true }]
      }, { name: 'C(red) < 100 → C(red+green)' });
      const disp = b.display(7, 0, { name: 'count' });
      disp.staticIcon = V('C');
      disp.messages = [{ icon: V('C'), text: '', condition: { first_signal: V('C'), comparator: '≥', constant: 0 } }];
      b.wire('green', input, mem, 'io', 'input');
      b.wire('red', mem, mem, 'output', 'input');
      b.wire('red', mem, disp);
    }
  }
];

export function loadExample(world: SimulationWorld, ex: Example): void {
  world.clear();
  ex.build(new Builder(world));
  world.resetSimulation();
}
