import { SimulationWorld, WorldSnapshot } from '../core/engine/simulation-world.js';
import { SignalID, SignalMap, compareSignalKeys, getSignal, parseSignalKey, signalKey } from '../core/types/signal.js';
import type { Probe } from '../core/probes.js';
import type { SeenSignals } from './seen.js';

/** Traces shown at once for one pin; a bus with more says how many are left out. */
export const PIN_ROW_LIMIT = 12;

/** One trace of the logic analyzer. */
export interface ProbeRow {
  id: string;
  probe: Probe;
  /** Unset for a status probe, and while a watched pin has carried nothing. */
  signal?: SignalID;
  /** Place of this row among the rows of its probe. */
  index: number;
  /** Signals of a watched pin that did not get a row of their own (set on its last row). */
  hidden: number;
}

/** Everything on the probed pin (or output) at one moment. */
export function probeSignals(world: SimulationWorld, p: Probe, s: WorldSnapshot): SignalMap {
  return p.mode === 'output' ? world.sampleOutput(s, p.entityId, p.connectorId) : world.sampleNetwork(s, p.entityId, p.connectorId);
}

export function sampleRow(world: SimulationWorld, row: ProbeRow, s: WorldSnapshot): number {
  const p = row.probe;
  if (p.mode === 'status') return world.sampleStatus(s, p.entityId, p.status!)?.value ?? 0;
  return row.signal ? getSignal(probeSignals(world, row.probe, s), row.signal) : 0;
}

/**
 * A status probe or a probe of one signal is one row. A probe of a whole pin gets a row for every signal the pin
 * carried, and one empty row while it carried none. With `seen` the rows stay once their signal has appeared, new
 * ones going last; without it they are the signals of `snapshots`, in the game's signal order. A probe placed
 * `under` another follows that one's row of the same signal.
 */
export function probeRows(world: SimulationWorld, probes: Probe[], snapshots: readonly WorldSnapshot[], seen?: SeenSignals): ProbeRow[] {
  seen?.keep((id) => probes.some((p) => p.id === id));
  const rows = probes.flatMap((probe): ProbeRow[] => {
    if (probe.mode === 'status') return [{ id: probe.id, probe, index: 0, hidden: 0 }];
    if (probe.signal) return [{ id: probe.id, probe, signal: probe.signal, index: 0, hidden: 0 }];
    let keys: string[];
    if (seen) keys = seen.update(probe.id, snapshots, (s) => probeSignals(world, probe, s));
    else {
      const found = new Set<string>();
      for (const s of snapshots) for (const key in probeSignals(world, probe, s)) found.add(key);
      keys = Array.from(found).sort(compareSignalKeys);
    }
    if (!keys.length) return [{ id: probe.id, probe, index: 0, hidden: 0 }];
    const shown = keys.slice(0, PIN_ROW_LIMIT);
    return shown.map((key, index) => {
      const signal = parseSignalKey(key);
      return { id: `${probe.id}:${signalKey(signal)}`, probe, signal, index, hidden: index === shown.length - 1 ? keys.length - shown.length : 0 };
    });
  });
  return placeUnder(rows);
}

/** Moves the rows of probes placed `under` another to just below the row they trace. */
function placeUnder(rows: ProbeRow[]): ProbeRow[] {
  const key = (r: ProbeRow) => (r.signal ? signalKey(r.signal) : '');
  const below = new Map<ProbeRow, ProbeRow[]>();
  const top = rows.filter((row) => {
    if (!row.probe.under) return true;
    const source = rows.filter((r) => r.probe.id === row.probe.under);
    // while the source has no row of this signal, after its last one
    const anchor = source.find((r) => key(r) === key(row)) ?? source[source.length - 1];
    if (!anchor || anchor.probe.id === row.probe.id) return true;
    below.set(anchor, [...(below.get(anchor) ?? []), row]);
    return false;
  });
  const placed: ProbeRow[] = [];
  const put = (row: ProbeRow) => {
    placed.push(row);
    below.get(row)?.forEach(put);
  };
  top.forEach(put);
  // two probes placed under each other (a damaged file) still show
  return placed.length === rows.length ? placed : [...placed, ...rows.filter((r) => !placed.includes(r))];
}

/**
 * The height of each trace: the one it was given, else an equal share of what is left of the `panel`
 * (`min` when the analyzer fits its traces).
 */
export function rowHeights(given: (number | undefined)[], panel: number | null, min: number, max: number): number[] {
  const free = given.filter((h) => h === undefined).length;
  const taken = given.reduce<number>((sum, h) => sum + (h === undefined ? 0 : Math.max(min, h)), 0);
  const share = panel === null || !free ? min : Math.min(max, Math.max(min, Math.floor((panel - taken) / free)));
  return given.map((h) => (h === undefined ? share : Math.max(min, h)));
}
