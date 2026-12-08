/**
 * Asks GitHub for the newest release of the app. It only ever happens when the user asks, or when
 * they chose to have it done when the app opens: it is the one place the app goes to the internet
 * by itself. Nothing is downloaded or installed; the user is told, and gets a link.
 */
import type { Store } from './board-store.js';
import { compareVersions } from './version.js';

export const RELEASES_API = 'https://api.github.com/repos/cid0rz/cnsim/releases/latest';
export const RELEASES_PAGE = 'https://github.com/cid0rz/cnsim/releases';
export const UPDATES_KEY = 'cnsim.updates.v1';
/** A check made by itself happens at most this often. */
export const AUTO_EVERY_MS = 24 * 60 * 60 * 1000;

export interface UpdateSettings {
  /** Check by itself when the app opens. Off until the user turns it on. */
  auto: boolean;
  lastCheck?: number;
  /** The newest version found by the last check. */
  latest?: string;
  latestUrl?: string;
}

export type UpdateResult =
  | { state: 'newer'; latest: string; url: string }
  | { state: 'current'; latest: string; url: string }
  /** A development copy has no version to compare. */
  | { state: 'unknown'; latest: string; url: string };

export function readUpdateSettings(store: Store): UpdateSettings {
  try {
    const s = JSON.parse(store.getItem(UPDATES_KEY) ?? 'null');
    if (s && typeof s === 'object') return { auto: s.auto === true, lastCheck: Number.isFinite(s.lastCheck) ? s.lastCheck : undefined, latest: typeof s.latest === 'string' ? s.latest : undefined, latestUrl: typeof s.latestUrl === 'string' ? s.latestUrl : undefined };
  } catch {
    /* unreadable: as if never set */
  }
  return { auto: false };
}

export function writeUpdateSettings(store: Store, settings: UpdateSettings): void {
  try {
    store.setItem(UPDATES_KEY, JSON.stringify(settings));
  } catch {
    /* blocked storage: the choice lasts until the page is closed */
  }
}

/** Whether a check should be made by itself now. */
export const autoCheckDue = (s: UpdateSettings, now: number): boolean => s.auto && (s.lastCheck === undefined || now - s.lastCheck >= AUTO_EVERY_MS);

/** What the newest release means for this copy. */
export function compareRelease(current: string, tag: string, url: string): UpdateResult {
  const latest = tag.replace(/^v/i, '');
  const order = compareVersions(current, latest);
  if (order === undefined) return { state: 'unknown', latest, url };
  return { state: order < 0 ? 'newer' : 'current', latest, url };
}

/** Asks GitHub. Throws an error to show the user when it cannot be found out. */
export async function checkForUpdate(current: string, fetcher: typeof fetch = fetch): Promise<UpdateResult> {
  let response: Response;
  try {
    response = await fetcher(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
  } catch {
    throw new Error('GitHub could not be reached: are you offline?');
  }
  if (response.status === 403 || response.status === 429) throw new Error('GitHub asks to wait before checking again (too many checks from this address). Try later.');
  if (response.status === 404) throw new Error('GitHub has no release of CNSim yet.');
  if (!response.ok) throw new Error(`GitHub answered with an error (${response.status}). Try later.`);
  const release = await response.json().catch(() => null);
  if (!release || typeof release.tag_name !== 'string') throw new Error('GitHub answered with something unexpected.');
  return compareRelease(current, release.tag_name, typeof release.html_url === 'string' && release.html_url.startsWith('https://github.com/') ? release.html_url : RELEASES_PAGE);
}
