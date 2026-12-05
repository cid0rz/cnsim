import React from 'react';
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { TestCase, CheckProgress, injectedAt } from '../../core/engine/test-bench.js';
import { signalMapEntries } from '../../core/types/signal.js';
import { signalDisplay } from '../../core/types/signal-catalog.js';
import { parseNodeKey } from '../../core/graph/wire-network.js';
import { prettyName } from '../../renderer/circuit-canvas.js';
import { pinLabel, usePointing } from './TestBenchPanel.js';
import { BenchFocus } from '../../core/probes.js';
import { SignalMap } from '../../core/types/signal.js';
import { RotateCcw, StepBack, StepForward, Play, Pause, SkipForward, X, Zap, ChevronsRight } from 'lucide-react';

interface Props {
  world: SimulationWorld;
  name: string;
  /** The tick the run ends at. */
  end: number;
  /** The case whose stimuli are shown; without one `lines` say what happens. */
  testCase?: TestCase;
  /** What the fixtures are set to, for a run that has no stimuli. */
  lines?: string[];
  /** The latest verdict reached. */
  note?: { ok: boolean; text: string };
  onNextCheck?: () => void;
  progress: CheckProgress[];
  playing: boolean;
  onRestart: () => void;
  onBack: () => void;
  onStep: () => void;
  onPlay: () => void;
  onToEnd: () => void;
  onStop: () => void;
  onPoint: (focus: BenchFocus | null) => void;
}

/** The controls of a test being stepped through, over the board, with what happens at this tick. */
export const TestRunBar: React.FC<Props> = ({ world, name, end, testCase, lines, note, onNextCheck, progress, playing, onRestart, onBack, onStep, onPlay, onToEnd, onStop, onPoint }) => {
  const tick = world.currentTick;
  const count = (...states: CheckProgress['state'][]) => progress.filter((p) => states.includes(p.state)).length;
  const passed = count('passed');
  const failed = count('failed');
  const open = count('pending', 'running');
  const unchecked = count('unchecked');
  const injected = Array.from(injectedAt(testCase, tick)).filter(([, signals]) => Object.keys(signals).length);

  return (
    <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 w-[30rem] max-w-[calc(100%-2rem)] rounded-lg border border-sky-700 bg-zinc-900/95 shadow-xl text-xs text-zinc-100">
      <div className="flex items-center gap-1.5 px-2 pt-1.5">
        <span className="font-semibold text-sky-300 truncate flex-1 min-w-0" title={name}>
          {name}
        </span>
        <span className="font-mono whitespace-nowrap">
          tick {tick} / {end}
        </span>
        <div className="flex items-center gap-0.5 ml-1">
          <Control title="Back to tick 0" onClick={onRestart} disabled={tick === 0}>
            <RotateCcw className="w-3.5 h-3.5" />
          </Control>
          <Control title="One tick back (, or ←)" onClick={onBack} disabled={tick === 0}>
            <StepBack className="w-3.5 h-3.5" />
          </Control>
          <Control title="One tick on (. or →)" onClick={onStep} disabled={tick >= end} primary>
            <StepForward className="w-3.5 h-3.5" />
          </Control>
          <Control title={playing ? 'Pause (Space)' : 'Play to the end at the chosen speed (Space)'} onClick={onPlay} disabled={tick >= end && !playing}>
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </Control>
          {onNextCheck && (
            <Control title="Run to the next check" onClick={onNextCheck} disabled={tick >= end}>
              <ChevronsRight className="w-3.5 h-3.5" />
            </Control>
          )}
          <Control title="Run to the end now" onClick={onToEnd} disabled={tick >= end}>
            <SkipForward className="w-3.5 h-3.5" />
          </Control>
          <Control title="Stop stepping" onClick={onStop}>
            <X className="w-3.5 h-3.5" />
          </Control>
        </div>
      </div>
      <div className="mx-2 mt-1 h-1 rounded bg-zinc-800 overflow-hidden">
        <div className={`h-full ${failed ? 'bg-red-500' : 'bg-sky-500'}`} style={{ width: `${Math.min(100, (tick / Math.max(1, end)) * 100)}%` }} />
      </div>
      <div className="flex items-start gap-3 px-2 py-1.5 text-[11px]">
        <div className="flex-1 min-w-0 max-h-16 overflow-y-auto">
          {injected.length === 0 && !lines?.length && <span className="text-zinc-500">No stimulus at this tick</span>}
          {lines?.map((line) => (
            <div key={line} className="flex items-center gap-1 text-amber-300">
              <Zap className="w-3 h-3 shrink-0" />
              <span className="truncate" title={line}>{line}</span>
            </div>
          ))}
          {injected.map(([node, signals]) => (
            <Injected key={node} world={world} node={node} signals={signals} onPoint={onPoint} />
          ))}
        </div>
        <div className="whitespace-nowrap font-mono">
          {progress.length === 0 && <span className="text-zinc-500">no checks</span>}
          {passed > 0 && <span className="text-emerald-400 ml-2">✓ {passed} passed</span>}
          {failed > 0 && <span className="text-red-400 ml-2">✗ {failed} failed</span>}
          {open > 0 && <span className="text-zinc-400 ml-2">{open} open</span>}
          {unchecked > 0 && (
            <span className="text-amber-400 ml-2" title="Some of their ticks are older than the history the simulator keeps">
              {unchecked} partly checked
            </span>
          )}
        </div>
      </div>
      {note && <div className={`px-2 pb-1.5 text-[11px] truncate ${note.ok ? 'text-emerald-300' : 'text-red-300'}`} title={note.text}>{note.ok ? '✓' : '✗'} {note.text}</div>}
    </div>
  );
};

/** One pin being injected into at this tick. */
const Injected: React.FC<{ world: SimulationWorld; node: string; signals: SignalMap; onPoint: (focus: BenchFocus | null) => void }> = ({ world, node, signals, onPoint }) => {
  const { entityId, connectorId } = parseNodeKey(node);
  const entity = world.getEntity(entityId);
  const entries = signalMapEntries(signals);
  const pointing = usePointing({ kind: 'stimulus', entityId, connectorId, mode: 'network', signals: entries.map((s) => s.signal) }, onPoint);
  return (
    <div {...pointing} className="flex items-center gap-1 text-amber-300 rounded hover:bg-amber-500/15">
      <Zap className="w-3 h-3 shrink-0" />
      <span className="font-mono">{entries.map((s) => `${signalDisplay(s.signal).label} = ${s.count}`).join(', ')}</span>
      <span className="truncate text-zinc-400">
        → {entity ? entity.customName || prettyName(entity) : 'missing'} · {pinLabel(world, entityId, connectorId)}
      </span>
    </div>
  );
};

const Control: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }> = ({ primary, ...props }) => (
  <button
    {...props}
    aria-label={props.title}
    className={`p-1 rounded disabled:opacity-30 ${primary ? 'bg-sky-600 hover:bg-sky-500 text-white' : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'}`}
  />
);
