/**
 * fCPU programs: the assembly text a player writes, as the mod's readme describes it, turned into
 * lines the processor runs. Every line of the text keeps its number (comments, blank lines and
 * labels included), because jump addresses and `ipt` count them.
 */
import { SignalID } from '../../core/types/signal.js';

export type Operand =
  | { k: 'num'; v: number }
  /** A signal with a value, or only a type when `v` is undefined. */
  | { k: 'sig'; sig: SignalID; v?: number }
  | { k: 'str'; s: string }
  | { k: 'reg'; n: number; ind: boolean }
  | { k: 'var'; n: number; ind: boolean }
  | { k: 'ro'; name: 'ipt' | 'clk' | 'cnr' | 'cng' | 'cnl' | 'sp' | 'bp' | 'cnm1' | 'cnm2' | 'cnm3' | 'cnm4' }
  /** `bare` is the word `out` alone: every output, for `clr out` and the vector instructions. */
  | { k: 'out'; n: number; ind: boolean; bare?: boolean }
  | { k: 'wire'; color: 'red' | 'green' | 'input'; n?: number; ind: boolean }
  /** `n` 0 is the word `mem` alone: every channel, for `clr mem`. */
  | { k: 'mem'; n: number; cell?: number; ind: boolean }
  | { k: 'lgn'; n?: number; ind: boolean }
  | { k: 'label'; name: string };

export type Line = { type: 'nop' } | { type: 'label'; name: string } | { type: 'op'; name: string; args: Operand[] };

export interface Program {
  lines: Line[];
  labels: Map<string, number>;
  /** Lines that could not be read: line number → what is wrong. The program does not run while there are any. */
  errors: Map<number, string>;
}

/** The most lines a program may have. */
export const MAX_LINES = 256;

/** Splits a line into words, dropping the comment (`;` or `#` to the end of the line). */
export function tokenize(text: string): string[] {
  const cut = text.replace(';', '#');
  const at = cut.indexOf('#');
  const code = at >= 0 ? cut.slice(0, at) : cut;
  return code.match(/'[^']*'|\S+/g) ?? [];
}

const TYPE_NAMES: Record<string, SignalID['type']> = { item: 'item', fluid: 'fluid', 'virtual-signal': 'virtual', virtual: 'virtual', recipe: 'recipe' as any, quality: 'quality' as any };

/** "123[item=copper-ore]", "[item=iron-plate,quality=rare]" or "-4[virtual-signal=signal-A]". */
export function parseSignal(token: string): { sig: SignalID; v?: number } | undefined {
  const m = /^(-?[\d.]*)\[([\w-]+)=([\w\-:]+)(?:,quality=([\w-]+))?\]$/.exec(token);
  if (!m) return undefined;
  const type = TYPE_NAMES[m[2]];
  if (!type) throw new Error(`The type “${m[2]}” is not supported`);
  const sig: SignalID = { type, name: m[3] };
  if (m[4] && m[4] !== 'normal') sig.quality = m[4];
  return { sig, v: m[1] === '' ? undefined : Number(m[1]) };
}

const num = (s: string | undefined) => (s === undefined || s === '' ? undefined : Number(s));

/** One word as an operand. Throws a sentence when it is none. */
export function parseOperand(token: string): Operand {
  if (/^-?\d+(\.\d+)?$/.test(token)) return { k: 'num', v: Number(token) };
  if (token.startsWith("'")) return { k: 'str', s: token.replace(/'/g, '') };
  if (token.startsWith(':')) return { k: 'label', name: token.slice(1) };
  if (/^-?[\d.]*\[(item|fluid|virtual-signal|virtual|recipe|quality)=/.test(token)) {
    const s = parseSignal(token);
    if (s) return { k: 'sig', sig: s.sig, v: s.v };
    throw new Error(`“${token}” is not a signal`);
  }
  const t = token.toLowerCase();
  let m: RegExpExecArray | null;
  if ((m = /^(?:reg|r)(@?)(\d+)$/.exec(t))) return { k: 'reg', n: Number(m[2]), ind: m[1] === '@' };
  if ((m = /^(?:var|v)(@?)(\d+)$/.exec(t))) return { k: 'var', n: Number(m[2]), ind: m[1] === '@' };
  if (/^(ipt|clk|cnr|cng|cnl|sp|bp|cnm[1-4])$/.test(t)) return { k: 'ro', name: t as 'ipt' };
  if ((m = /^out(@?)(\d*)$/.exec(t))) return { k: 'out', n: m[2] === '' ? 1 : Number(m[2]), ind: m[1] === '@', ...(t === 'out' ? { bare: true } : {}) };
  if (t === 'mem') return { k: 'mem', n: 0, ind: false };
  if ((m = /^(red|green|input)(@?)(\d*)$/.exec(t))) return { k: 'wire', color: m[1] as 'red', n: num(m[3]), ind: m[2] === '@' };
  if ((m = /^(?:mem|m)(\d)(?:\[(\d+)\]|(@)(\d+))?$/.exec(t))) return { k: 'mem', n: Number(m[1]), cell: num(m[2] ?? m[4]), ind: m[3] === '@' };
  if ((m = /^(?:lgn|logi|lnc)(?:\[(\d+)\]|(@)(\d+))?$/.exec(t))) return { k: 'lgn', n: num(m[1] ?? m[3]), ind: m[2] === '@' };
  throw new Error(`“${token}” is not a value, a register or a label`);
}

/** Reads a program. Mistakes are collected per line, not thrown, so that the editor can show them all. */
export function parseProgram(text: string): Program {
  const rows = text.split(/\r?\n/);
  const lines: Line[] = [];
  const labels = new Map<string, number>();
  const errors = new Map<number, string>();
  if (rows.length > MAX_LINES) errors.set(MAX_LINES + 1, `A program may have ${MAX_LINES} lines; this one has ${rows.length}`);
  rows.slice(0, MAX_LINES).forEach((row, i) => {
    const line = i + 1;
    const words = tokenize(row);
    if (!words.length) return void lines.push({ type: 'nop' });
    if (words[0].startsWith(':')) {
      // words after a label's name are taken as a remark: the author's own programs have one
      const name = words[0].slice(1);
      if (!name) errors.set(line, 'A label needs a name');
      else if (labels.has(name)) errors.set(line, `The label :${name} is already on line ${labels.get(name)}`);
      else labels.set(name, line);
      return void lines.push({ type: 'label', name });
    }
    try {
      lines.push({ type: 'op', name: words[0].toLowerCase(), args: words.slice(1).map(parseOperand) });
    } catch (e) {
      errors.set(line, (e as Error).message);
      lines.push({ type: 'nop' });
    }
  });
  for (const [i, l] of lines.entries()) {
    if (l.type !== 'op') continue;
    for (const a of l.args) if (a.k === 'label' && !labels.has(a.name)) errors.set(i + 1, `There is no label :${a.name}`);
  }
  return { lines, labels, errors };
}
