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
  /** Heights given to its traces, by channel; the others share the analyzer's height. */
  heights?: Record<string, number>;
  /** The probe it was made from or traces a signal of: its trace goes below that one's. */
  under?: string;
}

/** The trace of a probe a name belongs to: one signal, or the status a status probe plots. */
export const channelOf = (signal?: SignalID): string => (signal ? signalKey(signal) : 'status');

/** The colours traces take, one after the other. */
export const TRACE_COLORS = ['#38bdf8', '#fbbf24', '#f472b6', '#34d399', '#a78bfa', '#f4f4f5', '#fb923c', '#a3e635', '#818cf8', '#fb7185', '#22d3ee', '#facc15'];

/**
 * The colour of a probe's `index`-th trace (a probe of a whole pin has one per signal). The first is
 * the probe's own colour, whatever it is, so that the circle on the board and the line in the logic
 * analyzer match; the others follow in the palette.
 */
export function traceColor(probe: Pick<Probe, 'color'>, index: number): string {
  if (index === 0) return probe.color;
  return TRACE_COLORS[(Math.max(0, TRACE_COLORS.indexOf(probe.color)) + index) % TRACE_COLORS.length];
}

/** The palette colour used least among `used`; of those, the first in the palette. */
export function freeColor(used: Iterable<string>): string {
  const times = new Map<string, number>(TRACE_COLORS.map((c) => [c, 0]));
  for (const c of used) if (times.has(c)) times.set(c, times.get(c)! + 1);
  return TRACE_COLORS.reduce((best, c) => (times.get(c)! < times.get(best)! ? c : best));
}

/**
 * One colour for each trace shown. A probe's first trace has the probe's own colour; the further
 * traces of a pin keep clear of every colour already taken, as long as the palette lasts.
 */
export function rowColors(traces: { id?: string; probe: Pick<Probe, 'color'>; index: number }[], had?: ReadonlyMap<string, string>): string[] {
  const kept = (t: { id?: string }) => (t.id === undefined ? undefined : had?.get(t.id));
  // a trace shown before keeps its colour, whatever appeared around it
  const used = traces.flatMap((t) => (t.index === 0 ? [t.probe.color] : kept(t) ?? []));
  return traces.map((t) => {
    if (t.index === 0) return t.probe.color;
    const same = kept(t);
    if (same) return same;
    const usual = traceColor(t.probe, t.index);
    const color = used.includes(usual) ? freeColor(used) : usual;
    used.push(color);
    return color;
  });
}

/** The probe with a trace given a height; undefined goes back to sharing the analyzer's. */
export function resize(probe: Probe, channel: string, height: number | undefined): Probe {
  const heights = { ...probe.heights };
  if (height === undefined) delete heights[channel];
  else heights[channel] = Math.round(height);
  return { ...probe, heights: Object.keys(heights).length ? heights : undefined };
}

/**
 * Adds a probe to the list: after `source` and below its trace, when it was made from one or it
 * traces a signal of a pin watched whole.
 */
export function insertProbe(probes: Probe[], added: Probe, source?: string): Probe[] {
  const from =
    source ??
    (added.signal && probes.find((p) => !p.signal && p.mode === added.mode && p.mode !== 'status' && p.entityId === added.entityId && p.connectorId === added.connectorId)?.id);
  let at = from ? probes.findIndex((p) => p.id === from) : -1;
  if (at < 0) return [...probes, added];
  while (probes[at + 1]?.under === from) at++;
  return [...probes.slice(0, at + 1), { ...added, under: from as string }, ...probes.slice(at + 1)];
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
