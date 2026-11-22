/**
 * Factorio 32-bit signed integer arithmetic.
 * Values are clamped to [-2^31, 2^31 - 1] and wrap on overflow.
 * Division/modulo by zero safely returns 0, matching Factorio engine behavior.
 */

export const INT32_MIN = -2147483648;
export const INT32_MAX = 2147483647;

export function toInt32(n: number): number {
  return n | 0;
}

export function addInt32(a: number, b: number): number {
  return ((a | 0) + (b | 0)) | 0;
}

export function subInt32(a: number, b: number): number {
  return ((a | 0) - (b | 0)) | 0;
}

export function mulInt32(a: number, b: number): number {
  return Math.imul(a | 0, b | 0);
}

export function divInt32(a: number, b: number): number {
  const iB = b | 0;
  if (iB === 0) return 0;
  const iA = a | 0;
  // Handle edge case: INT32_MIN / -1 overflows to INT32_MIN
  if (iA === INT32_MIN && iB === -1) {
    return INT32_MIN;
  }
  return (iA / iB) | 0;
}

export function modInt32(a: number, b: number): number {
  const iB = b | 0;
  if (iB === 0) return 0;
  return ((a | 0) % iB) | 0;
}

export function powInt32(base: number, exp: number): number {
  const e = exp | 0;
  if (e < 0) return 0;
  if (e === 0) return 1;
  let b = base | 0;
  let res = 1;
  let power = e;
  while (power > 0) {
    if ((power & 1) === 1) {
      res = Math.imul(res, b);
    }
    b = Math.imul(b, b);
    power >>>= 1;
  }
  return res | 0;
}

export function andInt32(a: number, b: number): number {
  return ((a | 0) & (b | 0)) | 0;
}

export function orInt32(a: number, b: number): number {
  return ((a | 0) | (b | 0)) | 0;
}

export function xorInt32(a: number, b: number): number {
  return ((a | 0) ^ (b | 0)) | 0;
}

export function shlInt32(a: number, b: number): number {
  // Factorio masks shift amount by 31
  return ((a | 0) << ((b | 0) & 31)) | 0;
}

export function shrInt32(a: number, b: number): number {
  // Arithmetic shift right
  return ((a | 0) >> ((b | 0) & 31)) | 0;
}

export type ArithmeticOp = '+' | '-' | '*' | '/' | '%' | '^' | '<<' | '>>' | 'AND' | 'OR' | 'XOR';

export function evaluateArithmetic(a: number, op: ArithmeticOp, b: number): number {
  switch (op) {
    case '+': return addInt32(a, b);
    case '-': return subInt32(a, b);
    case '*': return mulInt32(a, b);
    case '/': return divInt32(a, b);
    case '%': return modInt32(a, b);
    case '^': return powInt32(a, b);
    case '<<': return shlInt32(a, b);
    case '>>': return shrInt32(a, b);
    case 'AND': return andInt32(a, b);
    case 'OR': return orInt32(a, b);
    case 'XOR': return xorInt32(a, b);
    default: return 0;
  }
}

export const ARITHMETIC_OPS: ArithmeticOp[] = ['*', '/', '+', '-', '%', '^', '<<', '>>', 'AND', 'OR', 'XOR'];

export function normalizeArithmeticOp(raw: any): ArithmeticOp {
  if (ARITHMETIC_OPS.includes(raw)) return raw;
  switch (raw) {
    case '&':
      return 'AND';
    case '|':
      return 'OR';
    case 'xor':
      return 'XOR';
    case 'and':
      return 'AND';
    case 'or':
      return 'OR';
    default:
      return '*'; // Factorio default operation
  }
}
