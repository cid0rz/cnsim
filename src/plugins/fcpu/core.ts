/**
 * The fCPU's processor, written from the mod's readme: one instruction a tick, 64 registers that
 * each hold a signal, a stack of 4096, labels and procedure calls, tests and branches, waiting for
 * signals on the wires, and output registers that become the combinator's output the next tick.
 *
 * Not here yet: the vector instructions (`x…`), memory channels and the logistic network channel.
 * A program that uses them stops with an error that says so, as one with a mistake does.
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
    'tas tad bas bad bkr bkg btr btg bti btrc btgc btic').split(' ')
);

class Failure extends Error {}
const fail = (text: string): never => {
  throw new Failure(text);
};

const QUALITY_LEVEL: Record<string, number> = { normal: 0, uncommon: 1, rare: 2, epic: 3, legendary: 5 };
const lmod = (a: number, b: number) => a - Math.floor(a / b) * b;
const int = (n: number) => n | 0;
const rotl = (a: number, b: number) => ((int(a) << (b & 31)) | (int(a) >>> (32 - (b & 31)))) | 0;

type Flow = 'next' | 'jumped' | 'halt' | 'sleep' | 'block' | 'chain' | 'skip';

export class FcpuCore {
  program: Program = parseProgram('');
  regs: Sig[] = [];
  out = new Map<number, Sig>();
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

  constructor(private random: () => number = Math.random) {
    this.reset();
  }

  /** The program the processor runs; it starts again from its first line when the text changes. */
  load(text: string): Map<number, string> {
    this.program = parseProgram(text);
    // an instruction that is not one is found now, not when it is reached
    this.program.lines.forEach((l, i) => {
      if (l.type === 'op' && !MNEMONICS.has(l.name) && !this.program.errors.has(i + 1)) {
        this.program.errors.set(i + 1, l.name.startsWith('x') ? `The vector instruction ${l.name} is not simulated here yet` : `${l.name} is not an instruction${['bkl', 'btl', 'btlc', 'ugpf', 'uiss', 'nmd'].includes(l.name) ? ' that is simulated here yet' : ''}`);
      }
    });
    this.reset();
    return this.program.errors;
  }

  reset(): void {
    this.regs = Array.from({ length: REGISTERS + 1 }, () => ({ count: 0 }));
    this.out.clear();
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
      regs: this.regs, out: [...this.out], stack: this.stack, sp: this.sp, bp: this.bp, ip: this.ip, status: this.status, clock: this.clock,
      error: this.error, wakeAt: this.wakeAt, stepOnce: this.stepOnce, sleepAdvances: this.sleepAdvances, seen: [...this.seen]
    });
  }
  restore(state: any): void {
    const s = structuredClone(state);
    this.regs = s.regs;
    this.out = new Map(s.out);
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
      default:
        return fail(`${op.k === 'mem' ? 'Memory channels' : 'The logistic network channel'} are not simulated here yet`);
    }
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
    fail(`${op.k === 'wire' || op.k === 'ro' ? 'An input' : 'That'} cannot be written to`);
  }
  private setCount(op: Operand, count: number): void {
    if (Number.isNaN(count)) fail('Division by zero');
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

    switch (name) {
      case 'nop':
        return 'next';
      case 'clr': {
        if (!a.length) {
          this.regs = Array.from({ length: REGISTERS + 1 }, () => ({ count: 0 }));
          this.out.clear();
        } else {
          for (const op of a) {
            if (op.k === 'reg' || op.k === 'out' || op.k === 'var') this.put(op, { count: 0 });
            else fail('That cannot be cleared');
          }
        }
        return 'next';
      }
      case 'mov': {
        need(2, Infinity);
        const src = this.get(a[a.length - 1]);
        for (const dst of a.slice(0, -1)) this.put(dst, src);
        return 'next';
      }
      case 'ssv': {
        need(2, Infinity);
        const v = this.value(a[a.length - 1]);
        for (const dst of a.slice(0, -1)) this.setCount(dst, v);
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
          const s = this.get(dst);
          this.put(dst, { type: s.type && { ...s.type, quality: quality === 'normal' ? undefined : quality }, count: s.count });
        }
        return 'next';
      }
      case 'fid':
      case 'fir':
      case 'fig': {
        need(name === 'fid' ? 3 : 2);
        const color = name === 'fid' ? wireOf(a[1]) : name === 'fir' ? 'red' : 'green';
        const t = this.type(a[name === 'fid' ? 2 : 1]);
        this.put(a[0], { type: t, count: find(color, t) });
        return 'next';
      }
      case 'idx': {
        need(3);
        const color = wireOf(a[1]);
        const t = this.type(a[2]);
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
      default:
        return fail(name.startsWith('x') ? `The vector instruction ${name} is not simulated here yet` : `${name} is not an instruction${['bkl', 'btl', 'btlc', 'ugpf', 'uiss', 'nmd'].includes(name) ? ' that is simulated here yet' : ''}`);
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
    if (this.error) map[signalKey({ type: 'virtual', name: ERROR })] = this.error.line;
    return map;
  }
}
