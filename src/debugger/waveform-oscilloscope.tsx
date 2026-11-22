import React, { useEffect, useRef, useState } from 'react';
import { SimulationWorld } from '../core/engine/simulation-world.js';
import { SignalID, signalKey } from '../core/types/signal.js';
import { Activity, ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';
import { SignalPicker } from '../ui/components/SignalPicker.js';

interface SignalTracePoint {
  tick: number;
  value: number;
}

export interface PinnedSignal {
  id: string;
  signal: SignalID;
  entityId?: number;
  connectorId?: number;
  color: string;
  history: SignalTracePoint[];
}

interface WaveformOscilloscopeProps {
  world: SimulationWorld;
  isExpanded: boolean;
  onToggleExpand: () => void;
}

const TRACE_COLORS = [
  '#38bdf8', // sky
  '#34d399', // emerald
  '#f59e0b', // amber
  '#f43f5e', // rose
  '#a855f7', // purple
  '#ec4899', // pink
  '#06b6d4'  // cyan
];

export const WaveformOscilloscope: React.FC<WaveformOscilloscopeProps> = ({
  world,
  isExpanded,
  onToggleExpand
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pinnedSignals, setPinnedSignals] = useState<PinnedSignal[]>([
    {
      id: 'default_1',
      signal: { type: 'virtual', name: 'signal-T' },
      color: TRACE_COLORS[0],
      history: []
    },
    {
      id: 'default_2',
      signal: { type: 'virtual', name: 'signal-A' },
      color: TRACE_COLORS[1],
      history: []
    }
  ]);
  const [showAddPicker, setShowAddPicker] = useState(false);
  const maxHistoryLength = 120; // 2 seconds at 60 TPS

  // Update trace histories on simulation tick
  useEffect(() => {
    const currentTick = world.currentTick;
    setPinnedSignals((prev) =>
      prev.map((trace) => {
        let val = 0;
        if (trace.entityId && trace.connectorId) {
          const sigs = world.getSignalsOnPin(trace.entityId, trace.connectorId);
          val = sigs[signalKey(trace.signal)] ?? 0;
        } else {
          // Find sum of this signal across all networks
          for (const net of world.wireGraph.getAllNetworks()) {
            val += net.signals[signalKey(trace.signal)] ?? 0;
          }
        }

        const newHistory = [...trace.history, { tick: currentTick, value: val }];
        if (newHistory.length > maxHistoryLength) {
          newHistory.shift();
        }
        return { ...trace, history: newHistory };
      })
    );
  }, [world.currentTick]);

  // Render canvas timing diagram
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !isExpanded) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;

    // Clear background
    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, width, height);

    // Draw grid lines
    ctx.strokeStyle = '#27272a';
    ctx.lineWidth = 1;

    // Horizontal dividers for each signal row
    const numTraces = Math.max(1, pinnedSignals.length);
    const rowHeight = height / numTraces;

    for (let i = 0; i < numTraces; i++) {
      const y = i * rowHeight;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();

      // Zero-level guideline
      ctx.strokeStyle = '#18181b';
      ctx.beginPath();
      ctx.moveTo(0, y + rowHeight / 2);
      ctx.lineTo(width, y + rowHeight / 2);
      ctx.stroke();
      ctx.strokeStyle = '#27272a';
    }

    // Vertical tick divisions
    const tickStep = width / maxHistoryLength;
    ctx.strokeStyle = '#18181b';
    for (let x = 0; x < width; x += tickStep * 10) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }

    // Plot each signal trace
    pinnedSignals.forEach((trace, idx) => {
      const rowY = idx * rowHeight;
      const baselineY = rowY + rowHeight - 6;
      const traceHeight = rowHeight - 12;

      // Find max value in this trace history to scale
      let maxVal = 1;
      for (const pt of trace.history) {
        if (Math.abs(pt.value) > maxVal) maxVal = Math.abs(pt.value);
      }

      ctx.strokeStyle = trace.color;
      ctx.lineWidth = 2;
      ctx.beginPath();

      const startIndex = Math.max(0, trace.history.length - maxHistoryLength);
      const points = trace.history.slice(startIndex);

      points.forEach((pt, i) => {
        const x = width - (points.length - 1 - i) * tickStep;
        const normalized = pt.value / maxVal;
        const y = baselineY - normalized * traceHeight;

        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          // Digital stepped lines (stay flat, then transition vertically)
          const prevX = width - (points.length - 1 - (i - 1)) * tickStep;
          ctx.lineTo(x, baselineY - (points[i - 1].value / maxVal) * traceHeight);
          ctx.lineTo(x, y);
        }
      });
      ctx.stroke();

      // Label on the left
      ctx.fillStyle = trace.color;
      ctx.font = 'bold 11px monospace';
      const lastVal = trace.history[trace.history.length - 1]?.value ?? 0;
      ctx.fillText(`${trace.signal.name}: ${lastVal}`, 8, rowY + 16);
    });
  }, [pinnedSignals, isExpanded]);

  const addSignalTrace = (sig?: SignalID) => {
    if (!sig) return;
    const color = TRACE_COLORS[pinnedSignals.length % TRACE_COLORS.length];
    setPinnedSignals([
      ...pinnedSignals,
      {
        id: `trace_${Date.now()}`,
        signal: sig,
        color,
        history: []
      }
    ]);
    setShowAddPicker(false);
  };

  const removeSignalTrace = (id: string) => {
    setPinnedSignals(pinnedSignals.filter((p) => p.id !== id));
  };

  return (
    <div className="bg-zinc-950 border-t border-zinc-800 transition-all font-sans text-zinc-200 select-none">
      {/* Header bar */}
      <div className="h-9 px-4 bg-zinc-900 border-b border-zinc-800 flex items-center justify-between text-xs">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-amber-500" />
          <span className="font-bold uppercase tracking-wider text-zinc-300">
            Digital Logic Analyzer (Tick Waveforms)
          </span>
          <span className="text-[10px] bg-zinc-800 px-2 py-0.5 rounded text-zinc-400 font-mono">
            Tick: {world.currentTick}
          </span>
        </div>

        <div className="flex items-center gap-3">
          {isExpanded && (
            <button
              onClick={() => setShowAddPicker(!showAddPicker)}
              className="flex items-center gap-1 text-[11px] bg-zinc-800 hover:bg-zinc-700 px-2 py-0.5 rounded text-amber-400 font-medium"
            >
              <Plus className="w-3 h-3" /> Pin Signal
            </button>
          )}

          <button
            onClick={onToggleExpand}
            className="flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200"
          >
            {isExpanded ? (
              <>
                <ChevronDown className="w-4 h-4" /> Minimize
              </>
            ) : (
              <>
                <ChevronUp className="w-4 h-4" /> Expand Waveforms
              </>
            )}
          </button>
        </div>
      </div>

      {/* Expanded Scope Area */}
      {isExpanded && (
        <div className="h-44 flex flex-col md:flex-row relative">
          {/* Signal Legend / Manager */}
          <div className="w-48 bg-zinc-900/60 border-r border-zinc-800 p-2 overflow-y-auto space-y-1.5 text-xs">
            {showAddPicker && (
              <div className="p-2 bg-zinc-800 rounded border border-zinc-700 mb-2">
                <span className="text-[10px] text-zinc-400 block mb-1">Select signal:</span>
                <SignalPicker onChange={addSignalTrace} allowEmpty={false} />
              </div>
            )}

            {pinnedSignals.map((trace) => (
              <div
                key={trace.id}
                className="flex items-center justify-between px-2 py-1 bg-zinc-900 rounded border border-zinc-800"
              >
                <div className="flex items-center gap-1.5 truncate">
                  <span
                    className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                    style={{ backgroundColor: trace.color }}
                  ></span>
                  <span className="font-mono text-[11px] truncate">{trace.signal.name}</span>
                </div>
                <button
                  onClick={() => removeSignalTrace(trace.id)}
                  className="text-zinc-500 hover:text-red-400 p-0.5 ml-1"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>

          {/* Oscilloscope Waveform Canvas */}
          <div className="flex-1 relative bg-zinc-950">
            <canvas
              ref={canvasRef}
              width={900}
              height={176}
              className="w-full h-full block"
            />
          </div>
        </div>
      )}
    </div>
  );
};
