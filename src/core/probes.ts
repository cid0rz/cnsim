import type { SignalID } from './types/signal.js';
import type { Comparator } from './math/conditions.js';

/** Something the logic analyzer plots. Saved with the board; not exported to Factorio. */
export interface Probe {
  id: string;
  entityId: number;
  connectorId: number;
  /** Unset: the whole pin, every signal it carries. */
  signal?: SignalID;
  /** 'network': value on the wire network at that connector; 'output': the entity's own output. */
  mode: 'network' | 'output';
  color: string;
  breakpoint?: { enabled: boolean; comparator: Comparator; value: number };
}
