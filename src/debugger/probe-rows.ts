import { SimulationWorld, WorldSnapshot } from '../core/engine/simulation-world.js';
import { SignalID, SignalMap, compareSignalKeys, getSignal, parseSignalKey, signalKey } from '../core/types/signal.js';
import type { Probe } from '../core/probes.js';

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
 * carried during `snapshots`, in the game's signal order, and one empty row while it carried none.
 */
export function probeRows(world: SimulationWorld, probes: Probe[], snapshots: readonly WorldSnapshot[]): ProbeRow[] {
  return probes.flatMap((probe) => {
    if (probe.mode === 'status') return [{ id: probe.id, probe, index: 0, hidden: 0 }];
    if (probe.signal) return [{ id: probe.id, probe, signal: probe.signal, index: 0, hidden: 0 }];
    const seen = new Set<string>();
    for (const s of snapshots) for (const key in probeSignals(world, probe, s)) seen.add(key);
    if (!seen.size) return [{ id: probe.id, probe, index: 0, hidden: 0 }];
    const keys = Array.from(seen).sort(compareSignalKeys);
    const shown = keys.slice(0, PIN_ROW_LIMIT);
    return shown.map((key, index) => {
      const signal = parseSignalKey(key);
      return { id: `${probe.id}:${signalKey(signal)}`, probe, signal, index, hidden: index === shown.length - 1 ? keys.length - shown.length : 0 };
    });
  });
}
