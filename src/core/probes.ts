import { SignalID, signalKey } from './types/signal.js';
import type { Comparator } from './math/conditions.js';

/** Something the logic analyzer plots. Saved with the board; not exported to Factorio. */
export interface Probe {
  id: string;
  entityId: number;
  connectorId: number;
  /** Unset: the whole pin, every signal it carries. */
  signal?: SignalID;
  /**
   * 'network': value on the wire network at that connector; 'output': the entity's own output;
   * 'status': a state of the entity that follows the circuit (lit, enabled...), with connectorId 0.
   */
  mode: 'network' | 'output' | 'status';
  /** For mode 'status': which state (BaseEntity.statusAspects). */
  status?: string;
  color: string;
  breakpoint?: { enabled: boolean; comparator: Comparator; value: number };
  /** Names given to its traces, by channel (see `channelOf`): shown instead of the signal's. */
  names?: Record<string, string>;
}

/** The trace of a probe a name belongs to: one signal, or the status a status probe plots. */
export const channelOf = (signal?: SignalID): string => (signal ? signalKey(signal) : 'status');

/** The probe with a trace renamed; an empty name goes back to the signal's own. */
export function rename(probe: Probe, channel: string, name: string): Probe {
  const names = { ...probe.names };
  if (name.trim()) names[channel] = name.trim();
  else delete names[channel];
  return { ...probe, names: Object.keys(names).length ? names : undefined };
}
