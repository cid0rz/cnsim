import React from 'react';
import { Calculator, CheckCircle2, MinusCircle, X, XCircle } from 'lucide-react';
import { BuildStats, isStable, Measure, SolutionStats, TimingStats } from '../../core/metrics.js';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ticks = (n: number) => `${plural(n, 'tick')} (${(n / 60).toFixed(2)} s)`;

const Row: React.FC<{ label: string; tip: string; children: React.ReactNode }> = ({ label, tip, children }) => (
  <div className="flex justify-between gap-3" title={tip}>
    <span className="text-zinc-400">{label}</span>
    <span className="text-right text-zinc-100 tabular-nums">{children}</span>
  </div>
);

const Verdict: React.FC<{ ok: boolean | undefined; label: string; tip: string; children: React.ReactNode }> = ({ ok, label, tip, children }) => (
  <div className="flex gap-1.5" title={tip}>
    {ok === undefined ? (
      <MinusCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-zinc-500" />
    ) : ok ? (
      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-400" />
    ) : (
      <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-red-400" />
    )}
    <span>
      <b className="text-zinc-200">{label}</b> <span className="text-zinc-400">{children}</span>
    </span>
  </div>
);

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="space-y-0.5">
    <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">{title}</div>
    {children}
  </div>
);

export const BuildRows: React.FC<{ build: BuildStats }> = ({ build }) => (
  <Section title="Built">
    <Row label="Combinators" tip="Arithmetic, decider, selector and constant combinators">
      {build.combinators}
    </Row>
    <Row label="Entities" tip="Everything counted, poles and lamps too">
      {build.entities}
    </Row>
    <Row label="Area" tip="The rectangle around what was counted, in tiles">
      {build.entities ? `${build.width} × ${build.height} = ${build.width * build.height} tiles` : '—'}
    </Row>
    <Row label="Wires" tip="Red and green wires, each connection counted once">
      {build.wires}
    </Row>
  </Section>
);

export const TimingRows: React.FC<{ timing: TimingStats; reaction?: boolean }> = ({ timing, reaction = true }) => (
  <>
    <Section title="Timing">
      {reaction && <Row label="Reaction time" tip="Ticks from an input change to the first change of the outputs: the slowest, and the fastest in brackets">
        {timing.reaction ? (
          <>
            {ticks(timing.reaction.worst)}
            {timing.reaction.best !== timing.reaction.worst && <span className="text-zinc-500"> ({timing.reaction.best})</span>}
          </>
        ) : (
          <span className="text-zinc-500">no input change</span>
        )}
      </Row>}
      <Row label="Settling time" tip="Ticks from an input change, or the start, until the outputs stop changing: the slowest. A circuit that sets itself up shows here how long it takes to get steady">
        {timing.settle ? ticks(timing.settle.worst) : <span className="text-zinc-500">{timing.cycle ? 'repeats instead' : 'not measured'}</span>}
      </Row>
      {timing.cycle !== undefined && (
        <Row label="Repeats every" tip="The outputs follow a pattern that comes back again and again, as a clock does">
          {ticks(timing.cycle)}
        </Row>
      )}
      <Row label="One-tick values" tip="Output values that lasted a single tick before the outputs settled: glitches, or pulses made on purpose, as an edge detector makes">
        {timing.flicker}
      </Row>
    </Section>
    <Section title="Run cost">
      <Row label="Signals read per tick" tip="Signals the combinators read each tick, added up over them: the more, the more the game has to work. Average, and the most in a tick">
        {timing.cost.average.toFixed(1)} <span className="text-zinc-500">(at most {timing.cost.peak})</span>
      </Row>
      <Row label="Watched" tip="How long it ran, and how many times its inputs changed, the start counted">
        {plural(timing.ticks, 'tick')}, {plural(timing.changes, 'input change')}
      </Row>
    </Section>
  </>
);

