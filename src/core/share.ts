import { deflate } from 'pako';
import { MAX_UNPACKED, TooLargeError, checkParts, tooManyBytes, unpack } from './unpack.js';

/** The board in a text, if it is one: opening it says what is wrong otherwise. */
function parsed(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}

/**
 * Compact, URL-safe encoding of a serialised board (deflate + base64url). A board too large to be
 * opened from a link gets none.
 */
export function encodeShare(json: string): string {
  const text = new TextEncoder().encode(json);
  if (text.length > MAX_UNPACKED) throw tooManyBytes('board');
  checkParts(parsed(json), 'board');
  const bytes = deflate(text, { level: 9 });
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeShare(code: string): string {
  const b64 = code.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const json = new TextDecoder().decode(unpack(bytes, 'link'));
  checkParts(parsed(json), 'link');
  return json;
}

export const SHARE_PREFIX = '#b=';

/** Extracts the shared board from a URL hash, or null. Throws TooLargeError for a link that holds too much. */
export function shareFromHash(hash: string): string | null {
  if (!hash.startsWith(SHARE_PREFIX)) return null;
  try {
    return decodeShare(hash.slice(SHARE_PREFIX.length));
  } catch (e) {
    if (e instanceof TooLargeError) throw e;
    return null;
  }
}

/** What to tell someone whose link was not opened. */
export const linkProblem = (e: unknown): string =>
  e instanceof TooLargeError ? `${e.message} It was not opened.` : 'The share link is damaged or incomplete, so it was not opened.';
