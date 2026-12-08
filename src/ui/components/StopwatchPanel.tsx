import React from 'react';
import { Timer, X } from 'lucide-react';
import type { StopwatchResult } from '../../core/stopwatch.js';
import { WINDOW } from '../../core/stopwatch.js';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ticks = (n: number) => `${plural(n, 'tick')} (${(n / 60).toFixed(2)} s)`;

const Row: React.FC<{ label: string; tip?: string; children: React.ReactNode }> = ({ label, tip, children }) => (
  <div className="flex justify-between gap-3" title={tip}>
    <span className="text-zinc-400">{label}</span>
    <span className="text-right text-zinc-100 tabular-nums">{children}</span>
  </div>
);

const SOURCE: Record<StopwatchResult['source'], (r: StopwatchResult) => string> = {
  test: (r) => `Timed on the changes of the input in the test case “${r.caseName}”.`,
  run: () => 'Timed on the changes of the input while the circuit ran by itself from the start.',
  blank: () => 'The input never changed in the run, so what it carries was taken away for one tick, at tick 60, and that was timed.',
  none: () => ''
};

/** What the stopwatch found between two pins. */
export const StopwatchPanel: React.FC<{ from: string; to: string; result: StopwatchResult; onAgain: () => void; onClose: () => void }> = ({ from, to, result, onAgain, onClose }) => {
  const { path, times, missed, timed } = result;
  const worst = times.length ? Math.max(...times) : undefined;
  const best = times.length ? Math.min(...times) : undefined;
  return (
    <div role="dialog" aria-label="Stopwatch" className="absolute top-2 right-2 z-20 w-80 rounded-lg border border-sky-500/70 bg-zinc-900/95 p-3 text-zinc-200 shadow-lg space-y-2 text-[11px]">
      <div className="flex items-center gap-2">
        <Timer className="w-4 h-4 text-sky-400" />
        <span className="font-semibold text-xs text-sky-300 flex-1">Stopwatch</span>
        <button onClick={onAgain} title="Time the same pins again, as the board is now" className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700">
          Again
        </button>
        <button onClick={onClose} aria-label="Close the stopwatch" title="Close (Esc)" className="p-0.5 rounded hover:bg-zinc-700 text-zinc-400">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="space-y-0.5">
        <div><span className="text-emerald-400 font-semibold">In</span> <span className="text-zinc-300">{from}</span></div>
        <div><span className="text-rose-400 font-semibold">Out</span> <span className="text-zinc-300">{to}</span></div>
      </div>
      <div className="space-y-0.5 border-t border-zinc-800 pt-2">
        <Row label="Through the wiring" tip="The fewest combinators a signal crosses from the input's wire to the output's, a tick each: the fastest it can be">
          {path ? (path.ticks ? `${ticks(path.ticks)}, ${plural(path.via.length, 'combinator')}` : 'same wire: at once') : <span className="text-zinc-500">no way through combinators</span>}
        </Row>
        <Row label="Measured" tip="Ticks from a change of the input to the change it makes at the output: the slowest, and the fastest when they differ">
          {worst === undefined ? (
            <span className="text-zinc-500">{timed ? 'never reached the output' : 'nothing to time'}</span>
          ) : (
            <>
              {ticks(worst)}
              {best !== worst && <span className="text-zinc-500"> (fastest {best})</span>}
            </>
          )}
        </Row>
        {timed > 0 && (
          <Row label="Changes timed" tip={`Changes of the input, and how many of them changed the output within ${WINDOW} ticks`}>
            {times.length} of {timed} reached the output
          </Row>
        )}
        {missed > 0 && times.length > 0 && <p className="text-zinc-500">{plural(missed, 'change')} of the input made no difference at the output within {WINDOW} ticks.</p>}
      </div>
      {(SOURCE[result.source](result) || result.note) && (
        <p className="text-[10px] text-zinc-500 leading-snug">
          {SOURCE[result.source](result)} {result.note}
        </p>
      )}
    </div>
  );
};
