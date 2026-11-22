export type SignalType = 'item' | 'fluid' | 'virtual';

export interface SignalID {
  type: SignalType;
  name: string;
  quality?: string;
}

export const SIGNAL_EACH: SignalID = { type: 'virtual', name: 'signal-each' };
export const SIGNAL_ANYTHING: SignalID = { type: 'virtual', name: 'signal-anything' };
export const SIGNAL_EVERYTHING: SignalID = { type: 'virtual', name: 'signal-everything' };

export function isSpecialSignal(signal: SignalID): boolean {
  if (signal.type !== 'virtual') return false;
  return (
    signal.name === 'signal-each' ||
    signal.name === 'signal-anything' ||
    signal.name === 'signal-everything'
  );
}

export function signalKey(signal: SignalID): string {
  const q = signal.quality ? `:${signal.quality}` : '';
  return `${signal.type}:${signal.name}${q}`;
}

export function parseSignalKey(key: string): SignalID {
  const parts = key.split(':');
  return {
    type: parts[0] as SignalType,
    name: parts[1],
    quality: parts[2]
  };
}

export type SignalMap = Record<string, number>;

export function createSignalMap(): SignalMap {
  return {};
}

export function getSignal(map: SignalMap, signal: SignalID): number {
  return map[signalKey(signal)] ?? 0;
}

export function setSignal(map: SignalMap, signal: SignalID, count: number): void {
  const key = signalKey(signal);
  const intCount = count | 0;
  if (intCount === 0) {
    delete map[key];
  } else {
    map[key] = intCount;
  }
}

export function addSignals(target: SignalMap, source: SignalMap): void {
  for (const [key, count] of Object.entries(source)) {
    const current = target[key] ?? 0;
    const next = (current + count) | 0;
    if (next === 0) {
      delete target[key];
    } else {
      target[key] = next;
    }
  }
}

export function cloneSignalMap(source: SignalMap): SignalMap {
  return { ...source };
}

export function signalMapEntries(map: SignalMap): { signal: SignalID; count: number }[] {
  return Object.entries(map).map(([key, count]) => ({
    signal: parseSignalKey(key),
    count
  }));
}