/** The figures of a challenge's solution, as they are: no score. */
export const SolutionCard: React.FC<{ stats: SolutionStats }> = ({ stats }) => {
  const { correct, robust, build, timing } = stats;
  return (
    <div className="rounded border border-zinc-700 bg-zinc-950/60 p-2 text-[11px] space-y-2" aria-label="Solution statistics">
      <Section title="Tests">
        <Verdict ok={correct} label="Correctness" tip="Whether it passes the challenge's tests">
          {correct ? 'passes every test' : 'fails a test'}
        </Verdict>
        <Verdict
          ok={robust?.passed}
          label="Robustness"
          tip={`The tests are run again starting ${robust?.delays.join(', ') ?? 'some'} ticks later: a solution that works only at a given tick, with a clock for instance, fails them`}
        >
          {!robust
            ? 'tried once the tests pass'
            : robust.passed
              ? `passes when started ${robust.delays.join(', ')} ticks later`
              : `fails when started ${plural(robust.failed!.delay, 'tick')} later${robust.failed!.test ? `, in “${robust.failed!.test}”` : ''}`}
        </Verdict>
        <Verdict ok={timing ? isStable(timing) : undefined} label="Stability" tip="Whether the outputs settle, or repeat as a clock does, after every change of the inputs, and stay so once the test ends">
          {!timing
            ? 'not measured'
            : isStable(timing)
              ? timing.cycle && !timing.settle
                ? `repeats every ${plural(timing.cycle, 'tick')}, as a clock does`
                : timing.flicker
                ? `settles, after ${plural(timing.flicker, 'one-tick value')}`
                : 'settles after every change'
              : `still changing after ${plural(timing.unsettled, 'input change')}`}
        </Verdict>
      </Section>
      <BuildRows build={build} />
      {timing && <TimingRows timing={timing} />}
    </div>
  );
};

/** The figures of anything measured: a part of the board, a blueprint, a board to save. */
export const MeasureCard: React.FC<{ measure: Measure }> = ({ measure }) => (
  <div className="text-[11px] space-y-2" aria-label="Measured figures">
    <BuildRows build={measure.build} />
    {measure.timing && <TimingRows timing={measure.timing} reaction={false} />}
    {measure.note && <p className="text-[10px] text-zinc-500 leading-snug">{measure.note}</p>}
    <p className="text-[10px] text-zinc-500 leading-snug">To time how fast an input reaches an output, use the stopwatch (T).</p>
  </div>
);

/** What the measure tool found on the board, over it. */
export const MeasurePanel: React.FC<{ measure: Measure; onAgain: () => void; onClose: () => void }> = ({ measure, onAgain, onClose }) => (
  <div role="dialog" aria-label="Measured" className="absolute top-2 right-2 z-20 w-72 max-h-[calc(100%-1rem)] overflow-y-auto rounded-lg border border-amber-500/70 bg-zinc-900/95 p-3 text-zinc-200 shadow-lg space-y-2">
    <div className="flex items-center gap-2">
      <Calculator className="w-4 h-4 text-amber-400" />
      <span className="font-semibold text-xs text-amber-300 flex-1">Measured: {plural(measure.build.entities, 'entity', 'entities')}</span>
      <button onClick={onAgain} title="Measure the same entities again, as they are now" className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px]">
        Again
      </button>
      <button onClick={onClose} aria-label="Close the measures" title="Close (Esc)" className="p-0.5 rounded hover:bg-zinc-700 text-zinc-400">
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
    <MeasureCard measure={measure} />
  </div>
);

/**
 * Figures worked out when the section is open, a moment after, so that opening a dialog or
 * picking a blueprint is not held up by the run. `compute` is called again when `of` changes.
 */
export const FiguresSection: React.FC<{ compute: () => Measure; of: unknown; title?: string; defaultOpen?: boolean }> = ({ compute, of, title = 'Figures', defaultOpen = false }) => {
  const [open, setOpen] = React.useState(defaultOpen);
  const [found, setFound] = React.useState<{ measure?: Measure; error?: string } | null>(null);
  const latest = React.useRef(compute);
  latest.current = compute;
  React.useEffect(() => {
    if (!open) return;
    setFound(null);
    const timer = setTimeout(() => {
      try {
        setFound({ measure: latest.current() });
      } catch (e) {
        setFound({ error: (e as Error).message });
      }
    }, 20);
    return () => clearTimeout(timer);
  }, [open, of]);
  return (
    <details open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)} className="rounded border border-zinc-800 bg-zinc-950/40 px-2 py-1">
      <summary className="cursor-pointer select-none text-[11px] text-zinc-300 hover:text-zinc-100 flex items-center gap-1.5">
        <Calculator className="w-3.5 h-3.5 text-amber-400" /> {title}
      </summary>
      <div className="pt-2 pb-1">
        {!found ? <p className="text-[11px] text-zinc-500">Measuring…</p> : found.error ? <p className="text-[11px] text-zinc-500">{found.error}</p> : <MeasureCard measure={found.measure!} />}
      </div>
    </details>
  );
};
