import { Builder, V, I, EACH } from './builder.js';
import { HARD_SOLUTIONS } from './hard-solutions.js';

const F = 1000;

/** Reference solutions: prove every challenge is solvable with real Factorio mechanics (also offered in the UI). */
export const SOLUTIONS: Record<string, (b: Builder) => void> = {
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
  },
  'rocket-full': (b) => {
    const chest = b.world.getEntity(F)!;
    const sel = b.selector(3, 0, { operation: 'rocket-capacity' });
    const d = b.decider(7, 2, {
      conditions: [
        {
          first_signal: I('rocket-fuel'),
          first_signal_networks: { red: true, green: false },
          comparator: '≥',
          second_signal: I('rocket-fuel'),
          second_signal_networks: { red: false, green: true }
        },
        // an empty chest also gives 0 ≥ 0, so require some fuel
        { first_signal: I('rocket-fuel'), first_signal_networks: { red: true, green: false }, comparator: '>', constant: 0, compare_type: 'and' }
      ],
      outputs: [{ signal: V('check'), copy_count_from_input: false, constant: 1 }]
    });
    b.wire('red', chest, sel, 'io', 'input').wire('red', chest, d, 'io', 'input').wire('green', sel, d, 'output', 'input').wire('red', d, b.world.getEntity(F + 1)!);
  },
  restock: (b) => {
    const d = b.decider(5, 2, {
      conditions: [
        { first_signal: I('iron-plate'), comparator: '<', constant: 100 },
        { first_signal: V('check'), comparator: '>', constant: 0, compare_type: 'or' },
        { first_signal: I('iron-plate'), comparator: '<', constant: 500, compare_type: 'and' }
      ],
      outputs: [{ signal: V('check'), copy_count_from_input: false, constant: 1 }]
    });
    b.wire('green', b.world.getEntity(F)!, d, 'io', 'input').wire('red', d, d, 'output', 'input').wire('red', d, b.world.getEntity(F + 1)!);
  },
  'train-limit': (b) => {
    const chest = b.world.getEntity(F)!;
    const stop = b.world.getEntity(F + 1)!;
    const div = b.arithmetic(2, 0, { first_signal: I('iron-ore'), operation: '/', second_constant: 1000, output_signal: V('L') });
    const keep = b.decider(6, 0, { conditions: [{ first_signal: V('L'), comparator: '≤', constant: 4 }], outputs: [{ signal: V('L'), copy_count_from_input: true }] });
    const cap = b.decider(6, 4, { conditions: [{ first_signal: V('L'), comparator: '>', constant: 4 }], outputs: [{ signal: V('L'), copy_count_from_input: false, constant: 4 }] });
    b.wire('red', chest, div, 'io', 'input').wire('red', div, keep).wire('red', div, cap).wire('red', keep, stop).wire('red', cap, stop);
  },
  ...HARD_SOLUTIONS
};
