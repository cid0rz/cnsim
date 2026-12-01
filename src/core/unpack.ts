/**
 * Limits for blueprint strings and share links, which come from other people. A short text can unpack
 * into gigabytes, or into more parts than the page can draw, and take the tab down with it. The
 * limits are far above any real board: the 1400 entities of the largest showcase are 0.3 MB. At
 * 100,000 entities a board still opens in a few seconds.
 */
import { Inflate } from 'pako';

/** The most a blueprint or a shared board may hold once unpacked, in bytes. */
export const MAX_UNPACKED = 32 * 1024 * 1024;
export const MAX_ENTITIES = 100_000;
export const MAX_WIRES = 300_000;

export class TooLargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TooLargeError';
  }
}

export const tooManyBytes = (what: string, limit = MAX_UNPACKED) =>
  new TooLargeError(`This ${what} holds more than ${Math.round(limit / 1048576)} MB, which is more than CNSim opens.`);

/** Throws if a blueprint (or a saved board, which is one with more in it) has too many parts. */
export function checkParts(blueprint: unknown, what: string): void {
  const { entities, wires } = (blueprint ?? {}) as { entities?: unknown; wires?: unknown };
  for (const [list, most, name] of [[entities, MAX_ENTITIES, 'entities'], [wires, MAX_WIRES, 'wires']] as const) {
    if (Array.isArray(list) && list.length > most) {
      throw new TooLargeError(`This ${what} has ${list.length.toLocaleString('en-US')} ${name}; CNSim opens at most ${most.toLocaleString('en-US')}.`);
    }
  }
}

/** Inflates zlib data, giving up as soon as it holds more than `limit` bytes. */
export function unpack(bytes: Uint8Array, what: string, limit = MAX_UNPACKED): Uint8Array {
  const inflator = new Inflate();
  const chunks: Uint8Array[] = [];
  let size = 0;
  // called for every 64 kB as they come out, so nothing much larger than the limit is ever held
  inflator.onData = (chunk) => {
    size += chunk.length;
    if (size > limit) throw tooManyBytes(what, limit);
    chunks.push(chunk);
  };
  inflator.push(bytes, true);
  if (inflator.err) throw new Error(inflator.msg || `This ${what} is damaged.`);
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}
