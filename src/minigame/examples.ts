import { SimulationWorld } from '../core/engine/simulation-world.js';
import { Builder, V, I, EACH } from './builder.js';

export interface Example {
  id: string;
  title: string;
  description: string;
  build: (b: Builder) => void;
}

/** In the order the menu shows them: counting first, then memory, then handling signals. */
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
    id: 'blinker',
    title: 'Blinkers (clock + modulo)',
    description: 'One clock drives two lamps: the first is on for the first half of every second (T < 30), the second blinks five times faster using T % 12 < 6.',
    build: (b) => {
      const one = b.constant(0, 0, [[V('T'), 1]], { name: '+1' });
      const clk = b.decider(2, 0, {
        conditions: [{ first_signal: V('T'), comparator: '<', constant: 60 }],
        outputs: [{ signal: V('T'), copy_count_from_input: true }]
      }, { name: 'clock 0–59' });
      const slow = b.decider(6, -2, {
        conditions: [{ first_signal: V('T'), comparator: '<', constant: 30 }],
        outputs: [{ signal: V('L'), copy_count_from_input: false, constant: 1 }]
      }, { name: 'T < 30' });
      const mod = b.arithmetic(6, 2, { first_signal: V('T'), operation: '%', second_constant: 12, output_signal: V('M') }, { name: 'T % 12' });
      const fast = b.decider(10, 2, {
        conditions: [{ first_signal: V('M'), comparator: '<', constant: 6 }],
        outputs: [{ signal: V('L'), copy_count_from_input: false, constant: 1 }]
      }, { name: 'M < 6' });
      const l1 = b.lamp(10, -2, { first_signal: V('L'), comparator: '>', constant: 0 }, { name: '1 Hz' });
      const l2 = b.lamp(14, 2, { first_signal: V('L'), comparator: '>', constant: 0 }, { name: '5 Hz' });
      b.wire('green', one, clk, 'io', 'input');
      b.wire('red', clk, clk, 'output', 'input');
      b.wire('red', clk, slow).wire('red', clk, mod);
      b.wire('green', mod, fast);
      b.wire('red', slow, l1).wire('red', fast, l2);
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
  },
  {
    id: 'edge-counter',
    title: 'Rising-edge counter',
    description: 'Counts how many times S is switched on, however long it stays on: an edge detector produces a one-tick C=1 pulse that an accumulator (C + 0 → C with feedback) adds up.',
    build: (b) => {
      const s = b.constant(0, 1, [[V('S'), 1]], { name: 'S (toggle me)' });
      s.enabled = false;
      const delay = b.arithmetic(3, 0, { first_signal: V('S'), operation: '*', second_constant: -1, output_signal: V('S') }, { name: 'delayed −S' });
      const edge = b.decider(6, 1, {
        conditions: [{ first_signal: V('S'), comparator: '>', constant: 0 }],
        outputs: [{ signal: V('C'), copy_count_from_input: false, constant: 1 }]
      }, { name: 'edge → C=1' });
      const acc = b.arithmetic(10, 1, { first_signal: V('C'), operation: '+', second_constant: 0, output_signal: V('C') }, { name: 'C + 0 → C' });
      const disp = b.display(14, 1, { name: 'count' });
      disp.messages = [{ icon: V('C'), text: '', condition: { first_signal: V('C'), comparator: '≥', constant: 0 } }];
      b.wire('green', s, delay, 'io', 'input').wire('green', s, edge, 'io', 'input');
      b.wire('red', delay, edge, 'output', 'input');
      b.wire('green', edge, acc);
      b.wire('red', acc, acc, 'output', 'input');
      b.wire('red', acc, disp);
      s.commitOutputs();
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
    id: 'register',
    title: 'Memory register (write enable)',
    description: 'Stores the value of V while W is on and keeps it after W turns off. Two deciders share a red feedback loop: one holds (W = 0, copy V from red), one writes (W > 0, copy V from green). Change V, then toggle W.',
    build: (b) => {
      const v = b.constant(0, 0, [[V('V'), 42]], { name: 'value V (edit me)' });
      const w = b.constant(0, 3, [[V('W'), 1]], { name: 'write W (toggle me)' });
      w.enabled = false;
      const hold = b.decider(3, 0, {
        conditions: [{ first_signal: V('W'), first_signal_networks: { red: false, green: true }, comparator: '=', constant: 0 }],
        outputs: [{ signal: V('V'), copy_count_from_input: true, networks: { red: true, green: false } }]
      }, { name: 'hold: W=0 → V(red)' });
      const write = b.decider(3, 3, {
        conditions: [{ first_signal: V('W'), first_signal_networks: { red: false, green: true }, comparator: '>', constant: 0 }],
        outputs: [{ signal: V('V'), copy_count_from_input: true, networks: { red: false, green: true } }]
      }, { name: 'write: W>0 → V(green)' });
      const disp = b.display(8, 1, { name: 'stored' });
      disp.messages = [{ icon: V('V'), text: '', condition: { first_signal: V('V'), comparator: '≠', constant: 0 } }];
      b.wire('green', v, hold, 'io', 'input').wire('green', w, hold, 'io', 'input');
      b.wire('green', v, write, 'io', 'input').wire('green', w, write, 'io', 'input');
      b.wire('red', hold, hold, 'output', 'input');
      b.wire('red', write, hold, 'output', 'input');
      b.wire('red', hold, disp);
      w.commitOutputs();
    }
  },
  {
    id: 'mux',
    title: 'Multiplexer (pick a channel)',
    description: 'Three deciders each pass one data signal when the selector S matches (S=1 → A, S=2 → B, S=3 → C); an arithmetic combinator renames whatever comes through to O. Change S on the selector.',
    build: (b) => {
      const data = b.constant(0, 0, [[V('A'), 10], [V('B'), 250], [V('C'), -7]], { name: 'data A B C' });
      const sel = b.constant(0, 3, [[V('S'), 2]], { name: 'selector S (edit me)' });
      const chans = (['A', 'B', 'C'] as const).map((n, i) =>
        b.decider(3, -1 + i * 2, {
          conditions: [{ first_signal: V('S'), comparator: '=', constant: i + 1 }],
          outputs: [{ signal: V(n), copy_count_from_input: true }]
        }, { name: `S=${i + 1} → ${n}` })
      );
      const ren = b.arithmetic(7, 1, { first_signal: EACH, operation: '+', second_constant: 0, output_signal: V('O') }, { name: 'Σ → O' });
      const disp = b.display(11, 1, { name: 'O' });
      disp.messages = [{ icon: V('O'), text: '', condition: { first_signal: { type: 'virtual', name: 'signal-everything' }, comparator: '≠', constant: 0 } }];
      for (const c of chans) {
        b.wire('red', data, c, 'io', 'input').wire('red', sel, c, 'io', 'input');
        b.wire('green', c, ren);
      }
      b.wire('red', ren, disp);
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
    id: 'status',
    title: 'Stock status display',
    description: 'A display panel shows EMPTY / LOW / OK depending on the chest (first matching message wins) and a colour lamp turns red (low) or green (ok). Edit the chest contents to see it change.',
    build: (b) => {
      const chest = b.chest(0, 1, [[I('iron-plate'), 60]], { name: 'iron buffer (edit me)' });
      const disp = b.display(4, 0, { name: 'status' });
      const iron = I('iron-plate');
      disp.messages = [
        { icon: { type: 'virtual', name: 'signal-deny' }, text: 'EMPTY', condition: { first_signal: iron, comparator: '=', constant: 0 } },
        { icon: { type: 'virtual', name: 'signal-alert' }, text: 'LOW', condition: { first_signal: iron, comparator: '<', constant: 100 } },
        { icon: { type: 'virtual', name: 'signal-check' }, text: 'OK', condition: { first_signal: iron, comparator: '≥', constant: 100 } }
      ];
      const col = b.decider(3, 3, {
        conditions: [
          { first_signal: iron, comparator: '=', constant: 0 },
          { first_signal: iron, comparator: '<', constant: 100, compare_type: 'or' }
        ],
        outputs: [{ signal: V('red'), copy_count_from_input: false, constant: 1 }]
      }, { name: 'low → red' });
      const ok = b.decider(3, 5, {
        conditions: [{ first_signal: iron, comparator: '≥', constant: 100 }],
        outputs: [{ signal: V('green'), copy_count_from_input: false, constant: 1 }]
      }, { name: 'ok → green' });
      const lamp = b.lamp(7, 4, { first_signal: { type: 'virtual', name: 'signal-anything' }, comparator: '>', constant: 0 }, { name: 'status', colors: true });
      b.wire('red', chest, disp);
      b.wire('red', chest, col, 'io', 'input').wire('red', chest, ok, 'io', 'input');
      b.wire('green', col, lamp).wire('green', ok, lamp);
    }
  },
  {
    id: 'rgb',
    title: 'RGB colour cycle',
    description: 'A clock drives a lamp in "components" colour mode: red = T × 4 fades in while blue = (59 − T) × 4 fades out, giving a smooth colour cycle.',
    build: (b) => {
      const one = b.constant(0, 0, [[V('T'), 1]], { name: '+1' });
      const clk = b.decider(2, 0, {
        conditions: [{ first_signal: V('T'), comparator: '<', constant: 60 }],
        outputs: [{ signal: V('T'), copy_count_from_input: true }]
      }, { name: 'clock 0–59' });
      const r = b.arithmetic(6, -2, { first_signal: V('T'), operation: '*', second_constant: 4, output_signal: V('red') }, { name: 'red = T×4' });
      const inv = b.arithmetic(6, 2, { first_constant: 59, operation: '-', second_signal: V('T'), output_signal: V('X') }, { name: '59 − T' });
      const bl = b.arithmetic(10, 2, { first_signal: V('X'), operation: '*', second_constant: 4, output_signal: V('blue') }, { name: 'blue = X×4' });
      const lamp = b.lamp(14, 0, undefined, { name: 'RGB lamp', colors: true });
      lamp.circuitEnableDisable = false;
      lamp.colorMode = 'components';
      b.wire('green', one, clk, 'io', 'input');
      b.wire('red', clk, clk, 'output', 'input');
      b.wire('red', clk, r).wire('red', clk, inv);
      b.wire('green', inv, bl);
      b.wire('green', r, lamp).wire('green', bl, lamp);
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
  }
];

export function loadExample(world: SimulationWorld, ex: Example): void {
  world.clear();
  ex.build(new Builder(world));
  world.resetSimulation();
}
