/** Which version of the app this is, and which bridge mod it was made for. Both are written in at build time. */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
export const WANTED_MOD: string = typeof __MOD_VERSION__ === 'string' ? __MOD_VERSION__ : '0.0.0';

/** Parses "1.2.3" (anything after a third number is ignored); undefined if it is not a version. */
export function parseVersion(text: string | undefined): [number, number, number] | undefined {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(text ?? '');
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : undefined;
}

/** Negative if `a` is older than `b`, positive if newer, 0 if equal; undefined if either is not a version. */
export function compareVersions(a: string | undefined, b: string | undefined): number | undefined {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return undefined;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/**
 * How the mod in the game compares with the one this app was made for. Between versions of the
 * same 0.x the messages only grow, so an older mod still works but lacks what came later; a newer
 * one may say things this app does not know.
 */
export function checkMod(installed: string | undefined, wanted = WANTED_MOD): 'ok' | 'older' | 'newer' | 'unknown' {
  const order = compareVersions(installed, wanted);
  return order === undefined ? 'unknown' : order === 0 ? 'ok' : order < 0 ? 'older' : 'newer';
}
