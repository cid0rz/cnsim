import { deflate, inflate } from 'pako';

/** Compact, URL-safe encoding of a serialised board (deflate + base64url). */
export function encodeShare(json: string): string {
  const bytes = deflate(new TextEncoder().encode(json), { level: 9 });
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeShare(code: string): string {
  const b64 = code.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(inflate(bytes));
}

export const SHARE_PREFIX = '#b=';

/** Extracts the shared board from a URL hash, or null. */
export function shareFromHash(hash: string): string | null {
  if (!hash.startsWith(SHARE_PREFIX)) return null;
  try {
    return decodeShare(hash.slice(SHARE_PREFIX.length));
  } catch {
    return null;
  }
}
