/**
 * The fCPU's processor, written from the mod's readme: one instruction a tick, 64 registers that
 * each hold a signal, a stack of 4096, labels and procedure calls, tests and branches, waiting for
 * signals on the wires, and output registers that become the combinator's output the next tick.
 *
 * The vector instructions (`x…`) work on whole sets of signals: the four memory channels, the input
 * wires and the output. Two things of the mod are not here yet: the logistic network channel (a
 * program that uses it stops with an error that says so, as one with a mistake does) and infrared
 * (the ports porta to porth are unknown names, and the IR Transceiver has no behaviour).
 */
import { SignalID, SignalMap, createSignalMap, parseSignalKey, signalKey, sortedKeys } from '../../core/types/signal.js';
import { Operand, Program, parseProgram } from './program.js';

export interface Sig {
  type?: SignalID;
  /** A register may hold a fraction: only what goes out on a wire is a whole number. */
  count: number;
}

export type Status = 'running' | 'halted' | 'sleeping';

/** What the processor reads: the signals on its input wires. */
export interface Wires {
  red: SignalMap;
  green: SignalMap;
}

export const REGISTERS = 64;
export const STACK_SIZE = 4096;
export const OUTPUTS = 256;
/** Instructions one tick may run when each hands over to the next at once (waits that are over). */
const CHAIN = 64;

const HALT = 'signal-fcpu-halt';
const RUN = 'signal-fcpu-run';
const STEP = 'signal-fcpu-step';
const SLEEP = 'signal-fcpu-sleep';
const JUMP = 'signal-fcpu-jump';
const ERROR = 'signal-fcpu-error';

/** Every instruction the processor here carries out. */
export const MNEMONICS = new Set(
  ('nop clr mov ssv sst ssq fid fir fig idx qn swp swpt swpv swpq add sub mul div mod pow inc dec subi divi modi powi rnd fract floor round ceil dig dis ' +
    'cos sin tan sqrt exp ln atan2 band bor bxor bnot bsl bsr brl brr lea jmp hlt slp call ret enter leave push pop teq tne tgt tlt tge tle beq bne bgt blt bge ble ' +
    'tas tad bas bad bkr bkg btr btg bti btrc btgc btic ' +
    'emit xmov xuni xflt xadd xsub xmul xdiv xmod xpow xceq xcne xcgt xclt xcge xcle xand xor xxor xsl xsr xmin xmax xavg xmini xmaxi').split(' ')
);

class Failure extends Error {}
const fail = (text: string): never => {
  throw new Failure(text);
};

const QUALITY_LEVEL: Record<string, number> = { normal: 0, uncommon: 1, rare: 2, epic: 3, legendary: 5 };
const NOT_A_SIGNAL = 'A memory cell takes a signal, not a bare number or a type alone';
const lmod = (a: number, b: number) => a - Math.floor(a / b) * b;
const int = (n: number) => n | 0;
const I32 = 2 ** 31;
const wrap = (n: number) => (Number.isFinite(n) ? Math.trunc(n) | 0 : 0);
const clamp = (n: number) => (Number.isNaN(n) ? 0 : Math.max(-I32, Math.min(I32 - 1, Math.trunc(n))));
/** The channels the vector instructions use. */
export const MEMORY_CHANNELS = 4;
/**
 * How long a vector instruction holds the next one back, measured in the game: the coprocessor is
 * a chain of combinators, so a move takes four ticks, arithmetic and comparisons five, a filter six.
 */
const VECTOR_TICKS = { move: 4, calc: 5, filter: 6 };
/**
 * Clearing, measured in the game. A target that a vector instruction has written at least once
 * takes `used` ticks to clear from then on, empty or not; before that `out` is cleared like any
 * scalar, and a memory channel (or a bare `clr`) takes two.
 */
const CLEAR_TICKS = { used: 3, out: 1, memory: 2 };
/** What goes to the output through the coprocessor shows (and what clears it goes) this many ticks after the instruction. */
const VECTOR_OUT_DELAY = 2;
const rotl = (a: number, b: number) => ((int(a) << (b & 31)) | (int(a) >>> (32 - (b & 31)))) | 0;

type Flow = 'next' | 'jumped' | 'halt' | 'sleep' | 'block' | 'chain' | 'skip';

export class FcpuCore {
  program: Program = parseProgram('');
  regs: Sig[] = [];
  out = new Map<number, Sig>();
  /** The four memory channels, and what `xmov out …` put on the output: sets of signals. */
  mem: SignalMap[] = [];
  /**
   * The mod's numbering of each channel's cells, measured in the game: a signal gets the next number
   * the first time it is looked up (`idx`, or a cell read), not its place among the channel's signals.
   * Writing the channel as a whole, or clearing it, starts over.
   */
  private memOrder: (string | undefined)[][] = [];
  /** What a vector instruction has ever written since the program started: `out` at 0, `mem1`… at 1…4. */
  private vectorWritten: boolean[] = [];
  vecOut: SignalMap = createSignalMap();
  /** What the vector coprocessor is about to put on the output (or clear from it), and when. */
  private pendingOut: { at: number; map: SignalMap }[] = [];
  /** Ticks the next instruction waits after a vector instruction. */
  private busy = 0;
  stack: Sig[] = [];
  sp = STACK_SIZE;
  bp = STACK_SIZE;
  ip = 1;
  status: Status = 'running';
  clock = 0;
  error?: { line: number; message: string };
  /** The tick a sleep ends. */
  private wakeAt = 0;
  private stepOnce = false;
  private wires: Wires = { red: createSignalMap(), green: createSignalMap() };
  private tickNow = 0;
  /** Waits that look at the wire's last signals: what was there when the wait began. */
  private seen = new Map<number, string>();

