/**
 * Factorio signal identifiers and signal maps.
 *
 * A SignalMap only ever stores non-zero int32 counts: in Factorio a signal with
 * count 0 is simply absent from the network.
 */

import { SIGNAL_ORDER } from './game-data.js';

export type SignalType =
  | 'item'
  | 'fluid'
  | 'virtual'
  | 'entity'
  | 'recipe'
  | 'space-location'
  | 'asteroid-chunk'
  | 'quality';

/** The order in which the game sorts signals of different types. */
export const SIGNAL_TYPE_ORDER: SignalType[] = [
  'item',
  'fluid',
  'virtual',
  'recipe',
  'entity',
  'space-location',
  'quality',
  'asteroid-chunk'
];

export interface SignalID {
  type: SignalType;
  name: string;
  /** Quality name; undefined means "normal". */
  quality?: string;
}

export const SIGNAL_EACH: SignalID = { type: 'virtual', name: 'signal-each' };
export const SIGNAL_ANYTHING: SignalID = { type: 'virtual', name: 'signal-anything' };
export const SIGNAL_EVERYTHING: SignalID = { type: 'virtual', name: 'signal-everything' };

export function isEach(s?: SignalID): boolean {
  return !!s && s.type === 'virtual' && s.name === 'signal-each';
}
export function isAnything(s?: SignalID): boolean {
  return !!s && s.type === 'virtual' && s.name === 'signal-anything';
}
export function isEverything(s?: SignalID): boolean {
  return !!s && s.type === 'virtual' && s.name === 'signal-everything';
}
export function isSpecialSignal(s?: SignalID): boolean {
  return isEach(s) || isAnything(s) || isEverything(s);
}

/** Normalises a signal coming from a blueprint / user input (type defaults to item, quality normal dropped). */
export function normalizeSignal(raw: any): SignalID | undefined {
  if (!raw || typeof raw.name !== 'string' || raw.name === '') return undefined;
  const type: SignalType = (raw.type as SignalType) || 'item';
  const quality = raw.quality && raw.quality !== 'normal' ? String(raw.quality) : undefined;
  return quality ? { type, name: raw.name, quality } : { type, name: raw.name };
}

export function signalKey(signal: SignalID): string {
  const q = signal.quality && signal.quality !== 'normal' ? `:${signal.quality}` : '';
  return `${signal.type}:${signal.name}${q}`;
}

export function parseSignalKey(key: string): SignalID {
  const parts = key.split(':');
  const id: SignalID = { type: parts[0] as SignalType, name: parts[1] };
  if (parts[2]) id.quality = parts[2];
  return id;
}

export function sameSignal(a?: SignalID, b?: SignalID): boolean {
  if (!a || !b) return a === b;
  return signalKey(a) === signalKey(b);
}

export type SignalMap = Record<string, number>;

export function createSignalMap(): SignalMap {
  return {};
}

export function getSignal(map: SignalMap, signal: SignalID): number {
  return map[signalKey(signal)] ?? 0;
}

export function setSignal(map: SignalMap, signal: SignalID, count: number): void {
  setKey(map, signalKey(signal), count);
}

export function setKey(map: SignalMap, key: string, count: number): void {
  const c = count | 0;
  if (c === 0) delete map[key];
  else map[key] = c;
}

/** Adds `delta` to a signal with int32 wrap-around. */
export function addKey(map: SignalMap, key: string, delta: number): void {
  setKey(map, key, ((map[key] ?? 0) + (delta | 0)) | 0);
}

export function addSignals(target: SignalMap, source: SignalMap): void {
  for (const key in source) addKey(target, key, source[key]);
}

export function mergeSignals(...maps: (SignalMap | undefined)[]): SignalMap {
  const out: SignalMap = {};
  for (const m of maps) if (m) addSignals(out, m);
  return out;
}

export function cloneSignalMap(source: SignalMap): SignalMap {
  return { ...source };
}

export function signalMapsEqual(a: SignalMap, b: SignalMap): boolean {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) if (a[k] !== b[k]) return false;
  return true;
}

const SIGNAL_RANK = new Map(SIGNAL_ORDER.map((key, i) => [key, i]));
const QUALITY_ORDER = ['', 'uncommon', 'rare', 'epic', 'legendary'];

/**
 * The game's signal ordering (selector ties, which signal "Anything" picks): by type, then by the
 * prototype's place in the game's menus. Signals the base game does not know come after the known
 * ones of their type, by name.
 */
export function compareSignalKeys(a: string, b: string): number {
  const [typeA, nameA, qualityA = ''] = a.split(':');
  const [typeB, nameB, qualityB = ''] = b.split(':');
  const type = SIGNAL_TYPE_ORDER.indexOf(typeA as SignalType) - SIGNAL_TYPE_ORDER.indexOf(typeB as SignalType);
  if (type !== 0) return type;
  if (nameA !== nameB) {
    const rank = (SIGNAL_RANK.get(`${typeA}:${nameA}`) ?? Infinity) - (SIGNAL_RANK.get(`${typeB}:${nameB}`) ?? Infinity);
    // two unknown names give NaN (Infinity - Infinity)
    return rank || (nameA < nameB ? -1 : 1);
  }
  return QUALITY_ORDER.indexOf(qualityA) - QUALITY_ORDER.indexOf(qualityB);
}

export function sortedKeys(map: SignalMap): string[] {
  return Object.keys(map).sort(compareSignalKeys);
}

export function signalMapEntries(map: SignalMap): { key: string; signal: SignalID; count: number }[] {
  return sortedKeys(map).map((key) => ({ key, signal: parseSignalKey(key), count: map[key] }));
}
