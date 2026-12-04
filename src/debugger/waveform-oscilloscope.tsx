import React, { useEffect, useRef, useState } from 'react';
import { SimulationWorld } from '../core/engine/simulation-world.js';
import { probeRows, rowHeights, sampleRow, ProbeRow } from './probe-rows.js';
import { SeenSignals } from './seen.js';
import { signalDisplay } from '../core/types/signal-catalog.js';
import { signalKey } from '../core/types/signal.js';
import { COMPARATORS, Comparator } from '../core/math/conditions.js';
import { prettyName } from '../renderer/circuit-canvas.js';
import { Probe, BenchFocus, FOCUS_COLORS, TRACE_COLORS, channelOf, rename, resize, insertProbe, tracesOf, rowColors } from '../core/probes.js';
import { downloadText } from '../ui/download.js';
import { SignalIcon, SignalPicker, NumberInput } from '../ui/components/SignalPicker.js';
import { Activity, ChevronDown, ChevronUp, Trash2, OctagonPause, Ruler, Circle, Square, MoveVertical, Pencil, ArrowLeftRight } from 'lucide-react';
import { Recording } from './recorder.js';
import { Span, SpanMemory, including } from './spans.js';

export { TRACE_COLORS };

interface Props {
  world: SimulationWorld;
  tick: number;
  probes: Probe[];
  setProbes: (p: Probe[]) => void;
  expanded: boolean;
  onToggle: () => void;
  onRewind: (tick: number) => void;
  /** The test item under the pointer: its traces are marked. */
  pointed?: BenchFocus | null;
  /** Filled with the colours of every probe's traces, for the board to draw its circles the same. */
  traceColors?: React.MutableRefObject<Map<string, string[]>>;
  /** A probe was clicked: show where it is on the board. */
  onShowProbe?: (probe: Probe) => void;
}

/** Smallest height of one trace, and the largest it grows to by itself with the panel. */
const MIN_ROW = 46;
const MAX_ROW = 400;
const MIN_HEIGHT = 92;
/** Room always left for the toolbar and the board above the analyzer. */
const KEEP_ABOVE = 220;
const HEIGHT_KEY = 'cnsim.analyzer.height';
const FLOW_KEY = 'cnsim.analyzer.flow';

/** Which visible sample (0 = the oldest) lies under a pointer `px` pixels from the left; with the newest on the left time runs right to left. */
export function sampleIndexAt(px: number, width: number, x0: number, step: number, flipped: boolean): number {
  return Math.floor(((flipped ? width - px : px) - x0) / step);
}
const WINDOWS = [60, 120, 300, 600, 1800];

function savedHeight(): number | null {
  try {
    const v = Number(localStorage.getItem(HEIGHT_KEY));
    return v >= MIN_HEIGHT ? v : null;
  } catch {
    return null;
  }
}

/** The height of the trace area, dragged by the analyzer's top edge. null: fit the traces. */
function useResizableHeight(body: React.RefObject<HTMLDivElement | null>) {
  const [height, setHeight] = useState(savedHeight);
  const start = useRef<{ y: number; height: number } | null>(null);
  const keep = (value: number | null) => {
    setHeight(value);
    try {
      if (value === null) localStorage.removeItem(HEIGHT_KEY);
      else localStorage.setItem(HEIGHT_KEY, String(value));
    } catch {
      /* storage unavailable: the size lasts until reload */
    }
  };
  const handle = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      start.current = { y: e.clientY, height: body.current?.offsetHeight ?? MIN_HEIGHT };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const s = start.current;
      if (!s) return;
      const max = Math.max(MIN_HEIGHT, window.innerHeight - KEEP_ABOVE);
      keep(Math.round(Math.min(max, Math.max(MIN_HEIGHT, s.height + s.y - e.clientY))));
    },
    onPointerUp: () => (start.current = null),
    onPointerCancel: () => (start.current = null),
    onDoubleClick: () => keep(null)
  };
  // a height saved on a larger window must still leave room for the board
  return { height: height === null ? null : Math.min(height, Math.max(MIN_HEIGHT, window.innerHeight - KEEP_ABOVE)), handle };
}

