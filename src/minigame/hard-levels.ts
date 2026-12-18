/**
 * The harder challenges: problems taken from what people build with combinators in Factorio, and
 * from the classic exercises of digital logic, each with a test that judges only what comes out.
 */
import type { PuzzleLevel } from './puzzle-definitions.js';
import { V, I } from './builder.js';

const F = 1000;

/** What each segment of a seven-segment digit shows, by digit: the standard patterns. */
export const SEGMENTS = 'abcdefg';
export const DIGIT_SEGMENTS = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];

export const HARD_LEVELS: PuzzleLevel[] = [
  {
    id: 'median-3',
    title: 'The middle value',
    difficulty: 'Intermediate',
    description: 'Three sensors measure the same tank and one of them is sometimes badly wrong. Taking the middle of the three readings ignores a single bad sensor, whether it reads too high or too low.',
    objective: 'The warehouse holds iron, copper and steel plates, always some of each. Show the middle of the three amounts as signal M on the output pole: the amount that is neither the largest nor the smallest.',
    hints: [
      'Factorio 2.0 has a selector combinator that sorts the signals it reads. In its default mode it outputs the signal in a place of the order you choose.',
      'Place 1 counts from zero, so the largest is 0 and the middle one is 1. The selector gives you the signal with its amount, still named iron, copper or steel.',
      'An arithmetic combinator with Each as its input and a signal of your choice as its output adds up everything it reads and puts the sum in that signal: that turns the name into M.'
    ],
    setup: (b) => {
      b.chest(0, 2, [], { name: 'Warehouse', locked: true, id: F });
      b.pole(12, 2, { name: 'Middle (M)', locked: true, id: F + 1 });
    },
    test: (t) => {
      const cases: [number, number, number][] = [[10, 50, 30], [7, 7, 3], [100, 1, 100], [5, 900, 12], [3, 2, 1], [1_000_000, 1, 500], [42, 42, 42], [9, 4, 6]];
      for (const [iron, copper, steel] of cases) {
        t.setChest(F, [[I('iron-plate'), iron], [I('copper-plate'), copper], [I('steel-plate'), steel]]);
        t.run(6);
        const want = [iron, copper, steel].sort((a, b) => a - b)[1];
        const got = t.read(F + 1, V('M'));
        t.check(got === want, `${iron}, ${copper}, ${steel} → M = ${want} (got ${got})`);
      }
    }
  },
  {
    id: 'digits',
    title: 'Digit splitter',
    difficulty: 'Intermediate',
    description: 'A display shows one digit at a time, so a number has to be taken apart into hundreds, tens and ones before it can be shown. Arithmetic combinators divide with the remainder thrown away, and they can also keep only the remainder.',
    objective: 'Read signal N, from 0 to 999, and put its digits on the output pole: H for the hundreds, T for the tens and O for the ones. A digit that is zero shows as no signal at all.',
    hints: [
      'The ones are the remainder of N divided by 10 (the operation %). The hundreds are N divided by 100.',
      'The tens are harder: the tens and hundreds together are N divided by 10, and the remainder of that divided by 10 leaves the tens.',
      'A combinator reads what is on its wire one tick before it writes. Wire the one that divides by 10 into the one that keeps the remainder, on a wire of its own.'
    ],
    setup: (b) => {
      b.constant(0, 2, [], { name: 'Number (N)', locked: true, id: F });
      b.pole(11, 2, { name: 'Digits (H, T, O)', locked: true, id: F + 1 });
    },
    test: (t) => {
      for (const n of [0, 7, 10, 99, 100, 305, 999, 450, 12, 801]) {
        t.setConstant(F, n ? [[V('N'), n]] : []);
        t.run(8);
        const got = [t.read(F + 1, V('H')), t.read(F + 1, V('T')), t.read(F + 1, V('O'))];
        const want = [Math.floor(n / 100), Math.floor(n / 10) % 10, n % 10];
        t.check(got.every((v, i) => v === want[i]), `${n} → H ${want[0]}, T ${want[1]}, O ${want[2]} (got ${got.join(', ')})`);
      }
    }
  },
  {
    id: 'prime',
    title: 'Prime detector',
    difficulty: 'Advanced',
    description: 'A prime number can only be divided by 1 and by itself. Anything below 60 that is not prime has a divisor among 2, 3, 5 and 7. The beacon of a prime-numbered chest must light.',
    objective: 'Light the lamp (condition: S > 0) when signal N, from 0 to 60, is a prime number, and keep it off for every other number, including 0 and 1.',
    hints: [
      'The remainder of N divided by a number is 0 exactly when that number divides N. Four arithmetic combinators, for 2, 3, 5 and 7, can each put a remainder on a signal of its own.',
      'A signal that is zero is not on the wire at all, so "remainder = 0" is true when the number divides N, and also when nothing is there.',
      '2, 3, 5 and 7 are prime but divide themselves: a decider in Factorio 2.0 can join conditions, and AND binds tighter than OR. Accept 2, 3, 5 and 7 directly, OR N ≥ 11 AND none of the four remainders is 0.'
    ],
    setup: (b) => {
      b.constant(0, 2, [], { name: 'Number (N)', locked: true, id: F });
      b.lamp(14, 2, { first_signal: V('S'), comparator: '>', constant: 0 }, { name: 'Prime lamp', locked: true, id: F + 1 });
    },
    test: (t) => {
      const isPrime = (n: number) => n > 1 && Array.from({ length: n - 2 }, (_, i) => i + 2).every((d) => n % d !== 0);
      const wrong: string[] = [];
      for (let n = 0; n <= 60; n++) {
        t.setConstant(F, n ? [[V('N'), n]] : []);
        t.run(6);
        if (t.lampOn(F + 1) !== isPrime(n)) wrong.push(`${n} (${isPrime(n) ? 'prime' : 'not prime'})`);
      }
      t.check(wrong.length === 0, wrong.length ? `Wrong for ${wrong.slice(0, 6).join(', ')}${wrong.length > 6 ? ` and ${wrong.length - 6} more` : ''}` : 'Every number from 0 to 60 is judged right');
    }
  },
  {
    id: 'seven-segment',
    title: 'Seven-segment driver',
    difficulty: 'Advanced',
    description:
      'A digit on a clock is drawn with seven lamps: a on top, b and c down the right side, d at the bottom, e and f up the left side, and g across the middle. Each digit lights its own lamps:\n' +
      DIGIT_SEGMENTS.map((s, d) => `${d}: ${s.split('').join(' ')}`).join('\n') +
      '\nLamp a lights while signal A is on, b while B is on, and so on up to g.',
    objective: 'Read the digit D, from 0 to 9, and light exactly the lamps that draw it.',
    hints: [
      'A pattern of seven on-or-off values fits in the bits of one number. Better still, the lamps of one segment over all ten digits fit in ten bits: bit d of the number for segment a says whether digit d lights it.',
      'Put seven such numbers in a constant combinator, one signal for each segment. Shifting a number right by D and keeping the lowest bit gives bit D.',
      'An arithmetic combinator can take Each as its input and works on every signal in turn, keeping their names: two of them, one shifting right by D and one keeping the lowest bit, do all seven segments at once. D has to come in on its own wire, which the combinator is set to read for its second operand.'
    ],
    setup: (b) => {
      b.constant(0, 2, [], { name: 'Digit (D)', locked: true, id: F });
      const spot: Record<string, [number, number]> = { a: [14, 0], f: [12, 2], b: [16, 2], g: [14, 4], e: [12, 6], c: [16, 6], d: [14, 8] };
      SEGMENTS.split('').forEach((s, i) => {
        const [x, y] = spot[s];
        b.lamp(x, y, { first_signal: V(s.toUpperCase()), comparator: '>', constant: 0 }, { name: `Segment ${s}`, locked: true, id: F + 1 + i });
      });
    },
    test: (t) => {
      for (let d = 0; d <= 9; d++) {
        t.setConstant(F, d ? [[V('D'), d]] : []);
        t.run(8);
        const lit = SEGMENTS.split('').filter((_, i) => t.lampOn(F + 1 + i));
        const want = DIGIT_SEGMENTS[d].split('');
        t.check(lit.join('') === want.join(''), `${d} → lights ${want.join(' ')} (got ${lit.join(' ') || 'none'})`);
      }
    }
  },
  {
    id: 'ratio-gate',
    title: 'Ratio gate',
    difficulty: 'Advanced',
    description:
      'A sorting line sends a pulse for every item that passes, and only some of them may go on: out of every Q pulses, exactly P must go through, spread as evenly as they can be (the way a line is drawn on a pixel grid). Counting to Q and letting the first P pass would send them all in a burst.',
    objective:
      'Pulses of signal I come in with different gaps, never closer than 6 ticks. P and Q arrive as signals on the config pole (here P = 5, Q = 8). Put a one-tick pulse of signal G on the output pole within 5 ticks of pulse number i exactly when ⌊i·P/Q⌋ is larger than ⌊(i−1)·P/Q⌋, and nothing otherwise.',
    hints: [
      'Count the pulses first. A single decider that keeps its own count alive (I > 0 → I) and is wired back to its own input, on the same wire as the pulses, adds up every pulse that arrives.',
      'The number that must go through after i pulses is ⌊i·P/Q⌋: one arithmetic combinator multiplies the count by P, the next divides by Q and throws the remainder away.',
      'A pulse is wanted when that number grows. Copy it to a second signal with an arithmetic combinator (it arrives one tick later), and let a decider compare the two: the new one is larger for exactly one tick.'
    ],
    setup: (b) => {
      b.constant(0, 0, [], { name: 'Pulses (I)', locked: true, id: F });
      b.constant(0, 4, [[V('P'), 5], [V('Q'), 8]], { name: 'Ratio (P, Q)', locked: true, id: F + 1 });
      b.pole(16, 2, { name: 'Passed (G)', locked: true, id: F + 2 });
    },
    test: (t) => {
      const P = 5, Q = 8;
      const gaps = [8, 6, 10, 7, 9, 6, 12, 6, 8, 7, 6, 11];
      const total = 24;
      t.run(4);
      for (let i = 1; i <= total; i++) {
        const gap = gaps[(i - 1) % gaps.length];
        t.setConstant(F, [[V('I'), 1]]);
        let lit = 0;
        for (let k = 0; k < gap; k++) {
          t.run(1);
          if (k === 0) t.setConstant(F, []);
          if (t.read(F + 2, V('G')) > 0) lit++;
        }
        const want = Math.floor((i * P) / Q) > Math.floor(((i - 1) * P) / Q) ? 1 : 0;
        t.check(lit === want, `pulse ${i} (${((i - 1) % Q) + 1} of ${Q}): ${want ? 'one pulse out' : 'nothing out'} (got ${lit} tick${lit === 1 ? '' : 's'} of output)`);
      }
    }
  },
  {
    id: 'spike-filter',
    title: 'Spike filter',
    difficulty: 'Advanced',
    description:
      'A level sensor on a long belt picks up noise: every now and then it reports a wild value for a tick or two. A controller that trusted it would flip a train limit back and forth. The reading has to be cleaned, without becoming slow to follow a real change.',
    objective:
      'Signal S is the raw reading, normally 100. Put the cleaned reading on the output pole as signal O. Spikes of 1 or 2 ticks, up or down, must not move O by more than 20. A real change must show within 6 ticks: after S goes from 100 to 400 for good, O must reach 380 within 6 ticks and never leave the range 80 to 420. A dip to 50 that lasts 4 ticks is real, and O must go below 60 during it.',
    hints: [
      'Smoothing (averaging a little of the new reading into the old one) cannot do both: a gain small enough to ignore a spike of 5000 is far too slow to follow a step in 6 ticks.',
      'A median ignores a spike completely. The median of the last five readings ignores any spike of up to two ticks, and follows a real change after two.',
      'Delay the reading by 1, 2, 3 and 4 ticks with arithmetic combinators that give it a new name each time (S + 0 → B, B + 0 → C, and so on), so that five consecutive readings are on one wire. The selector from "The middle value" gives the median: place 2, counting from zero.'
    ],
    setup: (b) => {
      b.constant(0, 2, [], { name: 'Raw reading (S)', locked: true, id: F });
      b.pole(18, 2, { name: 'Clean reading (O)', locked: true, id: F + 1 });
    },
    test: (t) => {
      const read = () => t.read(F + 1, V('O'));
      const feed = (v: number, ticks = 1) => {
        const seen: number[] = [];
        for (let k = 0; k < ticks; k++) {
          t.setConstant(F, [[V('S'), v]]);
          t.run(1);
          seen.push(read());
        }
        return seen;
      };
      feed(100, 24);
      // spikes of one and two ticks, up and down
      const spikes: [number, number][] = [[5000, 1], [-5000, 2], [8000, 1], [-3000, 2], [2000, 2], [-9000, 1]];
      let worst = 0;
      for (const [v, len] of spikes) {
        const seen = [...feed(v, len), ...feed(100, 14)];
        worst = Math.max(worst, ...seen.map((o) => Math.abs(o - 100)));
      }
      t.check(worst <= 20, `spikes of 1 and 2 ticks move O by at most 20 (the most was ${worst})`);
      // a real step
      const rising = feed(400, 6);
      t.check(rising[rising.length - 1] >= 380, `S goes to 400: O ≥ 380 within 6 ticks (got ${rising[rising.length - 1]})`);
      const later = feed(400, 30);
      t.check([...rising, ...later].every((o) => o >= 80 && o <= 420), `O stays between 80 and 420 while following (range ${Math.min(...rising, ...later)} to ${Math.max(...rising, ...later)})`);
      // a real dip
      const dip = feed(50, 4);
      t.check(Math.min(...dip, ...feed(400, 4)) < 60, 'a dip to 50 that lasts 4 ticks shows in O');
    }
  },
  {
    id: 'delay-line',
    title: 'Programmable delay',
    difficulty: 'Expert',
    description:
      'A belt sorter has to act on an item a fixed time after a sensor saw it, and the distance between them is different on every line. A chain of combinators delays a pulse by one tick for each combinator, and delaying by 24 ticks that way takes 24 of them. There is a much smaller way: a single number can remember the last 30 ticks.',
    objective:
      'Signal A on the input pole is a stream of one-tick pulses, at random. Put the same stream on the output pole, exactly D ticks later, where D is the number on signal D on the delay pole. D changes during the test between 3 and 24. At the same tick that A shows on the input, an output with a delay of 0 would show it.',
    hints: [
      'A 32-bit number holds 32 on-or-off values, one in each bit. A "shift left by 1" moves every one of them to the next place, so the number remembers when pulses came: a pulse that arrived k ticks ago is bit k.',
      'One arithmetic combinator wired back to its own input, that shifts left by 1, does it. The pulses can come in on the same wire: they add themselves to the number before it is shifted.',
      'To read a delay of D, shift the number right by D and keep the lowest bit (AND 1). The combinators on the way add ticks of their own, so the shift has to be a little less than D: another combinator can work out D minus a small number and send it on as the shift\'s second operand. If the stream comes out too early or too late, change that small number by one: the test says which ticks are wrong.'
    ],
    setup: (b) => {
      b.constant(0, 0, [], { name: 'Stream (A)', locked: true, id: F });
      b.constant(0, 6, [[V('D'), 3]], { name: 'Delay (D)', locked: true, id: F + 1 });
      b.pole(18, 3, { name: 'Delayed stream (A)', locked: true, id: F + 2 });
    },
    test: (t) => {
      // a fixed pseudo-random stream, runs of pulses included
      let seed = 12345;
      const next = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16) & 1;
      const bits: number[] = [];
      const delays = [3, 9, 16, 24, 5, 24];
      const perDelay = 56;
      t.run(3);
      let step = 0;
      for (const d of delays) {
        t.setConstant(F + 1, [[V('D'), d]]);
        const wrong: number[] = [];
        for (let k = 0; k < perDelay; k++, step++) {
          const bit = next() || (k % 17 === 5 ? 1 : 0);
          bits.push(bit);
          t.setConstant(F, bit ? [[V('A'), 1]] : []);
          t.run(1);
          // the first ticks after D changes show the old delay still being settled
          if (k >= 4 && k >= d) {
            const want = bits[step - d] ?? 0;
            const got = t.read(F + 2, V('A'));
            if (got !== want) wrong.push(k);
          }
        }
        t.check(wrong.length === 0, `D = ${d}: the stream comes out ${d} ticks later${wrong.length ? ` (wrong ${wrong.length} times, first at tick ${wrong[0]} of ${perDelay})` : ''}`);
      }
    }
  },
  {
    id: 'rate-limiter',
    title: 'Token bucket',
    difficulty: 'Advanced',
    description:
      'A loading station may serve a burst of trucks, but not a steady stream of them: it keeps a bucket of up to 3 tokens, gets a new token every time the refill signal pulses, and a truck may only be served by taking one. That is how network equipment limits traffic, and it keeps a belt from being emptied by one hungry consumer.',
    objective:
      'The bucket is empty at the start. A pulse of R puts a token in it, up to 3 (a fourth is lost). A pulse of Q is a request: if the bucket holds a token, take it and put a one-tick pulse of G on the output pole within 3 ticks; if it is empty, answer nothing. Events are at least 5 ticks apart.',
    hints: [
      'The tokens are a number, T, that must stay when nothing happens. A decider that copies T (T > 0 → T) and is wired back to its own input remembers it.',
      'Adding and taking away are deciders that output a constant on T, wired to the same wire: R > 0 AND T < 3 → T = +1, and Q > 0 AND T > 0 → T = −1. They take the same time as the copy, so the sum is right the next tick.',
      'The pulse for the answer is the same condition as taking a token: Q > 0 AND T > 0 → G = 1.'
    ],
    setup: (b) => {
      b.constant(0, 0, [], { name: 'Refill (R)', locked: true, id: F });
      b.constant(0, 4, [], { name: 'Requests (Q)', locked: true, id: F + 1 });
      b.pole(16, 2, { name: 'Served (G)', locked: true, id: F + 2 });
    },
    test: (t) => {
      // [tick, event]: three refills, a burst of five requests, then refills and requests mixed
      const events: [number, 'R' | 'Q'][] = [[8, 'R'], [16, 'R'], [24, 'R'], [32, 'R'], [40, 'Q'], [46, 'Q'], [52, 'Q'], [58, 'Q'], [64, 'Q'], [80, 'R'], [86, 'Q'], [92, 'Q'], [110, 'R'], [120, 'R'], [130, 'Q'], [136, 'R'], [142, 'Q'], [148, 'Q'], [154, 'Q'], [160, 'Q']];
      let tokens = 0;
      const served = new Map<number, boolean>();
      for (const [tick, e] of events) {
        if (e === 'R') tokens = Math.min(3, tokens + 1);
        else if (tokens > 0) { tokens--; served.set(tick, true); } else served.set(tick, false);
      }
      const got = new Map<number, number>();
      let current = -1;
      for (let tick = 0; tick <= 175; tick++) {
        const event = events.find(([at]) => at === tick)?.[1];
        t.setConstant(F, event === 'R' ? [[V('R'), 1]] : []);
        t.setConstant(F + 1, event === 'Q' ? [[V('Q'), 1]] : []);
        if (event === 'Q') current = tick;
        t.run(1);
        if (current >= 0 && tick - current <= 4 && t.read(F + 2, V('G')) > 0) got.set(current, (got.get(current) ?? 0) + 1);
      }
      let n = 0;
      for (const [tick, e] of events) {
        if (e !== 'Q') continue;
        n++;
        const want = served.get(tick)!;
        const pulses = got.get(tick) ?? 0;
        t.check(pulses === (want ? 1 : 0), `request ${n} (tick ${tick}): ${want ? 'served' : 'refused'} (got ${pulses} tick${pulses === 1 ? '' : 's'} of G)`);
      }
    }
  },
  {
    id: 'gcd',
    title: 'Largest square tile',
    difficulty: 'Expert',
    description:
      'A floor X tiles wide and Y tiles long is to be paved with square slabs of one size, none cut. The largest slab that fits has a side equal to the greatest common divisor of X and Y. Euclid wrote the way to find it 2300 years ago: replace the pair (X, Y) with (Y, the remainder of X divided by Y), and go on until the remainder is zero. The last divisor is the answer.',
    objective:
      'X and Y are on the numbers pole, always from 1 to 2000. A one-tick pulse of S on the start pole says to begin: take the new X and Y, ignoring any earlier calculation. Show the greatest common divisor as signal G on the output pole, within 40 ticks, and keep showing it until the next start.',
    hints: [
      'Euclid\'s step is one tick on a wire if two arithmetic combinators work at once on a pair of signals: A ← B and B ← A % B. Each reads both signals from the wire and writes the new pair back to it, and nothing else is needed to repeat it. When B reaches 0, the pair becomes (0, 0) and the wire is empty again.',
      'A start pulse gates the first pair in: X × S gives A and Y × S gives B, for one tick. Without it the numbers would be added every tick.',
      'The answer is the A on the tick when B is 0 and A is not: a decider spots it. The wire empties right after, so the answer must be kept: a decider that copies G back to its own input remembers it, and the start pulse switches that copy off for a tick so that an old answer is forgotten.'
    ],
    setup: (b) => {
      b.constant(0, 0, [], { name: 'Numbers (X, Y)', locked: true, id: F });
      b.constant(0, 4, [], { name: 'Start (S)', locked: true, id: F + 1 });
      b.pole(12, 5, { name: 'Greatest common divisor (G)', locked: true, id: F + 2 });
    },
    test: (t) => {
      const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
      t.run(10);
      t.check(t.read(F + 2, V('G')) === 0, `before any start: nothing on the output (got ${t.read(F + 2, V('G'))})`);
      const pairs: [number, number][] = [[48, 18], [35, 14], [17, 5], [30, 30], [1, 24], [270, 192], [1071, 462], [1980, 840], [89, 144]];
      for (const [x, y] of pairs) {
        t.setConstant(F, [[V('X'), x], [V('Y'), y]]);
        t.setConstant(F + 1, [[V('S'), 1]]);
        t.run(1);
        t.setConstant(F + 1, []);
        t.run(40);
        const first = t.read(F + 2, V('G'));
        t.run(15);
        const later = t.read(F + 2, V('G'));
        t.check(first === gcd(x, y) && later === first, `gcd(${x}, ${y}) = ${gcd(x, y)} within 40 ticks, and kept (got ${first}, then ${later})`);
      }
    }
  },
  {
    id: 'hailstone',
    title: 'Hailstone steps',
    difficulty: 'Expert',
    description:
      'Take a whole number. If it is even, halve it; if it is odd, triple it and add 1. Do it again with the result. Nobody has ever found a starting number that does not end up at 1, and nobody has proved that none exists (the Collatz conjecture), but the number of steps it takes is different every time: 6 takes 8 steps, 27 takes 111. A circuit can follow the sequence, one number travelling round a loop, if every combinator it passes through takes the same number of ticks.',
    objective:
      'N is on the number pole, always from 2 to 200. A one-tick pulse of S on the start pole says to begin. Show the number of steps it takes N to reach 1 as signal C on the output pole, and keep it there until the next start. The start also forgets any earlier answer. The circuit may take up to 40 ticks for each step.',
    hints: [
      'A number goes round a loop of arithmetic combinators and comes back changed; if the loop is alone on its wire, only that number is on it, and a combinator that is not fed anything outputs nothing (unless it adds a constant: that one needs care).',
      'Branches are made of arithmetic. For N = 2m + 1, 3N + 1 = 6m + 4. So whatever N is, with m = N >> 1 (the shift) and e = N AND 1 (the lowest bit), the next number is m + e × (5m + 4). Work out m, e, 5m, e × 5m and 4e in turn, delay the ones that are ready early with + 0 so that they all arrive at the same tick, and add them by writing them all as the same signal.',
      'A decider at the start of the loop that only lets a number through when it is greater than 1 stops the loop when it reaches 1. At that tick, copy the step count out. The step count travels round the loop as a second signal, delayed the same way, and goes up by 1 each time round: a decider that outputs +1 only while a number is present does that.'
    ],
    setup: (b) => {
      b.constant(0, 0, [], { name: 'Number (N)', locked: true, id: F });
      b.constant(0, 3, [], { name: 'Start (S)', locked: true, id: F + 1 });
      b.pole(2, 7, { name: 'Steps (C)', locked: true, id: F + 2 });
    },
    test: (t) => {
      const steps = (n: number) => { let k = 0; while (n !== 1) { n = n % 2 ? 3 * n + 1 : n / 2; k++; } return k; };
      t.run(10);
      for (const n of [6, 7, 12, 19, 27, 97, 2]) {
        const want = steps(n);
        t.setConstant(F, [[V('N'), n]]);
        t.setConstant(F + 1, [[V('S'), 1]]);
        t.run(1);
        t.setConstant(F + 1, []);
        t.run(4);
        let ticks = 0;
        while (t.read(F + 2, V('C')) === 0 && ticks < want * 40 + 60) {
          t.run(1);
          ticks++;
        }
        const got = t.read(F + 2, V('C'));
        t.run(20);
        const later = t.read(F + 2, V('C'));
        t.check(got === want && later === got, `${n} reaches 1 in ${want} steps, shown by tick ${ticks + 5} (got ${got}${later !== got ? `, then ${later}` : ''})`);
      }
    }
  }
];
