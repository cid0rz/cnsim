import { SimulationWorld, WorldSnapshot } from '../core/engine/simulation-world.js';
import { compareSignalKeys, parseSignalKey, signalKey } from '../core/types/signal.js';
import { signalDisplay } from '../core/types/signal-catalog.js';
import { Probe, channelOf } from '../core/probes.js';
import { probeSignals } from './probe-rows.js';

/** Longest recording, about 28 minutes at 60 ticks per second. */
export const RECORDING_LIMIT = 100_000;

const columnId = (p: Probe) => `${p.mode}:${p.entityId}.${p.connectorId}${p.status ? `.${p.status}` : ''}`;
/** The one column a status probe fills. */
const STATUS = channelOf();

const escape = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

/** What one probe showed at a tick: signals by key, or the single value of a status. */
type Values = Record<string, number | string>;

/**
 * What the probes show, kept tick by tick as it happens: it does not depend on the simulator's
 * history, and later edits or rewinds do not change what was already written down.
 */
export class Recording {
  private rows: { tick: number; values: Map<string, Values> }[] = [];
  private probes = new Map<string, Probe>();
  /** Headings of the status probes, noted while their entity is still there. */
  private statusNames = new Map<string, string>();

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
    const values = new Map<string, Values>();
    for (const p of probes) {
      this.probes.set(p.id, p);
      values.set(p.id, p.mode === 'status' ? this.status(world, p, snapshot) : { ...probeSignals(world, p, snapshot) });
    }
    this.rows.push({ tick: snapshot.tick, values });
  }

  private status(world: SimulationWorld, p: Probe, snapshot: WorldSnapshot): Values {
    const entity = world.getEntity(p.entityId);
    const aspect = entity?.statusAspects().find((a) => a.key === p.status);
    if (entity && (aspect || !this.statusNames.has(p.id))) this.statusNames.set(p.id, `${aspect?.label ?? p.status} [${entity.name} #${entity.id}]`);
    const now = world.sampleStatus(snapshot, p.entityId, p.status!);
    if (!now) return {};
    // 0 or 1 reads best as a number; a message or a colour as what is shown
    const worded = p.status === 'message' || (p.status === 'lit' && now.value === 1 && now.text !== 'on');
    return { [STATUS]: worded ? now.text : now.value };
  }

  /**
   * A column for every probed signal, and for a whole pin one for every signal it carried. Cells
   * are empty for ticks recorded while the probe did not exist. A column is headed by the name its
   * trace was given; `current` are the probes as they are now, so a late renaming counts.
   */
  toCsv(current: Probe[] = []): string {
    const columns: { probe: Probe; key: string }[] = [];
    const seen = new Set<string>();
    const add = (probe: Probe, key: string) => {
      const id = `${columnId(probe)}/${key}`;
      if (seen.has(id)) return;
      seen.add(id);
      columns.push({ probe, key });
    };
    for (const probe of this.probes.values()) {
      if (probe.mode === 'status') add(probe, STATUS);
      else if (probe.signal) add(probe, signalKey(probe.signal));
      else {
        const keys = new Set<string>();
        for (const row of this.rows) for (const key in row.values.get(probe.id)) keys.add(key);
        for (const key of Array.from(keys).sort(compareSignalKeys)) add(probe, key);
      }
    }
    const latest = Array.from(this.probes.values(), (p) => current.find((c) => c.id === p.id) ?? p);
    /** The name given to a column's trace, by its own probe or another one of the same place. */
    const given = (probe: Probe, key: string) => {
      const same = latest.filter((p) => columnId(p) === columnId(probe));
      return [...same.filter((p) => p.id === probe.id), ...same].map((p) => p.names?.[key]).find((n) => n !== undefined);
    };
    const taken = new Map<string, number>();
    const header = [
      'tick',
      ...columns.map(({ probe: p, key }) => {
        const name =
          given(p, key) ??
          (p.mode === 'status' ? this.statusNames.get(p.id) ?? `${p.status} [#${p.entityId}]` : `${signalDisplay(parseSignalKey(key)).label} [${p.mode === 'output' ? 'out' : 'net'} #${p.entityId}.${p.connectorId}]`);
        // two series cannot share a name
        const n = (taken.get(name) ?? 0) + 1;
        taken.set(name, n);
        return n > 1 ? `${name} (${n})` : name;
      })
    ];
    const lines = this.rows.map((row) => [
      row.tick,
      ...columns.map(({ probe, key }) => {
        // another probe of the same place may cover the ticks this one missed
        for (const p of this.probes.values()) {
          if (columnId(p) !== columnId(probe) || (p.signal && signalKey(p.signal) !== key)) continue;
          const values = row.values.get(p.id);
          if (values) return values[key] ?? (p.mode === 'status' ? '' : 0);
        }
        return '';
      })
    ]);
    return [header, ...lines].map((r) => r.map(escape).join(',')).join('\n');
  }
}