/** Records the probes tick by tick, from "Record" until "Stop". */
function useRecording(world: SimulationWorld, probes: Probe[]) {
  const [active, setActive] = useState<Recording | null>(null);
  const latest = useRef(probes);
  latest.current = probes;
  useEffect(() => {
    if (!active) return;
    world.onSample = (snapshot) => active.add(world, latest.current, snapshot);
    return () => {
      world.onSample = undefined;
    };
  }, [world, active]);
  // a recording only exists on this page: ask before closing or reloading it
  useEffect(() => {
    if (!active) return;
    const ask = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [active]);
  return {
    active,
    start: () => {
      const recording = new Recording();
      const history = world.getHistory();
      recording.add(world, probes, history[history.length - 1]); // the tick on screen now
      setActive(recording);
    },
    discard: () => setActive(null),
    save: () => {
      if (!active) return;
      downloadText('cnsim-recording.csv', active.toCsv(latest.current), 'text/csv');
      setActive(null);
    }
  };
}

/** The name of a trace; clicking it renames the trace, here and in recorded CSV files. */
const TraceName: React.FC<{ given?: string; own: string; onRename: (name: string) => void }> = ({ given, own, onRename }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  if (draft === null) {
    return (
      <button
        onClick={() => {
          cancelled.current = false;
          setDraft(given ?? '');
        }}
        title={`${given ? `${given} (${own})` : own} · click to rename`}
        className={`group flex-1 min-w-0 flex items-center gap-1 text-left ${given ? 'text-sky-200' : ''}`}
      >
        <span className="truncate">{given ?? own}</span>
        <Pencil className="w-2.5 h-2.5 shrink-0 text-zinc-600 opacity-0 group-hover:opacity-100" />
      </button>
    );
  }
  return (
    <input
      autoFocus
      value={draft}
      placeholder={own}
      aria-label={`Name of the trace ${own}`}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') cancelled.current = true;
        if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
      }}
      onBlur={() => {
        if (!cancelled.current) onRename(draft);
        setDraft(null);
      }}
      className="flex-1 min-w-0 bg-zinc-800 border border-zinc-600 rounded px-1 text-[11px] outline-none focus:border-amber-500"
    />
  );
};

