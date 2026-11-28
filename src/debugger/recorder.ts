import { SimulationWorld, WorldSnapshot } from '../core/engine/simulation-world.js';
import { SignalMap, compareSignalKeys, parseSignalKey, signalKey } from '../core/types/signal.js';
import { signalDisplay } from '../core/types/signal-catalog.js';
import type { Probe } from '../renderer/circuit-canvas.js';
import { probeSignals } from './probe-rows.js';

/** Longest recording, about 28 minutes at 60 ticks per second. */
export const RECORDING_LIMIT = 100_000;

const columnId = (p: Probe) => `${p.mode}:${p.entityId}.${p.connectorId}`;

const escape = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

/**
 * What the probes show, kept tick by tick as it happens: it does not depend on the simulator's
 * history, and later edits or rewinds do not change what was already written down.
 */
export class Recording {
  private rows: { tick: number; values: Map<string, SignalMap> }[] = [];
  private probes = new Map<string, Probe>();

  constructor(private limit = RECORDING_LIMIT) {}

  get length(): number {
    return this.rows.length;
  }
  get full(): boolean {
    return this.rows.length >= this.limit;
  }

  /** Records one tick. Seeing the same tick again (an edit while paused) replaces it. */
  add(world: SimulationWorld, probes: Probe[], snapshot: WorldSnapshot): void {
    if (this.rows[this.rows.length - 1]?.tick === snapshot.tick) this.rows.pop();
    else if (this.full) return;
    const values = new Map<string, SignalMap>();
    for (const p of probes) {
      this.probes.set(p.id, p);
      values.set(p.id, { ...probeSignals(world, p, snapshot) });
    }
    this.rows.push({ tick: snapshot.tick, values });
  }

  /**
   * A column for every probed signal, and for a whole pin one for every signal it carried. Cells
   * are empty for ticks recorded while the probe did not exist.
   */
  toCsv(): string {
    const columns: { probe: Probe; key: string }[] = [];
    const seen = new Set<string>();
    const add = (probe: Probe, key: string) => {
      const id = `${columnId(probe)}/${key}`;
      if (seen.has(id)) return;
      seen.add(id);
      columns.push({ probe, key });
    };
    for (const probe of this.probes.values()) {
      if (probe.signal) add(probe, signalKey(probe.signal));
      else {
        const keys = new Set<string>();
        for (const row of this.rows) for (const key in row.values.get(probe.id)) keys.add(key);
        for (const key of Array.from(keys).sort(compareSignalKeys)) add(probe, key);
      }
    }
    const header = [
      'tick',
      ...columns.map(({ probe: p, key }) => `${signalDisplay(parseSignalKey(key)).label} [${p.mode === 'output' ? 'out' : 'net'} #${p.entityId}.${p.connectorId}]`)
    ];
    const lines = this.rows.map((row) => [
      row.tick,
      ...columns.map(({ probe, key }) => {
        // another probe of the same place may cover the ticks this one missed
        for (const p of this.probes.values()) {
          if (columnId(p) !== columnId(probe) || (p.signal && signalKey(p.signal) !== key)) continue;
          const values = row.values.get(p.id);
          if (values) return values[key] ?? 0;
        }
        return '';
      })
    ]);
    return [header, ...lines].map((r) => r.map(escape).join(',')).join('\n');
  }
}