  /** The generator behind `rnd` when none is given: seeded, so that a run repeats, and part of what a snapshot keeps. */
  private rngState: number;
  private random: () => number;

  /** `seed` tells processors apart: the stations of a system must not all draw the same numbers. */
  constructor(random?: () => number, private seed = 1) {
    // neighbouring seeds must not draw neighbouring numbers
    this.rngState = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
    this.random =
      random ??
      (() => {
        // mulberry32
        this.rngState = (this.rngState + 0x6d2b79f5) >>> 0;
        let t = this.rngState;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      });
    this.reset();
  }

  /** The program the processor runs; it starts again from its first line when the text changes. */
  load(text: string): Map<number, string> {
    this.program = parseProgram(text);
    // an instruction that is not one is found now, not when it is reached
    this.program.lines.forEach((l, i) => {
      if (l.type === 'op' && !MNEMONICS.has(l.name) && !this.program.errors.has(i + 1)) {
        this.program.errors.set(i + 1, `${l.name} is not an instruction${['bkl', 'btl', 'btlc', 'ugpf', 'uiss', 'nmd'].includes(l.name) ? ' that is simulated here yet' : ''}`);
      }
    });
    this.reset();
    return this.program.errors;
  }

  reset(): void {
    this.regs = Array.from({ length: REGISTERS + 1 }, () => ({ count: 0 }));
    this.out.clear();
    this.mem = Array.from({ length: MEMORY_CHANNELS }, () => createSignalMap());
    this.memOrder = [];
    this.vectorWritten = [];
    this.vecOut = createSignalMap();
    this.pendingOut = [];
    this.busy = 0;
    this.rngState = Math.imul(this.seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
    this.stack = [];
    this.sp = STACK_SIZE;
    this.bp = STACK_SIZE;
    this.clock = 0;
    this.error = undefined;
    this.seen.clear();
    this.status = 'running';
    this.stepOnce = false;
    this.ip = this.nextOp(1) || 1;
    const first = [...this.program.errors.entries()][0];
    if (first) this.stop(first[0], first[1]);
    else if (!this.nextOp(1)) this.status = 'halted';
  }

  /** The first line from `from` that is an instruction, going round the end; 0 if there is none. */
  private nextOp(from: number): number {
    const n = this.program.lines.length;
    for (let k = 0; k < n; k++) {
      const line = ((from - 1 + k) % n) + 1;
      if (this.program.lines[line - 1].type === 'op') return line;
    }
    return 0;
  }

  private stop(line: number, message: string) {
    this.error = { line, message };
    this.status = 'halted';
    this.stepOnce = false;
  }

  /** Everything that changes while it runs, to go back to a tick. */
  snapshot(): unknown {
    return structuredClone({
      regs: this.regs, out: [...this.out], mem: this.mem, memOrder: this.memOrder, vectorWritten: this.vectorWritten, vecOut: this.vecOut, pendingOut: this.pendingOut, busy: this.busy, rngState: this.rngState, stack: this.stack, sp: this.sp, bp: this.bp, ip: this.ip, status: this.status, clock: this.clock,
      error: this.error, wakeAt: this.wakeAt, stepOnce: this.stepOnce, sleepAdvances: this.sleepAdvances, seen: [...this.seen]
    });
  }
  restore(state: any): void {
    const s = structuredClone(state);
    this.regs = s.regs;
    this.out = new Map(s.out);
    this.mem = s.mem;
    this.memOrder = s.memOrder ?? [];
    this.vectorWritten = s.vectorWritten ?? [];
    this.vecOut = s.vecOut;
    this.pendingOut = s.pendingOut ?? [];
    this.busy = s.busy;
    this.rngState = s.rngState ?? this.rngState;
    this.stack = s.stack;
    this.sp = s.sp;
    this.bp = s.bp;
    this.ip = s.ip;
    this.status = s.status;
    this.clock = s.clock;
    this.error = s.error;
    this.wakeAt = s.wakeAt;
    this.stepOnce = s.stepOnce;
    this.sleepAdvances = s.sleepAdvances;
    this.seen = new Map(s.seen);
  }

  /** Controls the player has, as the buttons of the editor. */
  control(action: 'run' | 'halt' | 'step' | 'restart'): void {
    if (action === 'restart') return this.reset();
    if (action === 'halt') {
      this.status = 'halted';
      this.stepOnce = false;
    } else if (this.program.errors.size === 0) {
      this.error = undefined;
      this.status = 'running';
      this.stepOnce = action === 'step';
    }
  }

  // ------------------------------------------------------------------ one tick

  /** One game tick: what is on the wires now, and what is put out for the next one. */
  tick(wires: Wires, tick: number): SignalMap {
    this.wires = wires;
    this.tickNow = tick;
    this.landOutput();
    this.interrupts();
    if (this.status === 'sleeping' && tick >= this.wakeAt) {
      this.status = 'running';
      if (this.sleepAdvances) this.ip = this.nextOp(this.ip + 1) || this.ip;
    }
    if (this.status === 'running') {
      this.clock++;
      try {
        this.run();
      } catch (e) {
        if (!(e instanceof Failure)) throw e;
        this.stop(this.ip, e.message);
      }
      if (this.stepOnce && this.status === 'running') {
        this.status = 'halted';
        this.stepOnce = false;
      }
    }
    return this.output();
  }

  /** What the coprocessor was told to put on the output a couple of ticks ago arrives. */
  private landOutput(): void {
    while (this.pendingOut.length && this.pendingOut[0].at <= this.tickNow) this.vecOut = this.pendingOut.shift()!.map;
  }
  /** Sets (or clears, with an empty set) the vector part of the output as the coprocessor does: a little later. */
  private sendOut(map: SignalMap): void {
    this.pendingOut.push({ at: this.tickNow + VECTOR_OUT_DELAY, map: this.clean(map) });
  }
  /** The next instruction waits for a vector instruction that takes `ticks`. */
  private takes(ticks: number): void {
    this.busy = Math.max(this.busy, ticks - 1);
  }

  private control_value(name: string): number {
    const key = signalKey({ type: 'virtual', name });
    return (this.wires.red[key] ?? 0) + (this.wires.green[key] ?? 0);
  }

  /** The signals that control the processor from the wires. */
  private interrupts(): void {
    if (this.status === 'running') {
      if (this.control_value(HALT) > 0) this.status = 'halted';
      else {
        const sleep = this.control_value(SLEEP);
        if (sleep !== 0) this.sleep(sleep, false);
      }
    } else if (this.status === 'halted') {
      if (this.control_value(RUN) > 0) this.control('run');
      else if (this.control_value(STEP) > 0) this.control('step');
    }
    const jump = this.control_value(JUMP);
    if (jump > 0) this.ip = this.nextOp(Math.min(jump, this.program.lines.length)) || this.ip;
  }

  private sleep(ticks: number, advance: boolean): void {
    if (ticks <= 0) return;
    this.status = 'sleeping';
    this.wakeAt = this.tickNow + Math.floor(ticks);
    // a `slp` is over once it wakes; an interrupt's sleep comes before the instruction it froze
    this.sleepAdvances = advance;
  }
  private sleepAdvances = true;

  private run(): void {
    if (this.busy > 0) return void this.busy--;
    for (let n = 0; n < CHAIN && this.status === 'running'; n++) {
      const line = this.program.lines[this.ip - 1];
      if (!line || line.type !== 'op') {
        this.ip = this.nextOp(this.ip) || this.ip;
        continue;
      }
      const flow = this.execute(line.name, line.args);
      if (flow === 'next') return void (this.ip = this.nextOp(this.ip + 1) || this.ip);
      if (flow === 'chain') {
        this.ip = this.nextOp(this.ip + 1) || this.ip;
        continue;
      }
      if (flow === 'skip') return void (this.ip = this.nextOp(this.nextOp(this.ip + 1) + 1) || this.ip);
      if (flow === 'halt') {
        this.status = 'halted';
        this.ip = this.nextOp(this.ip + 1) || this.ip;
        return;
      }
      // a jump has set the instruction pointer; a block keeps it, a sleep waits
      return;
    }
  }

  // ------------------------------------------------------------------ operands

  private wireList(color: 'red' | 'green' | 'input'): Sig[] {
    const merged = createSignalMap();
    for (const c of color === 'input' ? (['red', 'green'] as const) : ([color] as const)) {
      for (const [k, v] of Object.entries(this.wires[c])) merged[k] = (merged[k] ?? 0) + v;
    }
    return sortedKeys(merged)
      .filter((k) => merged[k] !== 0)
      .map((k) => ({ type: parseSignalKey(k), count: merged[k] }));
  }

  private index(op: { n: number; ind: boolean }): number {
    return op.ind ? Math.trunc(this.regs[this.checkReg(op.n)].count) : op.n;
  }
  private checkReg(n: number): number {
    if (!(n >= 1 && n <= REGISTERS)) fail(`There is no register ${n}`);
    return n;
  }
  private cell(op: Extract<Operand, { k: 'reg' | 'var' | 'out' }>): { get: () => Sig; set: (s: Sig) => void } {
    const n = this.index(op);
    if (op.k === 'reg') {
      this.checkReg(n);
      return { get: () => this.regs[n], set: (s) => void (this.regs[n] = { ...s }) };
    }
    if (op.k === 'var') {
      const at = this.bp - n;
      if (!(n >= 1) || at < 1) fail(`There is no local variable ${n}`);
      return { get: () => this.stack[at] ?? { count: 0 }, set: (s) => void (this.stack[at] = { ...s }) };
    }
    if (!(n >= 1 && n <= OUTPUTS)) fail(`There is no output ${n}`);
    return {
      get: () => this.out.get(n) ?? { count: 0 },
      set: (s) => {
        if (Math.abs(s.count) === Infinity) fail('Division by zero');
        if (s.count && s.type) this.out.set(n, { type: s.type, count: s.count });
        else this.out.delete(n);
      }
    };
  }

  /** What an operand holds. */
  private get(op: Operand): Sig {
    switch (op.k) {
      case 'num':
        return { count: op.v };
      case 'sig':
        return { type: op.sig, count: op.v ?? 0 };
      case 'reg':
      case 'var':
      case 'out':
        return { ...this.cell(op).get() };
      case 'ro':
        return { count: this.readOnly(op.name) };
      case 'wire': {
        const list = this.wireList(op.color);
        const at = op.n === undefined ? 1 : op.ind ? Math.trunc(this.regs[this.checkReg(op.n)].count) : op.n;
        return list[at - 1] ? { ...list[at - 1] } : { count: 0 };
      }
      case 'str':
        return fail(`The text '${op.s}' is not a value`);
      case 'label':
        return { count: this.program.labels.get(op.name) ?? fail(`There is no label :${op.name}`) };
      case 'mem': {
        const cell = this.memCell(op);
        return cell === undefined ? fail('A whole memory channel is not a value; use a cell such as mem1[1]') : this.readCell(op.n, cell);
      }
      default:
        return fail('The logistic network channel is not simulated here yet');
    }
  }

  // ------------------------------------------------------------------ memory and sets of signals

  private channel(n: number): SignalMap {
    if (!(n >= 1 && n <= MEMORY_CHANNELS)) fail(`There is no memory channel ${n}`);
    return this.mem[n - 1];
  }
  /** A channel's signals as a list, in the order the wires have: the cells `mem1[1]`, `mem1[2]`, … */
  private memList(n: number): Sig[] {
    const map = this.channel(n);
    return sortedKeys(map).map((k) => ({ type: parseSignalKey(k), count: map[k] }));
  }
  private order(n: number): (string | undefined)[] {
    return (this.memOrder[n - 1] ??= []);
  }
  private readCell(n: number, cell: number): Sig {
    const map = this.channel(n);
    const order = this.order(n);
    let key = order[cell - 1];
    if (key === undefined) {
      key = sortedKeys(map)[cell - 1];
      if (key === undefined) return { count: 0 };
      order[cell - 1] = key;
    }
    return { type: parseSignalKey(key), count: map[key] ?? 0 };
  }
  /** The cell a memory operand names, or undefined for the channel as a whole. */
  private memCell(op: Extract<Operand, { k: 'mem' }>): number | undefined {
    if (op.cell === undefined) return undefined;
    return Math.trunc(op.ind ? this.regs[this.checkReg(op.cell)].count : op.cell);
  }
  private putCell(op: Extract<Operand, { k: 'mem' }>, s: Sig): void {
    const cell = this.memCell(op);
    if (cell === undefined) return fail('Write one cell of a memory channel, such as mem1[1], or use a vector instruction');
    // (the mod also refuses a register that was given a plain number; here that cannot be told from one that is empty when the number is 0)
    if (!s.type && s.count) fail(NOT_A_SIGNAL);
    const map = this.channel(op.n);
    const old = this.order(op.n)[cell - 1] ?? sortedKeys(map)[cell - 1];
    if (s.type) this.order(op.n)[cell - 1] = signalKey(s.type);
    if (old !== undefined) delete map[old];
    if (s.type && s.count) map[signalKey(s.type)] = wrap(s.count);
  }

  /** What a vector instruction reads: the signals of a wire, a channel or the output buffer. */
  private vec(op: Operand): SignalMap {
    if (op.k === 'wire' && op.n === undefined) {
      const merged = createSignalMap();
      for (const c of op.color === 'input' ? (['red', 'green'] as const) : ([op.color] as const)) {
        for (const [k, v] of Object.entries(this.wires[c])) merged[k] = (merged[k] ?? 0) + v;
      }
      return this.clean(merged);
    }
    if (op.k === 'mem' && op.cell === undefined) return { ...this.channel(op.n) };
    if (op.k === 'out' && op.bare) return { ...this.vecOut };
    if (op.k === 'lgn') return fail('The logistic network channel is not simulated here yet');
    return fail('That is not a set of signals: use red, green, input, a memory channel such as mem1, or out');
  }
  private setVec(op: Operand, map: SignalMap): void {
    if (op.k === 'mem' && op.cell === undefined) this.vectorWritten[op.n] = true;
    else if (op.k === 'out' && op.bare) this.vectorWritten[0] = true;
    if (op.k === 'mem' && op.cell === undefined) (this.channel(op.n), (this.memOrder[op.n - 1] = []), (this.mem[op.n - 1] = this.clean(map)));
    else if (op.k === 'out' && op.bare) this.sendOut(map);
    else fail('A vector instruction writes to a memory channel (mem1 to mem4) or to out');
  }
  /** Whole numbers only, zero is no signal. */
  private clean(map: SignalMap): SignalMap {
    const r = createSignalMap();
    for (const [k, v] of Object.entries(map)) {
      const n = wrap(v);
      if (n) r[k] = n;
    }
    return r;
  }

  private readOnly(name: string): number {
    switch (name) {
      case 'ipt':
        return this.ip;
      case 'clk':
        return this.clock;
      case 'cnr':
        return this.wireList('red').length;
      case 'cng':
        return this.wireList('green').length;
      case 'sp':
        return this.sp;
      case 'bp':
        return this.bp;
      case 'cnm1':
      case 'cnm2':
      case 'cnm3':
      case 'cnm4':
        return Object.keys(this.mem[Number(name[3]) - 1] ?? {}).length;
      default:
        return 0;
    }
  }

  private value(op: Operand): number {
    return this.get(op).count;
  }
  private type(op: Operand): SignalID | undefined {
    if (op.k === 'sig') return op.sig;
    return this.get(op).type;
  }
  private put(op: Operand, s: Sig): void {
    if (op.k === 'reg' || op.k === 'var' || op.k === 'out') return this.cell(op).set(s);
    if (op.k === 'mem') return this.putCell(op, s);
    fail(`${op.k === 'wire' || op.k === 'ro' ? 'An input' : 'That'} cannot be written to`);
  }
  /** What a lookup leaves: a signal that is not there empties the destination, type and all (measured in the game). */
  private found(op: Operand, type: Sig['type'], count: number | undefined): void {
    this.put(op, count ? { type, count } : { count: 0 });
  }
  private setCount(op: Operand, count: number): void {
    if (Number.isNaN(count)) fail('Division by zero');
    if (op.k === 'mem') return fail('Arithmetic cannot write a memory cell: work in a register and mov it there');
    if (op.k !== 'reg' && op.k !== 'var' && op.k !== 'out') return fail('That cannot be written to');
    const c = this.cell(op);
    c.set({ type: c.get().type, count });
  }

  /** The target of a jump: a line, a label or a register, and an optional offset. */
  private target(a: Operand, offset?: Operand): number {
    const line = Math.trunc(a.k === 'label' ? (this.program.labels.get(a.name) ?? fail(`There is no label :${a.name}`)) : this.value(a)) + (offset ? Math.trunc(this.value(offset)) : 0);
    if (line < 1 || line > this.program.lines.length) fail(`The address ${line} is outside the program`);
    return line;
  }
  private jump(a: Operand, offset?: Operand): Flow {
    this.ip = this.nextOp(this.target(a, offset)) || this.ip;
    return 'jumped';
  }

  // ------------------------------------------------------------------ the stack

  private push(s: Sig): void {
    if (this.sp < 1) fail('The stack is full');
    this.stack[this.sp] = { ...s };
    this.sp--;
  }
  private pop(): Sig {
    if (this.sp >= STACK_SIZE) fail('The stack is empty');
    this.sp++;
    return { ...(this.stack[this.sp] ?? { count: 0 }) };
  }

  // ------------------------------------------------------------------ instructions

  private execute(name: string, a: Operand[]): Flow {
    const need = (min: number, max = min) => {
      if (a.length < min || a.length > max) fail(`${name} takes ${min === max ? min : `${min} to ${max === Infinity ? 'any number of' : max}`} operand${max === 1 ? '' : 's'}, and has ${a.length}`);
    };
    // dst src? val: with two operands the first is both the destination and the left side
    const op3 = (f: (x: number, y: number) => number) => {
      need(2, 3);
      const dst = a[0];
      this.setCount(dst, a.length === 3 ? f(this.value(a[1]), this.value(a[2])) : f(this.value(dst), this.value(a[1])));
    };
    const bits = (f: (x: number, y: number) => number) => op3((x, y) => f(int(x), int(y)));
    const test = (f: (x: number, y: number) => boolean): Flow => {
      need(2);
      return f(this.value(a[0]), this.value(a[1])) ? 'next' : 'skip';
    };
    const branch = (f: (x: number, y: number) => boolean): Flow => {
      need(3, 4);
      return f(this.value(a[0]), this.value(a[1])) ? this.jump(a[2], a[3]) : 'next';
    };
    const sameType = (x: SignalID | undefined, y: SignalID | undefined) => (x && y ? signalKey(x) === signalKey(y) && (x.quality ?? 'normal') === (y.quality ?? 'normal') : x === y);
    const wireOf = (op: Operand) => (op.k === 'wire' ? op.color : fail('That has to be red, green or input'));
    const find = (color: 'red' | 'green' | 'input', t: SignalID | undefined) => {
      if (!t) fail('That has no type to look for');
      return this.wireList(color).find((s) => sameType(s.type, t))?.count ?? 0;
    };

    // vector arithmetic: dst = dst op val, or dst = src op val; val is one number or, from a wire or a channel, one per signal
    const vmath = (f: (x: number, y: number) => number): Flow => {
      need(2, 3);
      const dst = a[0];
      const src = this.vec(a.length === 3 ? a[1] : dst);
      const val = a[a.length - 1];
      const each = (val.k === 'wire' && val.n === undefined) || (val.k === 'mem' && val.cell === undefined) ? this.vec(val) : undefined;
      const one = each ? 0 : Math.trunc(this.value(val));
      const out = createSignalMap();
      for (const [k, v] of Object.entries(src)) out[k] = f(v, each ? (each[k] ?? 0) : one);
      this.setVec(dst, out);
      this.takes(VECTOR_TICKS.calc);
      return 'next';
    };
    // vector comparison: keeps the signals whose value passes against one number
    const vtest = (f: (x: number, y: number) => boolean): Flow => {
      need(2, 3);
      const src = this.vec(a.length === 3 ? a[1] : a[0]);
      const val = this.value(a[a.length - 1]);
      const out = createSignalMap();
      for (const [k, v] of Object.entries(src)) if (f(v, val)) out[k] = v;
      this.setVec(a[0], out);
      this.takes(VECTOR_TICKS.calc);
      return 'next';
    };

    switch (name) {
      case 'nop':
        return 'next';
      case 'clr': {
        if (!a.length) {
          this.regs = Array.from({ length: REGISTERS + 1 }, () => ({ count: 0 }));
          this.out.clear();
          this.sendOut(createSignalMap());
          this.mem = Array.from({ length: MEMORY_CHANNELS }, () => createSignalMap());
          this.memOrder = [];
          this.takes(this.vectorWritten.some(Boolean) ? CLEAR_TICKS.used : CLEAR_TICKS.memory);
        } else {
          for (const op of a) {
            if (op.k === 'out' && op.bare) {
              this.takes(this.vectorWritten[0] ? CLEAR_TICKS.used : CLEAR_TICKS.out);
              this.out.clear();
              this.sendOut(createSignalMap());
            } else if (op.k === 'mem' && op.n === 0) {
              this.takes(this.vectorWritten.slice(1).some(Boolean) ? CLEAR_TICKS.used : CLEAR_TICKS.memory);
              this.mem = Array.from({ length: MEMORY_CHANNELS }, () => createSignalMap());
              this.memOrder = [];
            } else if (op.k === 'mem' && op.cell === undefined) {
              this.channel(op.n);
              this.takes(this.vectorWritten[op.n] ? CLEAR_TICKS.used : CLEAR_TICKS.memory);
              this.mem[op.n - 1] = createSignalMap();
              this.memOrder[op.n - 1] = [];
            } else if (op.k === 'mem') fail('A single memory cell cannot be cleared: the mod stops with an error');
            else if (op.k === 'reg' || op.k === 'out' || op.k === 'var') this.put(op, { count: 0 });
            else fail('That cannot be cleared');
          }
        }
        return 'next';
      }
      case 'mov': {
        need(2, Infinity);
        const from = a[a.length - 1];
        const src = this.get(from);
        // a cell takes a signal: a number written in the program, or a type without a count, is none
        const bare = from.k === 'num' || (from.k === 'sig' && from.v === undefined);
        for (const dst of a.slice(0, -1)) {
          if (bare && dst.k === 'mem') fail(NOT_A_SIGNAL);
          this.put(dst, src);
        }
        return 'next';
      }
      case 'ssv': {
        need(2, Infinity);
        const v = this.value(a[a.length - 1]);
        for (const dst of a.slice(0, -1)) {
          // the one instruction that changes a cell's number, and only when the cell holds a signal
          if (dst.k === 'mem') this.putCell(dst, { type: this.get(dst).type ?? fail(NOT_A_SIGNAL), count: v });
          else this.setCount(dst, v);
        }
        return 'next';
      }
      case 'sst': {
        need(2, Infinity);
        const t = this.type(a[a.length - 1]);
        for (const dst of a.slice(0, -1)) this.put(dst, { type: t, count: this.value(dst) });
        return 'next';
      }
      case 'ssq': {
        need(2, Infinity);
        const q = a[a.length - 1];
        const quality = q.k === 'str' ? q.s : q.k === 'sig' ? q.sig.name : (this.type(q)?.quality ?? 'normal');
        for (const dst of a.slice(0, -1)) {
          if (dst.k === 'mem') fail('The quality of a memory cell cannot be set: the mod stops with an error');
          const s = this.get(dst);
          this.put(dst, { type: s.type && { ...s.type, quality: quality === 'normal' ? undefined : quality }, count: s.count });
        }
        return 'next';
      }
      case 'fid':
      case 'fir':
      case 'fig': {
        need(name === 'fid' ? 3 : 2);
        const t = this.type(a[name === 'fid' ? 2 : 1]);
        if (name === 'fid' && a[1].k === 'mem') {
          if (!t) fail('That has no type to look for');
          this.found(a[0], t, this.memList(a[1].n).find((s) => sameType(s.type, t))?.count);
          return 'next';
        }
        const color = name === 'fid' ? wireOf(a[1]) : name === 'fir' ? 'red' : 'green';
        this.found(a[0], t, find(color, t));
        return 'next';
      }
      case 'idx': {
        need(3);
        const t = this.type(a[2]);
        if (a[1].k === 'mem') {
          if (!t) fail('That has no type to look for');
          const order = this.order(a[1].n);
          let at = order.indexOf(signalKey(t!));
          if (at < 0) order[(at = order.length)] = signalKey(t!);
          this.put(a[0], { count: at + 1 });
          return 'next';
        }
        const color = wireOf(a[1]);
        this.put(a[0], { count: this.wireList(color).findIndex((s) => sameType(s.type, t)) + 1 });
        return 'next';
      }
      case 'qn': {
        need(2);
        this.setCount(a[0], QUALITY_LEVEL[this.type(a[1])?.quality ?? 'normal'] ?? 0);
        return 'next';
      }
      case 'swp':
      case 'swpt':
      case 'swpv':
      case 'swpq': {
        need(2);
        const x = this.get(a[0]);
        const y = this.get(a[1]);
        const quality = (s: Sig, from: Sig) => ({ type: s.type && { ...s.type, quality: from.type?.quality }, count: s.count });
        if (name === 'swp') (this.put(a[0], y), this.put(a[1], x));
        else if (name === 'swpt') (this.put(a[0], { type: y.type, count: x.count }), this.put(a[1], { type: x.type, count: y.count }));
        else if (name === 'swpv') (this.put(a[0], { type: x.type, count: y.count }), this.put(a[1], { type: y.type, count: x.count }));
        else (this.put(a[0], quality(x, y)), this.put(a[1], quality(y, x)));
        return 'next';
      }
      case 'add':
        op3((x, y) => x + y);
        return 'next';
      case 'sub':
        op3((x, y) => x - y);
        return 'next';
      case 'mul':
        op3((x, y) => x * y);
        return 'next';
      case 'div':
        op3((x, y) => x / y);
        return 'next';
      case 'mod':
        op3((x, y) => lmod(x, y));
        return 'next';
      case 'pow':
        op3((x, y) => x ** y);
        return 'next';
      case 'inc':
        need(1);
        this.setCount(a[0], this.value(a[0]) + 1);
        return 'next';
      case 'dec':
        need(1);
        this.setCount(a[0], this.value(a[0]) - 1);
        return 'next';
      case 'subi':
        need(2);
        this.setCount(a[0], this.value(a[1]) - this.value(a[0]));
        return 'next';
      case 'divi':
        need(2);
        this.setCount(a[0], this.value(a[1]) / this.value(a[0]));
        return 'next';
      case 'modi':
        need(2);
        this.setCount(a[0], lmod(this.value(a[1]), this.value(a[0])));
        return 'next';
      case 'powi':
        need(2);
        this.setCount(a[0], this.value(a[1]) ** this.value(a[0]));
        return 'next';
      case 'rnd': {
        need(3);
        const lo = Math.ceil(this.value(a[1]));
        const hi = Math.floor(this.value(a[2]));
        this.setCount(a[0], lo + Math.floor(this.random() * (hi - lo + 1)));
        return 'next';
      }
      case 'fract':
      case 'floor':
      case 'round':
      case 'ceil': {
        need(1);
        const v = this.value(a[0]);
        this.setCount(a[0], name === 'fract' ? v - Math.trunc(v) : name === 'floor' ? Math.floor(v) : name === 'ceil' ? Math.ceil(v) : Math.round(v));
        return 'next';
      }
      case 'dig': {
        need(2);
        this.setCount(a[0], Math.floor(this.value(a[0]) / 10 ** this.value(a[1])) % 10);
        return 'next';
      }
      case 'dis': {
        need(3);
        const d = this.value(a[0]);
        const p = 10 ** this.value(a[1]);
        this.setCount(a[0], d + ((this.value(a[2]) % 10) - (Math.floor(d / p) % 10)) * p);
        return 'next';
      }
      case 'cos':
      case 'sin':
      case 'tan':
      case 'sqrt':
      case 'exp':
      case 'ln': {
        need(2);
        const f = { cos: Math.cos, sin: Math.sin, tan: Math.tan, sqrt: Math.sqrt, exp: Math.exp, ln: Math.log }[name]!;
        this.setCount(a[0], f(this.value(a[1])));
        return 'next';
      }
      case 'atan2':
        need(3);
        this.setCount(a[0], Math.atan2(this.value(a[1]), this.value(a[2])));
        return 'next';
      case 'band':
        bits((x, y) => x & y);
        return 'next';
      case 'bor':
        bits((x, y) => x | y);
        return 'next';
      case 'bxor':
        bits((x, y) => x ^ y);
        return 'next';
      case 'bnot':
        need(1, 2);
        this.setCount(a[0], ~int(this.value(a.length === 2 ? a[1] : a[0])));
        return 'next';
      case 'bsl':
        bits((x, y) => x << (y & 31));
        return 'next';
      case 'bsr':
        bits((x, y) => x >> (y & 31));
        return 'next';
      case 'brl':
        bits(rotl);
        return 'next';
      case 'brr':
        bits((x, y) => rotl(x, 32 - (y & 31)));
        return 'next';
      case 'lea':
        need(2);
        this.put(a[0], { count: this.get(a[1]).count });
        return 'next';
      case 'jmp':
        need(1, 2);
        return this.jump(a[0], a[1]);
      case 'hlt':
        return 'halt';
      case 'slp': {
        need(1);
        const n = this.value(a[0]);
        if (n <= 0) return 'next';
        this.sleep(n, true);
        return 'sleep';
      }
      case 'call': {
        need(1, 2);
        const target = this.target(a[0], a[1]);
        this.push({ count: this.nextOp(this.ip + 1) || this.ip });
        this.ip = this.nextOp(target) || this.ip;
        return 'jumped';
      }
      case 'ret':
        this.ip = this.nextOp(Math.trunc(this.pop().count)) || this.ip;
        return 'jumped';
      case 'enter': {
        need(1);
        this.push({ count: this.bp });
        this.bp = this.sp;
        this.sp -= Math.trunc(this.value(a[0]));
        if (this.sp < 1) fail('The stack is full');
        return 'next';
      }
      case 'leave':
        this.sp = this.bp;
        this.bp = Math.trunc(this.pop().count);
        return 'next';
      case 'push':
        need(1, Infinity);
        for (const op of a) this.push(this.get(op));
        return 'next';
      case 'pop':
        need(1, Infinity);
        for (const op of a) this.put(op, this.pop());
        return 'next';
      case 'teq':
        return test((x, y) => x === y);
      case 'tne':
        return test((x, y) => x !== y);
      case 'tgt':
        return test((x, y) => x > y);
      case 'tlt':
        return test((x, y) => x < y);
      case 'tge':
        return test((x, y) => x >= y);
      case 'tle':
        return test((x, y) => x <= y);
      case 'beq':
        return branch((x, y) => x === y);
      case 'bne':
        return branch((x, y) => x !== y);
      case 'bgt':
        return branch((x, y) => x > y);
      case 'blt':
        return branch((x, y) => x < y);
      case 'bge':
        return branch((x, y) => x >= y);
      case 'ble':
        return branch((x, y) => x <= y);
      case 'tas':
      case 'tad': {
        need(2);
        return sameType(this.type(a[0]), this.type(a[1])) === (name === 'tas') ? 'next' : 'skip';
      }
      case 'bas':
      case 'bad': {
        need(3, 4);
        return sameType(this.type(a[0]), this.type(a[1])) === (name === 'bas') ? this.jump(a[2], a[3]) : 'next';
      }
      // waits: they hold the instruction until the wire has what is asked for, and then go on at once
      case 'bkr':
      case 'bkg':
        need(1);
        return this.wireList(name === 'bkr' ? 'red' : 'green').length >= this.value(a[0]) ? 'chain' : 'block';
      case 'btr':
      case 'btg':
      case 'bti': {
        need(1);
        const color = name === 'btr' ? 'red' : name === 'btg' ? 'green' : 'input';
        return find(color, this.type(a[0])) !== 0 ? 'chain' : 'block';
      }
      case 'btrc':
      case 'btgc':
      case 'btic': {
        need(1);
        const color = name === 'btrc' ? 'red' : name === 'btgc' ? 'green' : 'input';
        const mine = this.get(a[0]);
        const now = find(color, mine.type);
        if (mine.type && now === mine.count) return 'block';
        this.put(a[0], { type: mine.type, count: now });
        return 'chain';
      }
      // ---- the vector instructions: whole sets of signals at once
      case 'emit': {
        need(2, Infinity);
        const dst = this.vec(a[0]);
        for (const op of a.slice(1)) {
          const v = this.get(op);
          if (!v.type) return fail('A value to emit needs a signal type');
          dst[signalKey(v.type)] = wrap(v.count);
        }
        this.setVec(a[0], dst);
        return 'next';
      }
      case 'xmov': {
        need(2);
        this.setVec(a[0], this.vec(a[1]));
        this.takes(VECTOR_TICKS.move);
        return 'next';
      }
      case 'xuni': {
        need(3);
        const sum = this.vec(a[1]);
        for (const [k, v] of Object.entries(this.vec(a[2]))) sum[k] = (sum[k] ?? 0) + v;
        this.setVec(a[0], sum);
        this.takes(VECTOR_TICKS.calc);
        return 'next';
      }
      case 'xflt': {
        need(2, 3);
        const src = this.vec(a.length === 3 ? a[1] : a[0]);
        const mask = this.vec(a[a.length - 1]);
        const keep = createSignalMap();
        for (const [k, v] of Object.entries(src)) if (mask[k] !== undefined) keep[k] = v;
        this.setVec(a[0], keep);
        this.takes(VECTOR_TICKS.filter);
        return 'next';
      }
      case 'xadd':
        return vmath((x, y) => wrap(x + y));
      case 'xsub':
        return vmath((x, y) => wrap(x - y));
      case 'xmul':
        return vmath((x, y) => wrap(x * y));
      case 'xdiv':
        return vmath((x, y) => (y === 0 ? 0 : Math.trunc(x / y)));
      case 'xmod':
        return vmath((x, y) => (y === 0 ? 0 : x % y));
      case 'xpow':
        return vmath((x, y) => clamp(x ** y));
      case 'xand':
        return vmath((x, y) => x & y);
      case 'xor':
        return vmath((x, y) => x | y);
      case 'xxor':
        return vmath((x, y) => x ^ y);
      case 'xsl':
        return vmath((x, y) => x << (y & 31));
      case 'xsr':
        return vmath((x, y) => x >> (y & 31));
      case 'xceq':
        return vtest((x, y) => x === y);
      case 'xcne':
        return vtest((x, y) => x !== y);
      case 'xcgt':
        return vtest((x, y) => x > y);
      case 'xclt':
        return vtest((x, y) => x < y);
      case 'xcge':
        return vtest((x, y) => x >= y);
      case 'xcle':
        return vtest((x, y) => x <= y);
      case 'xmin':
      case 'xmax':
      case 'xmini':
      case 'xmaxi': {
        need(2);
        const set = this.vec(a[1]);
        const list = sortedKeys(set).map((k) => ({ k, v: set[k] }));
        let best = -1;
        list.forEach((e, i) => {
          if (best < 0 || (name.startsWith('xmin') ? e.v < list[best].v : e.v > list[best].v)) best = i;
        });
        this.takes(VECTOR_TICKS.move);
        if (name.endsWith('i')) this.put(a[0], { count: best + 1 });
        else this.put(a[0], best < 0 ? { count: 0 } : { type: parseSignalKey(list[best].k)!, count: list[best].v });
        return 'next';
      }
      case 'xavg': {
        need(2);
        const values = Object.values(this.vec(a[1]));
        this.put(a[0], { count: values.length ? values.reduce((x, y) => x + y, 0) / values.length : 0 });
        this.takes(VECTOR_TICKS.move);
        return 'next';
      }
      default:
        return fail(`${name} is not an instruction${['bkl', 'btl', 'btlc', 'ugpf', 'uiss', 'nmd'].includes(name) ? ' that is simulated here yet' : ''}`);
    }
  }

  // ------------------------------------------------------------------ what comes out

  /** The output registers as signals: whole numbers, those without a type or a value left out. */
  private output(): SignalMap {
    const map = createSignalMap();
    for (const s of this.out.values()) {
      if (!s.type || !s.count) continue;
      const key = signalKey(s.type);
      map[key] = (map[key] ?? 0) + Math.trunc(s.count);
    }
    for (const [k, v] of Object.entries(this.vecOut)) map[k] = (map[k] ?? 0) + v;
    if (this.error) map[signalKey({ type: 'virtual', name: ERROR })] = this.error.line;
    return map;
  }
}
