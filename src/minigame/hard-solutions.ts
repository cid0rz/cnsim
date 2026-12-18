/** Reference solutions of the harder challenges (see hard-levels.ts). They prove every level can be solved with the game's own combinators. */
import { Builder, V, EACH } from './builder.js';
import { DIGIT_SEGMENTS, SEGMENTS } from './hard-levels.js';

const F = 1000;
/** Ticks the reading combinators of the delay line take, which come off the delay asked for. */
const DELAY_TAKEN = 1;

export const HARD_SOLUTIONS: Record<string, (b: Builder) => void> = {
  'median-3': (b) => {
    const sel = b.selector(4, 2, { operation: 'select', select_max: true, index_constant: 1 });
    const rename = b.arithmetic(7, 2, { first_signal: EACH, operation: '+', second_constant: 0, output_signal: V('M') });
    b.wire('red', b.world.getEntity(F)!, sel, 'io', 'input');
    b.wire('green', sel, rename).wire('green', rename, b.world.getEntity(F + 1)!);
  },

  digits: (b) => {
    const n = b.world.getEntity(F)!;
    const pole = b.world.getEntity(F + 1)!;
    const hundreds = b.arithmetic(3, 0, { first_signal: V('N'), operation: '/', second_constant: 100, output_signal: V('H') });
    const ones = b.arithmetic(3, 4, { first_signal: V('N'), operation: '%', second_constant: 10, output_signal: V('O') });
    const tensAndUp = b.arithmetic(3, 8, { first_signal: V('N'), operation: '/', second_constant: 10, output_signal: V('X') });
    const tens = b.arithmetic(7, 8, { first_signal: V('X'), operation: '%', second_constant: 10, output_signal: V('T') });
    for (const e of [hundreds, ones, tensAndUp]) b.wire('red', n, e, 'io', 'input');
    b.wire('green', tensAndUp, tens);
    for (const e of [hundreds, ones, tens]) b.wire('red', e, pole);
  },

  prime: (b) => {
    const n = b.world.getEntity(F)!;
    const lamp = b.world.getEntity(F + 1)!;
    const rem = [2, 3, 5, 7].map((p, i) => b.arithmetic(3, i * 3 - 2, { first_signal: V('N'), operation: '%', second_constant: p, output_signal: V('ABCD'[i]) }));
    const test = b.decider(8, 2, {
      conditions: [
        ...[2, 3, 5, 7].map((p) => ({ first_signal: V('N'), comparator: '=' as const, constant: p, compare_type: 'or' as const })),
        { first_signal: V('N'), comparator: '≥' as const, constant: 11, compare_type: 'or' as const },
        ...'ABCD'.split('').map((s) => ({ first_signal: V(s), comparator: '≠' as const, constant: 0, compare_type: 'and' as const }))
      ],
      outputs: [{ signal: V('S'), copy_count_from_input: false, constant: 1 }]
    });
    // one wire carries N and the remainders alike
    b.wire('red', n, rem[0], 'io', 'input');
    for (let i = 1; i < rem.length; i++) b.wire('red', rem[i - 1], rem[i], 'input', 'input');
    b.wire('red', rem[rem.length - 1], test, 'input', 'input');
    for (const r of rem) b.wire('red', r, test, 'output', 'input');
    b.wire('green', test, lamp);
  },

  'seven-segment': (b) => {
    // bit d of a segment's number says whether digit d lights it
    const masks = SEGMENTS.split('').map((s) => [V(s.toUpperCase()), DIGIT_SEGMENTS.reduce((m, lit, d) => (lit.includes(s) ? m | (1 << d) : m), 0)] as [ReturnType<typeof V>, number]);
    const table = b.constant(3, 4, masks);
    const shift = b.arithmetic(6, 2, {
      first_signal: EACH,
      first_signal_networks: { red: true, green: false },
      operation: '>>',
      second_signal: V('D'),
      second_signal_networks: { red: false, green: true },
      output_signal: EACH
    });
    const low = b.arithmetic(9, 2, { first_signal: EACH, operation: 'AND', second_constant: 1, output_signal: EACH });
    b.wire('red', table, shift, 'io', 'input').wire('green', b.world.getEntity(F)!, shift, 'io', 'input');
    b.wire('red', shift, low);
    const lamps = SEGMENTS.split('').map((_, i) => b.world.getEntity(F + 1 + i)!);
    b.wire('red', low, lamps[0]);
    for (let i = 1; i < lamps.length; i++) b.wire('red', lamps[i - 1], lamps[i]);
  },

  'ratio-gate': (b) => {
    const pulses = b.world.getEntity(F)!;
    const config = b.world.getEntity(F + 1)!;
    const out = b.world.getEntity(F + 2)!;
    // the count of pulses lives on one wire, with the ratio and what is worked out from them
    const count = b.decider(3, 6, { conditions: [{ first_signal: V('I'), comparator: '>', constant: 0 }], outputs: [{ signal: V('I'), copy_count_from_input: true }] });
    const times = b.arithmetic(7, 6, { first_signal: V('I'), operation: '*', second_signal: V('P'), output_signal: V('M') });
    const share = b.arithmetic(10, 6, { first_signal: V('M'), operation: '/', second_signal: V('Q'), output_signal: V('F') });
    const late = b.arithmetic(13, 6, { first_signal: V('F'), operation: '+', second_constant: 0, output_signal: V('E') });
    const grew = b.decider(10, 2, { conditions: [{ first_signal: V('F'), comparator: '>', second_signal: V('E') }], outputs: [{ signal: V('G'), copy_count_from_input: false, constant: 1 }] });
    b.wire('red', pulses, config).wire('red', config, count, 'io', 'input').wire('red', count, count, 'output', 'input');
    b.wire('red', count, times, 'input', 'input').wire('red', times, share, 'input', 'input').wire('red', share, late, 'input', 'input').wire('red', late, grew, 'input', 'input');
    for (const e of [times, share, late]) b.wire('red', e, count, 'output', 'input');
    b.wire('green', grew, out);
  },

  'spike-filter': (b) => {
    const reading = b.world.getEntity(F)!;
    const pole = b.world.getEntity(F + 1)!;
    // five consecutive readings on one wire: S now, and B, C, D and E one to four ticks old
    const names = ['S', 'B', 'C', 'D', 'E'];
    const delays = names.slice(1).map((n, i) => b.arithmetic(3 + i * 3, 6, { first_signal: V(names[i]), operation: '+', second_constant: 0, output_signal: V(n) }));
    const middle = b.selector(8, 2, { operation: 'select', select_max: true, index_constant: 2 });
    const rename = b.arithmetic(11, 2, { first_signal: EACH, operation: '+', second_constant: 0, output_signal: V('O') });
    b.wire('red', reading, delays[0], 'io', 'input');
    for (let i = 1; i < delays.length; i++) b.wire('red', delays[i - 1], delays[i], 'input', 'input');
    for (const d of delays) b.wire('red', d, delays[0], 'output', 'input');
    b.wire('red', delays[delays.length - 1], middle, 'input', 'input');
    b.wire('green', middle, rename).wire('green', rename, pole);
  },

  'delay-line': (b) => {
    const stream = b.world.getEntity(F)!;
    const delay = b.world.getEntity(F + 1)!;
    const out = b.world.getEntity(F + 2)!;
    // the last ticks of the stream are the bits of A, shifted left every tick; pulses join it as they come
    const shift = b.arithmetic(4, 0, { first_signal: V('A'), operation: '<<', second_constant: 1, output_signal: V('A') });
    // the combinators on the way take ticks, so the delay to read is D less what they take
    const less = b.arithmetic(4, 8, { first_signal: V('D'), operation: '-', second_constant: DELAY_TAKEN, output_signal: V('E') });
    const read = b.arithmetic(9, 3, {
      first_signal: V('A'),
      first_signal_networks: { red: true, green: false },
      operation: '>>',
      second_signal: V('E'),
      second_signal_networks: { red: false, green: true },
      output_signal: V('X')
    });
    const low = b.arithmetic(13, 3, { first_signal: V('X'), operation: 'AND', second_constant: 1, output_signal: V('A') });
    b.wire('red', stream, shift, 'io', 'input').wire('red', shift, shift, 'output', 'input').wire('red', shift, read, 'output', 'input');
    b.wire('red', delay, less, 'io', 'input').wire('green', less, read, 'output', 'input');
    b.wire('green', read, low, 'output', 'input').wire('red', low, out, 'output', 'io');
  },

  'rate-limiter': (b) => {
    const refill = b.world.getEntity(F)!;
    const requests = b.world.getEntity(F + 1)!;
    const out = b.world.getEntity(F + 2)!;
    const take = [{ first_signal: V('Q'), comparator: '>' as const, constant: 0 }, { first_signal: V('T'), comparator: '>' as const, constant: 0, compare_type: 'and' as const }];
    // the tokens, T, live on one wire with the pulses: keeping them, adding one and taking one all take a tick
    const keep = b.decider(3, 6, { conditions: [{ first_signal: V('T'), comparator: '>', constant: 0 }], outputs: [{ signal: V('T'), copy_count_from_input: true }] });
    const add = b.decider(7, 6, {
      conditions: [{ first_signal: V('R'), comparator: '>', constant: 0 }, { first_signal: V('T'), comparator: '<', constant: 3, compare_type: 'and' }],
      outputs: [{ signal: V('T'), copy_count_from_input: false, constant: 1 }]
    });
    const remove = b.decider(11, 6, { conditions: take, outputs: [{ signal: V('T'), copy_count_from_input: false, constant: -1 }] });
    const grant = b.decider(11, 2, { conditions: take, outputs: [{ signal: V('G'), copy_count_from_input: false, constant: 1 }] });
    b.wire('red', refill, requests).wire('red', requests, keep, 'io', 'input').wire('red', keep, add, 'input', 'input').wire('red', add, remove, 'input', 'input').wire('red', remove, grant, 'input', 'input');
    for (const e of [keep, add, remove]) b.wire('red', e, keep, 'output', 'input');
    b.wire('green', grant, out);
  },

  gcd: (b) => {
    const numbers = b.world.getEntity(F)!;
    const start = b.world.getEntity(F + 1)!;
    const out = b.world.getEntity(F + 2)!;
    // the pair (A, B) goes round one wire: each tick it becomes (B, A % B), and (0, 0) when it is done
    const toA = b.arithmetic(3, 4, { first_signal: V('B'), operation: '+', second_constant: 0, output_signal: V('A') });
    const toB = b.arithmetic(6, 4, { first_signal: V('A'), operation: '%', second_signal: V('B'), output_signal: V('B') });
    // the start pulse lets the first pair in
    const seedA = b.arithmetic(3, 0, { first_signal: V('X'), operation: '*', second_signal: V('S'), second_signal_networks: { red: true, green: false }, output_signal: V('A') });
    const seedB = b.arithmetic(6, 0, { first_signal: V('Y'), operation: '*', second_signal: V('S'), output_signal: V('B') });
    // the tick B is 0 and A is not, A is the answer; it is kept on a wire of its own until the next start
    const found = b.decider(9, 4, {
      conditions: [{ first_signal: V('B'), comparator: '=', constant: 0 }, { first_signal: V('A'), comparator: '>', constant: 0, compare_type: 'and' }],
      outputs: [{ signal: V('A'), copy_count_from_input: true }]
    });
    const name = b.arithmetic(9, 8, { first_signal: V('A'), operation: '+', second_constant: 0, output_signal: V('G') });
    const keep = b.decider(6, 8, {
      conditions: [{ first_signal: V('S'), first_signal_networks: { red: false, green: true }, comparator: '=', constant: 0 }],
      outputs: [{ signal: V('G'), copy_count_from_input: true, networks: { red: true, green: false } }]
    });
    b.wire('red', numbers, start).wire('red', start, seedA, 'io', 'input').wire('red', seedA, seedB, 'input', 'input');
    b.wire('red', toA, toB, 'input', 'input').wire('red', toA, toA, 'input', 'output').wire('red', toA, toB, 'output', 'output');
    b.wire('red', seedA, toA, 'output', 'input').wire('red', seedB, toA, 'output', 'input').wire('red', found, toA, 'input', 'input');
    b.wire('green', found, name).wire('red', name, keep, 'output', 'input').wire('red', keep, keep, 'output', 'input').wire('red', keep, out, 'output', 'io');
    // the start pulse also switches the memory off for a tick
    b.wire('green', start, seedA, 'io', 'input').wire('green', seedA, keep, 'input', 'input');
  },

  hailstone: (b) => {
    const number = b.world.getEntity(F)!;
    const start = b.world.getEntity(F + 1)!;
    const out = b.world.getEntity(F + 2)!;
    // the number (N) and the steps so far (K) go round the red wire; every five ticks the next number is back.
    // The work is done on the green wire, one tick for each combinator, all of it ready on the same tick.
    const arith = (x: number, y: number, a: string, op: any, c: string | number, to: string) =>
      b.arithmetic(x, y, { first_signal: V(a), operation: op, ...(typeof c === 'number' ? { second_constant: c } : { second_signal: V(c) }), output_signal: V(to) });
    const seed = arith(3, 0, 'N', '*', 'S', 'N');
    const gate = b.decider(6, 0, {
      conditions: [{ first_signal: V('N'), comparator: '>', constant: 1 }],
      outputs: [{ signal: V('N'), copy_count_from_input: true }, { signal: V('K'), copy_count_from_input: true }]
    });
    const done = b.decider(9, 0, {
      conditions: [{ first_signal: V('N'), comparator: '=', constant: 1 }, { first_signal: V('K'), comparator: '>', constant: 0, compare_type: 'and' }],
      outputs: [{ signal: V('K'), copy_count_from_input: true }]
    });
    // the end of the round: everything lands on the red wire as the next N and K
    const ends = [
      arith(12, 0, 'W', '+', 0, 'N'), arith(14, 0, 'G', '+', 0, 'N'), arith(16, 0, 'B', '+', 0, 'N'), arith(18, 0, 'J', '+', 0, 'K'),
      b.decider(20, 0, { conditions: [{ first_signal: V('B'), comparator: '>', constant: 0 }], outputs: [{ signal: V('K'), copy_count_from_input: false, constant: 1 }] })
    ];
    const stage = [
      arith(12, 3, 'N', '>>', 1, 'M'), arith(14, 3, 'N', 'AND', 1, 'E'), arith(16, 3, 'K', '+', 0, 'H'),
      arith(18, 3, 'M', '*', 5, 'U'), arith(20, 3, 'E', '+', 0, 'F'),
      arith(20, 6, 'M', '+', 0, 'A'), arith(18, 6, 'H', '+', 0, 'I'), arith(16, 6, 'F', '*', 'U', 'W'),
      arith(14, 6, 'F', '*', 4, 'G'), arith(12, 6, 'A', '+', 0, 'B'), arith(10, 6, 'I', '+', 0, 'J')
    ];
    // the step count is let out when N reaches 1, and kept until the next start
    const name = arith(9, 3, 'K', '+', 0, 'C');
    const keep = b.decider(6, 3, {
      conditions: [{ first_signal: V('S'), first_signal_networks: { red: false, green: true }, comparator: '=', constant: 0 }],
      outputs: [{ signal: V('C'), copy_count_from_input: true, networks: { red: true, green: false } }]
    });
    // the red loop wire: the ends write on it, the gate, the finish detector read it, and the start gates the first number in
    for (let i = 1; i < ends.length; i++) b.wire('red', ends[i - 1], ends[i], 'output', 'output');
    b.wire('red', ends[0], gate, 'output', 'input').wire('red', seed, gate, 'output', 'input').wire('red', done, gate, 'input', 'input');
    // the green work wire, passed along neighbour to neighbour
    b.wire('green', gate, ends[0], 'output', 'input');
    for (let i = 1; i < ends.length; i++) b.wire('green', ends[i - 1], ends[i], 'input', 'input');
    b.wire('green', ends[0], stage[0], 'input', 'input').wire('green', stage[0], stage[0], 'input', 'output');
    for (let i = 1; i < stage.length; i++) b.wire('green', stage[i - 1], stage[i], 'input', 'input').wire('green', stage[i - 1], stage[i], 'output', 'output');
    // the start, and the answer
    b.wire('red', number, start).wire('red', start, seed, 'io', 'input');
    b.wire('green', done, name).wire('red', name, keep, 'output', 'input').wire('red', keep, keep, 'output', 'input').wire('red', keep, out, 'output', 'io');
    b.wire('green', start, keep, 'io', 'input');
  }
};
