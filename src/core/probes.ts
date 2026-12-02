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

/** The colours traces take, one after the other. */
export const TRACE_COLORS = ['#38bdf8', '#fbbf24', '#f472b6', '#34d399', '#a78bfa', '#fb7185', '#22d3ee', '#facc15'];

/**
 * The colour of a probe's `index`-th trace (a probe of a whole pin has one per signal). The first is
 * the probe's own colour, whatever it is, so that the circle on the board and the line in the logic
 * analyzer match; the others follow in the palette.
 */
export function traceColor(probe: Pick<Probe, 'color'>, index: number): string {
  if (index === 0) return probe.color;
  return TRACE_COLORS[(Math.max(0, TRACE_COLORS.indexOf(probe.color)) + index) % TRACE_COLORS.length];
}

/** The probe with a trace renamed; an empty name goes back to the signal's own. */
export function rename(probe: Probe, channel: string, name: string): Probe {
  const names = { ...probe.names };
  if (name.trim()) names[channel] = name.trim();
  else delete names[channel];
  return { ...probe, names: Object.keys(names).length ? names : undefined };
}

/** What the pointer is on in the test bench: a pin a case injects into, or something it checks. */
export interface BenchFocus {
  kind: 'stimulus' | 'check';
  entityId: number;
  connectorId: number;
  /** What is looked at: the pin's wire, the entity's own output, or a lamp. */
  mode: 'network' | 'output' | 'lamp';
  signals: SignalID[];
}

/** The colour that stands for each kind, as in the test bench. */
export const FOCUS_COLORS = { stimulus: '#fbbf24', check: '#38bdf8' };

/** A trace of the logic analyzer: its probe, and the one signal it plots, if it is a trace of one. */
export interface Trace {
  id: string;
  probe: Probe;
  signal?: SignalID;
}

const ANY = new Set(['signal-each', 'signal-anything', 'signal-everything']);

/**
 * The traces that show what a test item injects or checks: those reading the same value (the same
 * wire network, the same entity's output or lamp). Where there is none, those of the same entity
 * and signal.
 */
export function tracesOf(focus: BenchFocus, traces: Trace[], networkOf: (entityId: number, connectorId: number) => unknown): Set<string> {
  const wanted = new Set(focus.signals.map(signalKey));
  const anySignal = focus.signals.some((s) => ANY.has(s.name));
  const carries = (t: Trace) => !t.signal || anySignal || wanted.has(signalKey(t.signal));
  const net = networkOf(focus.entityId, focus.connectorId);
  const same = traces.filter(({ probe: p, ...t }) => {
    const here = p.entityId === focus.entityId;
    if (focus.mode === 'lamp') return here && p.mode === 'status';
    if (p.mode !== focus.mode || !carries({ probe: p, ...t })) return false;
    if (focus.mode === 'output') return here;
    return (here && p.connectorId === focus.connectorId) || (net !== undefined && networkOf(p.entityId, p.connectorId) === net);
  });
  const found = same.length ? same : traces.filter((t) => focus.mode !== 'lamp' && t.probe.entityId === focus.entityId && t.probe.mode !== 'status' && carries(t));
  return new Set(found.map((t) => t.id));
}