export const WaveformOscilloscope: React.FC<Props> = ({ world, tick, probes, setProbes, expanded, onToggle, onRewind, pointed, traceColors, onShowProbe }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [windowTicks, setWindowTicks] = useState(120);
  /** Which side the newest values are on: the default scrolls to the left, `left` draws time right to left, so new values enter from the left. */
  const [flow, setFlow] = useState<'right' | 'left'>(() => {
    try {
      return localStorage.getItem(FLOW_KEY) === 'left' ? 'left' : 'right';
    } catch {
      return 'right';
    }
  });
  const flipped = flow === 'left';
  const chooseFlow = (next: 'right' | 'left') => {
    setFlow(next);
    try {
      localStorage.setItem(FLOW_KEY, next);
    } catch {
      /* the choice just is not remembered */
    }
  };
  const [cursor, setCursor] = useState<number | null>(null); // x in px
  /** Measurement marker A (tick), placed with Shift+click; hover gives B. */
  const [markA, setMarkA] = useState<number | null>(null);

  const bodyRef = useRef<HTMLDivElement>(null);
  const size = useResizableHeight(bodyRef);
  const recording = useRecording(world, probes);

  useEffect(() => {
    if (!boxRef.current) return;
    const ro = new ResizeObserver(() => setWidth(boxRef.current!.clientWidth));
    ro.observe(boxRef.current);
    return () => ro.disconnect();
  }, [expanded]);

  const history = world.getHistory();
  const visible = history.slice(Math.max(0, history.length - windowTicks));
  // a watched pin keeps a row for every signal it has carried
  const seen = useRef(new SeenSignals()).current;
  const rows = probeRows(world, probes, history, seen);
  const series = rows.map((r) => visible.map((s) => sampleRow(world, r, s)));
  /** What status traces say and show at each tick; undefined for signal traces. */
  const states = rows.map((r) => (r.probe.mode === 'status' ? visible.map((s) => world.sampleStatus(s, r.probe.entityId, r.probe.status!)) : undefined));
  const aspectOf = (r: ProbeRow) => world.getEntity(r.probe.entityId)?.statusAspects().find((a) => a.key === r.probe.status);

  // every channel keeps the widest range it has had, so that its trace does not move under the eye
  const memory = useRef(new SpanMemory()).current;
  const [, setFits] = useState(0);
  const channel = (r: ProbeRow) => `${r.id}|${r.signal ? signalKey(r.signal) : r.probe.status ?? ''}`;
  const isDigital = (r: ProbeRow) => r.probe.mode === 'status' && (aspectOf(r)?.digital ?? false);
  memory.keep(new Set(probes.map((p) => p.id)));
  const threshold = (r: ProbeRow) => (r.probe.breakpoint?.enabled ? r.probe.breakpoint.value : undefined);
  const spans: Span[] = rows.map((r) =>
    including(isDigital(r) ? { min: 0, max: 1 } : memory.update(channel(r), r.probe.id, history, (s) => sampleRow(world, r, s)), threshold(r))
  );
  const fitScales = () => {
    for (const r of rows) memory.fit(channel(r), r.probe.id, history, windowTicks, (s) => sampleRow(world, r, s));
    setFits((n) => n + 1);
  };
  /** The row being resized, and the height it has so far. */
  const [dragged, setDragged] = useState<{ id: string; height: number } | null>(null);
  const dragStart = useRef<{ y: number; height: number } | null>(null);
  const channelName = (r: ProbeRow) => channelOf(r.probe.mode === 'status' ? undefined : r.signal);
  const given = rows.map((r) => (dragged?.id === r.id ? dragged.height : r.probe.heights?.[channelName(r)]));
  const heights = rowHeights(given, size.height, MIN_ROW, MAX_ROW);
  const tops = heights.map((_, i) => heights.slice(0, i).reduce((a, b) => a + b, 0));
  const total = heights.reduce((a, b) => a + b, 0);
  const height = Math.max(MIN_ROW, total);
  // fitting the traces stops at a modest height, unless some were made taller: then it follows them
  const tallest = given.some((h) => h !== undefined) ? Math.max(224, Math.min(total, window.innerHeight - KEEP_ABOVE)) : 224;
  /** A watched pin's traces take successive colours, starting with its own. */
  const hadColors = useRef(new Map<string, string>());
  const colors = new Map(rowColors(rows, hadColors.current).map((c, i) => [rows[i].id, c]));
  hadColors.current = colors;
  const colorOf = (r: ProbeRow) => colors.get(r.id)!;
  // tell the board which colours each probe's traces have, for the circle around its pin
  if (traceColors) {
    traceColors.current.clear();
    for (const r of rows) traceColors.current.set(r.probe.id, [...(traceColors.current.get(r.probe.id) ?? []), colorOf(r)]);
  }
  const marked = pointed ? tracesOf(pointed, rows, (id, connector) => world.wireGraph.getNetworkForNode(id, connector)) : undefined;
  const markedKey = marked ? Array.from(marked).join() : '';
  // bring the first marked trace into view, scrolling only the analyzer
  useEffect(() => {
    const body = bodyRef.current;
    const first = rows.findIndex((r) => marked?.has(r.id));
    if (!body || first < 0) return;
    const top = tops[first];
    if (top < body.scrollTop) body.scrollTop = top;
    else if (top + heights[first] > body.scrollTop + body.clientHeight) body.scrollTop = top + heights[first] - body.clientHeight;
  }, [markedKey, expanded]);
  const step = width / windowTicks;
  const x0 = width - visible.length * step; // left edge of data

  const cursorIndex = cursor === null ? null : sampleIndexAt(cursor, width, x0, step, flipped);
  const cursorSnap = cursorIndex !== null && cursorIndex >= 0 && cursorIndex < visible.length ? visible[cursorIndex] : null;

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !expanded) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(width * dpr);
    c.height = Math.round(height * dpr);
    c.style.width = `${width}px`;
    c.style.height = `${height}px`;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0c0d0f';
    ctx.fillRect(0, 0, width, height);
    // everything is drawn as if time ran left to right; with the newest on the left the picture is mirrored,
    // and writing goes through `put`, which keeps the text readable
    if (flipped) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    const put = (text: string, x: number, y: number) => {
      if (!flipped) return ctx.fillText(text, x + 2, y);
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.textAlign = 'right';
      ctx.fillText(text, width - x - 2, y);
      ctx.restore();
    };

    // vertical tick grid (every 10 ticks, stronger every 60)
    if (visible.length) {
      const firstTick = visible[0].tick;
      for (let i = 0; i < visible.length; i++) {
        const t = visible[i].tick;
        if (t % 10 !== 0) continue;
        const x = x0 + i * step;
        ctx.strokeStyle = t % 60 === 0 ? '#2a2d33' : '#18191c';
        ctx.beginPath();
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, height);
        ctx.stroke();
        if (t % 60 === 0 && step * 60 > 40) {
          ctx.fillStyle = '#52525b';
          ctx.font = '9px ui-monospace, monospace';
          put(String(t), x, height - 3);
        }
      }
      void firstTick;
    }

    rows.forEach((row, idx) => {
      const p = row.probe;
      const color = colorOf(row);
      const vals = series[idx];
      const top = tops[idx];
      const ROW = heights[idx];
      if (pointed && marked?.has(row.id)) {
        ctx.fillStyle = `${FOCUS_COLORS[pointed.kind]}2e`;
        ctx.fillRect(0, top, width, ROW - 1);
      }
      ctx.strokeStyle = '#1f2125';
      ctx.beginPath();
      ctx.moveTo(0, top + ROW - 0.5);
      ctx.lineTo(width, top + ROW - 0.5);
      ctx.stroke();
      if (!vals.length) return;
      const { min, max } = spans[idx];
      const shown = states[idx];
      const yOf = (v: number) => top + ROW - 6 - ((v - min) / (max - min)) * (ROW - 14);
      // zero line
      ctx.strokeStyle = '#26282d';
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(0, yOf(0));
      ctx.lineTo(width, yOf(0));
      ctx.stroke();
      ctx.setLineDash([]);
      // a lamp's colour, under its trace while it is lit
      if (shown) {
        ctx.globalAlpha = 0.35;
        vals.forEach((v, i) => {
          const fill = shown[i]?.color;
          if (!fill) return;
          ctx.fillStyle = fill;
          ctx.fillRect(x0 + i * step, yOf(v), step + 0.5, yOf(0) - yOf(v));
        });
        ctx.globalAlpha = 1;
      }
      // fill + stepped trace
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      vals.forEach((v, i) => {
        const x = x0 + i * step;
        const y = yOf(v);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        ctx.lineTo(x + step, y);
      });
      ctx.stroke();
      // value labels at changes when there is room
      ctx.fillStyle = color;
      ctx.font = '9px ui-monospace, monospace';
      let nextFree = -Infinity;
      const label = (i: number) => {
        const text = shown ? shown[i]?.text ?? '' : String(vals[i]);
        return text.length > 18 ? `${text.slice(0, 17)}…` : text;
      };
      vals.forEach((v, i) => {
        if (i > 0 && vals[i - 1] === v && (!shown || label(i - 1) === label(i))) return;
        const x = x0 + i * step;
        if (x < nextFree) return;
        const text = label(i);
        nextFree = x + Math.max(28, ctx.measureText(text).width + 8);
        put(text, x, Math.max(top + 9, yOf(v) - 3));
      });
      // breakpoint threshold
      if (p.breakpoint?.enabled) {
        const y = yOf(p.breakpoint.value);
        ctx.strokeStyle = '#ef4444';
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    });

    if (markIndex >= 0) {
      const x = x0 + markIndex * step + step / 2;
      ctx.strokeStyle = '#f59e0b';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
      ctx.setLineDash([]);
      if (cursor !== null && cursorSnap) {
        const x2 = x0 + cursorIndex! * step + step / 2;
        ctx.fillStyle = 'rgba(245,158,11,0.08)';
        ctx.fillRect(Math.min(x, x2), 0, Math.abs(x2 - x), height);
      }
    }
    if (cursor !== null && cursorSnap) {
      const x = x0 + cursorIndex! * step + step / 2;
      ctx.strokeStyle = '#e4e4e7';
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  });

  const markSnap = markA === null ? null : visible.find((s) => s.tick === markA) ?? null;
  const markIndex = markA === null ? -1 : visible.findIndex((s) => s.tick === markA);

  const update = (id: string, patch: Partial<Probe>) => setProbes(probes.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  return (
    <div className="relative border-t border-zinc-800 bg-zinc-950 text-zinc-200">
      {expanded && (
        <div
          {...size.handle}
          title="Drag to resize · double-click to fit the traces"
          className="absolute -top-1 left-0 right-0 h-2 z-10 cursor-ns-resize touch-none hover:bg-amber-500/50"
        />
      )}
      <div className="h-8 px-3 flex items-center gap-3 bg-zinc-900 border-b border-zinc-800 text-xs">
        <Activity className="w-4 h-4 text-amber-500" />
        <span className="font-semibold uppercase tracking-wider text-[11px]">Logic analyzer</span>
        <span className="text-zinc-500 text-[11px]">{probes.length} probe{probes.length === 1 ? '' : 's'}</span>
        {cursorSnap && (
          <span className="text-[11px] font-mono text-zinc-300">
            tick {cursorSnap.tick}
            {markA !== null && <span className="text-amber-400"> · Δ {cursorSnap.tick - markA} ticks ({((cursorSnap.tick - markA) / 60).toFixed(2)} s)</span>}
            {markA === null && cursorSnap.tick < tick && <span className="text-zinc-500"> · click rewinds · Shift+click measures</span>}
          </span>
        )}
        {markA !== null && (
          <button onClick={() => setMarkA(null)} className="text-[11px] text-amber-400 hover:text-amber-300 flex items-center gap-1">
            <Ruler className="w-3 h-3" /> A = {markA} ✕
          </button>
        )}
        <div className="flex-1" />
        {expanded && probes.length > 0 && (
          <button
            onClick={fitScales}
            title="Each trace keeps the widest range it has had. This fits them to the ticks in the window again."
            className="flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-100"
          >
            <MoveVertical className="w-3 h-3" /> Fit scales
          </button>
        )}
        {expanded && (
          <button
            onClick={() => chooseFlow(flipped ? 'right' : 'left')}
            title={flipped ? 'The newest values are on the left and older ones move right. Click to put the newest on the right.' : 'The newest values are on the right and older ones move left. Click to put the newest on the left.'}
            className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-300 whitespace-nowrap"
          >
            <ArrowLeftRight className="w-3 h-3" /> newest {flipped ? 'left' : 'right'}
          </button>
        )}
        {expanded && (
          <label className="flex items-center gap-1 text-[11px] text-zinc-400">
            window
            <select value={windowTicks} onChange={(e) => setWindowTicks(Number(e.target.value))} className="bg-zinc-800 border border-zinc-700 rounded px-1 py-0.5">
              {WINDOWS.map((w) => (
                <option key={w} value={w}>
                  {w} ticks
                </option>
              ))}
            </select>
          </label>
        )}
        {recording.active ? (
          <span className="flex items-center gap-1.5 text-[11px]">
            <button
              onClick={recording.save}
              title="Stop recording and download the CSV file"
              className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-red-600 hover:bg-red-500 text-white font-semibold"
            >
              <Square className="w-2.5 h-2.5 fill-current" /> Stop & save
            </button>
            <span className="font-mono text-red-300" title={recording.active.full ? 'The recording is full' : 'Ticks recorded'}>
              {recording.active.length} tick{recording.active.length === 1 ? '' : 's'}
              {recording.active.full && ' (full)'}
            </span>
            <button onClick={recording.discard} title="Discard the recording" className="text-zinc-500 hover:text-zinc-100">
              ✕
            </button>
          </span>
        ) : (
          <button
            onClick={recording.start}
            disabled={probes.length === 0}
            title={probes.length ? 'Record the probes tick by tick, then save them as CSV' : 'Add a probe to record'}
            className="flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-100 disabled:opacity-40 disabled:hover:text-zinc-400"
          >
            <Circle className="w-3 h-3 fill-red-500 text-red-500" /> Record
          </button>
        )}
        <button onClick={onToggle} className="flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-100">
          {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          {expanded ? 'Hide' : 'Show'}
        </button>
      </div>
      {expanded && (
        <div ref={bodyRef} className="flex overflow-y-auto" style={{ height: size.height ?? undefined, maxHeight: size.height === null ? tallest : undefined }}>
          <div className="w-72 shrink-0 border-r border-zinc-800 bg-zinc-900/50">
            {probes.length === 0 && (
              <div className="p-3 text-[11px] text-zinc-500 leading-relaxed" style={{ height: MIN_ROW * 2 }}>
                No probes yet. Select an entity and click a chart icon in the inspector: next to a pin to plot whatever it carries, next to one signal, or next to a status.
              </div>
            )}
            {rows.map((row, idx) => {
              const p = row.probe;
              const ent = world.getEntity(p.entityId);
              const isStatus = p.mode === 'status';
              const wholePin = !isStatus && !p.signal;
              const cur = cursorSnap ? series[idx][cursorIndex!] : series[idx][series[idx].length - 1] ?? 0;
              const state = states[idx]?.[cursorSnap ? cursorIndex! : visible.length - 1];
              const aspect = isStatus ? aspectOf(row) : undefined;
              const where = isStatus ? 'status' : p.mode === 'output' ? 'own output' : `${p.connectorId % 2 ? 'red' : 'green'} ${p.connectorId >= 3 ? 'out' : 'in'} net`;
              const scale = isStatus && aspect?.digital ? '' : ` · scale ${spans[idx].min}…${spans[idx].max}`;
              return (
                <div
                  key={row.id}
                  data-marked={marked?.has(row.id) || undefined}
                  onClick={(e) => {
                    // a click that is not on a button or a field shows the probe on the board
                    if (!(e.target as HTMLElement).closest('input,button,select,textarea,label')) onShowProbe?.(p);
                  }}
                  title="Click to show it on the board"
                  className="relative px-2 flex flex-col justify-center border-b border-zinc-800/80 cursor-pointer"
                  style={{
                    height: heights[idx],
                    ...(pointed && marked?.has(row.id) ? { background: `${FOCUS_COLORS[pointed.kind]}2e`, boxShadow: `inset 4px 0 0 ${FOCUS_COLORS[pointed.kind]}` } : {})
                  }}
                >
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: colorOf(row) }} />
                    {isStatus ? (
                      <>
                        <TraceName
                          given={p.names?.[channelOf()]}
                          own={aspect?.label ?? p.status!}
                          onRename={(name) => update(p.id, rename(p, channelOf(), name))}
                        />
                        {state?.color && <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: state.color }} />}
                        <span className="font-mono truncate max-w-28 text-zinc-100" title={state?.text}>
                          {state?.text ?? '—'}
                        </span>
                      </>
                    ) : row.signal ? (
                      <>
                        <SignalIcon signal={row.signal} size={16} />
                        <TraceName
                          given={p.names?.[channelOf(row.signal)]}
                          own={signalDisplay(row.signal).label}
                          onRename={(name) => update(p.id, rename(p, channelOf(row.signal), name))}
                        />
                        <span className="font-mono tabular-nums text-zinc-100">{cur}</span>
                      </>
                    ) : (
                      <>
                        {/* naming a signal narrows the probe to it, before it ever appears */}
                        <SignalPicker size={20} allowEmpty={false} onChange={(signal) => signal && update(p.id, { signal })} />
                        <span className="truncate flex-1 text-zinc-500 italic">waiting for signals</span>
                      </>
                    )}
                    {markSnap && cursorSnap && row.signal && (
                      <span className="font-mono tabular-nums text-amber-400" title="Change between marker A and the cursor">
                        Δ{cur - (series[idx][markIndex] ?? 0) >= 0 ? '+' : ''}
                        {cur - (series[idx][markIndex] ?? 0)}
                      </span>
                    )}
                    <button
                      title={wholePin ? 'Stop plotting this pin' : 'Remove this trace'}
                      onClick={() => setProbes(probes.filter((q) => q.id !== p.id))}
                      className="text-zinc-600 hover:text-red-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="flex items-center gap-1 text-[10px] text-zinc-500">
                    <span className="truncate flex-1" title={`${ent ? prettyName(ent) : 'deleted'} · ${where}${scale}`}>
                      {ent ? prettyName(ent) : 'deleted'} · {where}
                      {wholePin && ' · whole pin'}
                      {row.hidden > 0 && ` · +${row.hidden} more`}
                    </span>
                    {(row.signal || isStatus) && (
                      <button
                        title={wholePin ? 'Pause on a value of this signal (adds its own trace)' : 'Pause when condition is met'}
                        onClick={() => {
                          // an on/off state is first watched for turning on, anything else for being non-zero
                          const first = aspect?.digital ? { comparator: '=' as Comparator, value: 1 } : { comparator: '≠' as Comparator, value: 0 };
                          const breakpoint = { ...first, ...p.breakpoint, enabled: !p.breakpoint?.enabled };
                          if (!wholePin) update(p.id, { breakpoint });
                          else setProbes(insertProbe(probes, { ...p, id: `${row.id}:break:${Date.now()}`, signal: row.signal, color: colorOf(row), breakpoint, under: undefined, heights: undefined }, p.id));
                        }}
                        className={p.breakpoint?.enabled ? 'text-red-400' : 'text-zinc-600 hover:text-zinc-300'}
                      >
                        <OctagonPause className="w-3 h-3" />
                      </button>
                    )}
                    {p.breakpoint?.enabled && (
                      <>
                        <select
                          value={p.breakpoint.comparator}
                          onChange={(e) => update(p.id, { breakpoint: { ...p.breakpoint!, comparator: e.target.value as Comparator } })}
                          className="bg-zinc-800 border border-zinc-700 rounded text-[10px] px-0.5"
                        >
                          {COMPARATORS.map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                        <NumberInput value={p.breakpoint.value} onChange={(v) => update(p.id, { breakpoint: { ...p.breakpoint!, value: v } })} className="w-14 !py-0 !text-[10px]" />
                      </>
                    )}
                  </div>
                  <div
                    data-resize-row
                    title="Drag to make this trace taller · double-click to share the height again"
                    className="absolute left-0 right-0 -bottom-0.5 h-1.5 z-10 cursor-ns-resize touch-none hover:bg-amber-500/50"
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.currentTarget.setPointerCapture(e.pointerId);
                      dragStart.current = { y: e.clientY, height: heights[idx] };
                    }}
                    onPointerMove={(e) => {
                      const s = dragStart.current;
                      if (s) setDragged({ id: row.id, height: Math.max(MIN_ROW, s.height + e.clientY - s.y) });
                    }}
                    onPointerUp={() => {
                      if (dragStart.current && dragged) update(p.id, resize(p, channelName(row), dragged.height));
                      dragStart.current = null;
                      setDragged(null);
                    }}
                    onPointerCancel={() => {
                      dragStart.current = null;
                      setDragged(null);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      update(p.id, resize(p, channelName(row), undefined));
                    }}
                  />
                </div>
              );
            })}
          </div>
          <div ref={boxRef} className="flex-1 relative min-w-0">
            <canvas
              ref={canvasRef}
              className="block cursor-pointer"
              onMouseMove={(e) => setCursor(e.nativeEvent.offsetX)}
              onMouseLeave={() => setCursor(null)}
              onClick={(e) => {
                if (!cursorSnap) return;
                if (e.shiftKey) setMarkA(cursorSnap.tick);
                else if (cursorSnap.tick < tick) onRewind(cursorSnap.tick);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
};
