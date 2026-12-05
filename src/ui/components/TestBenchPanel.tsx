import React, { useEffect, useReducer, useState } from 'react';
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import {
  TestCase, Stimulus, Check, CaseResult, CheckProgress, CheckMode, createCase, newId, runCase, activeCase, isActiveAt, caseLength
} from '../../core/engine/test-bench.js';
import { COMPARATORS, Comparator } from '../../core/math/conditions.js';
import { prettyName, PickRequest } from '../../renderer/circuit-canvas.js';
import { BenchFocus, FOCUS_COLORS } from '../../core/probes.js';
import { SignalPicker, NumberInput } from './SignalPicker.js';
import { Plus, Trash2, Play, StepForward, Zap, CheckCircle2, XCircle, FlaskConical, Copy, Crosshair, Trophy } from 'lucide-react';

interface Props {
  world: SimulationWorld;
  tick: number;
  /** Makes an edit of the test bench (the board follows it). */
  onEdit: (fn: () => void) => void;
  /** Reset the board's simulation with this case's stimuli, to step through it. */
  onStepThrough: (caseId: string) => void;
  /** Set while a case is stepped through: how its checks stand at the tick on screen. */
  run?: { caseId: string; progress: CheckProgress[] };
  /** Select the entity of a stimulus or check and bring its pin to the middle of the board. */
  onShow: (entityId: number, connectorId: number) => void;
  /** Wait for a pin to be clicked on the board (null: stop waiting). */
  onPick: (request: PickRequest | null) => void;
  /** What a pin clicked on the board is waiting for now. */
  picking: PickRequest | null;
  onNotice: (text: string) => void;
  /** Open the challenge editor on these test cases. */
  onMakeChallenge: () => void;
  /** The title of the challenge this board is of, which the button then changes. */
  updates?: string;
  /** The pointer is on a stimulus or a check (null: it left): the board and analyzer show which. */
  onPoint: (focus: BenchFocus | null) => void;
}

/** Reports what a card stands for while the pointer is on it, also when it is edited meanwhile. */
export function usePointing(focus: BenchFocus, onPoint: (focus: BenchFocus | null) => void) {
  const [over, setOver] = useState(false);
  const key = JSON.stringify(focus);
  useEffect(() => {
    if (!over) return;
    onPoint(focus);
    return () => onPoint(null);
  }, [over, key]);
  return { onMouseEnter: () => setOver(true), onMouseLeave: () => setOver(false) };
}

/** Last results survive tab switches (keyed by case id). */
let resultStore: Record<string, CaseResult> = {};

const PIN_LABEL: Record<number, string> = { 1: 'red', 2: 'green', 3: 'red', 4: 'green' };

export function pinLabel(world: SimulationWorld, entityId: number, connectorId: number): string {
  const e = world.getEntity(entityId);
  if (!e) return 'missing entity';
  const conn = e.getConnectors().find((c) => c.connectorId === connectorId);
  return conn ? conn.label.toLowerCase() : PIN_LABEL[connectorId] ?? `#${connectorId}`;
}

/** Ensures there is an active case and returns it (used by the inspector shortcuts). */
export function ensureActiveCase(world: SimulationWorld): TestCase {
  let tc = activeCase(world.bench);
  if (!tc) {
    tc = createCase(`Test ${world.bench.cases.length + 1}`);
    world.bench.cases.push(tc);
    world.bench.activeCaseId = tc.id;
  }
  return tc;
}

/** `from`: the first tick of the new stimulus (the tick on screen while stepping through a test). */
export function addStimulus(world: SimulationWorld, entityId: number, connectorId: number, from = 0): void {
  const tc = ensureActiveCase(world);
  tc.stimuli.push({
    id: newId('st'),
    enabled: true,
    target: { entityId, connectorId },
    signals: [{ signal: { type: 'virtual', name: 'signal-A' }, count: 1 }],
    schedule: { from }
  });
}

export function addCheck(world: SimulationWorld, entityId: number, connectorId: number, mode: CheckMode = 'network', from?: number): void {
  const tc = ensureActiveCase(world);
  tc.checks.push({
    id: newId('ck'),
    enabled: true,
    target: { entityId, connectorId },
    mode,
    signal: mode === 'lamp' ? undefined : { type: 'virtual', name: 'signal-A' },
    comparator: '=',
    value: mode === 'lamp' ? 1 : 0,
    from: from ?? Math.min(10, tc.duration),
    to: undefined
  });
}

/**
 * What a pin picked on the board does: a new stimulus or check there, or the new pin of one that
 * exists. `from` is the tick new ones start at (the tick on screen while stepping through a test).
 * Returns what is wrong when the pin cannot be used.
 */
export function applyPick(world: SimulationWorld, request: PickRequest, entityId: number, connectorId: number, from?: number): string | undefined {
  const e = world.getEntity(entityId);
  if (!e) return 'That entity is not on the board any more';
  const lamp = e.kind === 'lamp';
  if (request.lampOnly && !lamp) return 'Pick a lamp';
  if (request.id) {
    const tc = activeCase(world.bench);
    const fixture = (request.kind === 'stimulus' ? tc?.stimuli : tc?.checks)?.find((x) => x.id === request.id);
    if (fixture) fixture.target = { entityId, connectorId: request.lampOnly ? 1 : connectorId };
  } else if (request.kind === 'stimulus') {
    addStimulus(world, entityId, connectorId, from ?? 0);
  } else {
    // a lamp is checked for being on; any other pin for the value on its wire
    addCheck(world, entityId, lamp ? 1 : connectorId, lamp ? 'lamp' : 'network', from);
  }
  return undefined;
}

const inputCls = 'bg-zinc-800 border border-zinc-700 rounded px-1.5 py-0.5 text-[11px] outline-none focus:border-amber-500';

/** The entity of a stimulus or check and its pin, always written out in full; clicking it shows it on the board. */
const TargetChip: React.FC<{
  world: SimulationWorld;
  entityId: number;
  connectorId: number;
  lampOnly?: boolean;
  /** Waiting for a pin of the board to replace this one. */
  picking: boolean;
  onShow: () => void;
  onRepick: () => void;
}> = ({ world, entityId, connectorId, lampOnly, picking, onShow, onRepick }) => {
  const e = world.getEntity(entityId);
  const title = e?.customName?.split('\n')[0];
  const pin = e && !lampOnly ? pinLabel(world, entityId, connectorId) : '';
  return (
    <div className="flex gap-1 min-w-0 items-stretch">
      <button
        onClick={onShow}
        title={e ? 'Show it on the board' : 'This entity was deleted: pick another pin'}
        className={`flex-1 min-w-0 text-left rounded border px-1.5 py-0.5 text-[11px] leading-snug hover:border-zinc-500 ${e ? 'bg-zinc-800 border-zinc-700' : 'bg-red-900/20 border-red-800/60 text-red-300'}`}
      >
        {e ? (
          <>
            <span className="text-zinc-100">{prettyName(e)}</span>
            {title && <span className="text-zinc-300"> · {title}</span>}
            {pin && <span className="text-zinc-400"> · {pin} pin</span>}
          </>
        ) : (
          `(deleted #${entityId})`
        )}
      </button>
      <button
        onClick={onRepick}
        title={lampOnly ? 'Pick another lamp on the board' : 'Pick another pin on the board'}
        className={`px-1.5 rounded border ${picking ? 'bg-amber-600 border-amber-500 text-zinc-950' : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:text-zinc-100'}`}
      >
        <Crosshair className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

/** A click on a card, but not on what is in it, shows what it is about. */
const plainClick = (show: () => void) => (e: React.MouseEvent) => {
  if (!(e.target as HTMLElement).closest('input,button,select,label,textarea')) show();
};

export const TestBenchPanel: React.FC<Props> = ({ world, tick, onEdit, onStepThrough, run, onShow, onPick, picking, onNotice, onPoint, onMakeChallenge, updates }) => {
  const [, force] = useReducer((x) => x + 1, 0);
  const [results, setResultsState] = useState<Record<string, CaseResult>>(() => resultStore);
  const setResults = (fn: (r: Record<string, CaseResult>) => Record<string, CaseResult>) =>
    setResultsState((r) => (resultStore = fn(r)));
  const bench = world.bench;
  const tc = activeCase(bench);

  const edit = (fn: () => void) => {
    onEdit(fn);
    force();
  };
  /** While stepping, new stimuli and checks start at the tick on screen. */
  const stepping = !!run && run.caseId === bench.activeCaseId;

  const runOne = (id: string) => setResults((r) => ({ ...r, [id]: runCase(world, id) }));
  const runAll = () => {
    const out: Record<string, CaseResult> = {};
    for (const c of bench.cases) out[c.id] = runCase(world, c.id);
    setResults(() => out);
  };

  const result = tc && !stepping ? results[tc.id] : undefined;
  const progressFor = (checkId: string) => (stepping ? run!.progress.find((p) => p.checkId === checkId) : undefined);
  const resultFor = (checkId: string) => result?.results.find((r) => r.checkId === checkId);

  return (
    <div className="p-3 space-y-3 text-zinc-100 text-xs">
      <div className="flex items-center gap-2">
        <FlaskConical className="w-4 h-4 text-sky-400" />
        <span className="font-semibold uppercase tracking-wider text-sky-300 text-[11px]">Test bench</span>
        <div className="flex-1" />
        {bench.cases.length > 0 && (
          <button onClick={runAll} className="flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px]">
            <Play className="w-3 h-3" /> Run all
          </button>
        )}
      </div>
      <p className="text-[11px] text-zinc-500 leading-relaxed">
        A test case injects signals into pins (<span className="text-amber-300">⚡ stimuli</span>) on a schedule and asserts values at pins or lamps (
        <span className="text-sky-300">✓ checks</span>) at given ticks. Tick 0 is the state right after a reset.
      </p>

      {/* case list */}
      <div className="space-y-1">
        {bench.cases.map((c) => {
          const r = results[c.id];
          return (
            <div
              key={c.id}
              onClick={() => edit(() => (bench.activeCaseId = c.id))}
              className={`flex items-center gap-2 px-2 py-1.5 rounded border cursor-pointer ${
                c.id === bench.activeCaseId ? 'bg-sky-500/10 border-sky-600/60' : 'bg-zinc-800/50 border-zinc-800 hover:bg-zinc-800'
              }`}
            >
              {r ? r.passed ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <XCircle className="w-3.5 h-3.5 text-red-400" /> : <span className="w-3.5 h-3.5 rounded-full border border-zinc-600" />}
              <span className="flex-1 truncate">{c.name}</span>
              <span className="text-[10px] text-zinc-500">
                {c.stimuli.length}⚡ {c.checks.length}✓
              </span>
            </div>
          );
        })}
        <button
          onClick={() =>
            edit(() => {
              const c = createCase(`Test ${bench.cases.length + 1}`);
              bench.cases.push(c);
              bench.activeCaseId = c.id;
            })
          }
          className="w-full flex items-center justify-center gap-1 py-1 rounded border border-dashed border-zinc-700 text-zinc-400 hover:text-zinc-200 hover:border-zinc-500"
        >
          <Plus className="w-3 h-3" /> New test case
        </button>
        {bench.cases.some((c) => c.checks.length) && (
          <button
            onClick={onMakeChallenge}
            title="Others get the pieces these tests use and have to build a circuit that passes them"
            className="w-full flex items-center justify-center gap-1 py-1 rounded border border-zinc-700 text-amber-300 hover:bg-zinc-800"
          >
            <Trophy className="w-3 h-3" /> {updates ? `Update the challenge “${updates}”…` : 'Make a challenge from these tests…'}
          </button>
        )}
      </div>

      {tc && (
        <div className="space-y-3 border-t border-zinc-800 pt-3">
          {/* case header */}
          <div className="flex items-center gap-2">
            <input value={tc.name} onChange={(e) => edit(() => (tc.name = e.target.value))} className={`${inputCls} flex-1 text-xs`} />
            <button
              title="Duplicate"
              onClick={() =>
                edit(() => {
                  const copy: TestCase = JSON.parse(JSON.stringify(tc));
                  copy.id = newId('tc');
                  copy.name = `${tc.name} (copy)`;
                  copy.stimuli.forEach((s) => (s.id = newId('st')));
                  copy.checks.forEach((c) => (c.id = newId('ck')));
                  bench.cases.push(copy);
                  bench.activeCaseId = copy.id;
                })
              }
              className="text-zinc-500 hover:text-zinc-200"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              title="Delete test case"
              onClick={() =>
                edit(() => {
                  bench.cases = bench.cases.filter((c) => c.id !== tc.id);
                  bench.activeCaseId = bench.cases[0]?.id ?? null;
                })
              }
              className="text-zinc-500 hover:text-red-400"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-zinc-400">Run for</span>
            <NumberInput value={tc.duration} onChange={(n) => edit(() => (tc.duration = Math.max(1, Math.min(100000, n))))} className="w-16 !py-0.5" />
            <span className="text-zinc-400">ticks</span>
            <div className="flex-1" />
            <label className="flex items-center gap-1 text-zinc-400" title="Apply this case's stimuli while you run the board yourself">
              <input type="checkbox" checked={bench.live} onChange={(e) => edit(() => (bench.live = e.target.checked))} /> live on board
            </label>
          </div>
          <div className="flex gap-2">
            <button onClick={() => runOne(tc.id)} className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold">
              <Play className="w-3.5 h-3.5" /> Run test
            </button>
            <button
              onClick={() => onStepThrough(tc.id)}
              title="Reset the board's simulation with these stimuli and go through the test tick by tick on the board"
              className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded ${stepping ? 'bg-sky-700 hover:bg-sky-600' : 'bg-zinc-800 hover:bg-zinc-700'}`}
            >
              <StepForward className="w-3.5 h-3.5" /> {stepping ? 'Start over' : 'Step through'}
            </button>
          </div>
          {stepping && (
            <p className="text-[11px] text-sky-300 leading-relaxed">
              Stepping at tick {tick}. New stimuli and checks start here. Changing what was injected before this tick runs the test again from 0 up to
              here.
            </p>
          )}
          {result && (
            <div className={`rounded border px-2 py-1 text-[11px] ${result.passed ? 'border-emerald-700/50 bg-emerald-900/20' : 'border-red-800/50 bg-red-900/20'}`}>
              {result.error
                ? result.error
                : result.results.length === 0
                  ? 'No enabled checks — add a ✓ check to make this a test.'
                  : `${result.results.filter((r) => r.passed).length}/${result.results.length} checks passed over ${caseLength(tc)} ticks`}
            </div>
          )}

          {/* stimuli */}
          <Section
            title="⚡ Stimuli"
            color="text-amber-300"
            waiting={picking?.kind === 'stimulus' && !picking.id}
            onAdd={() => onPick(picking?.kind === 'stimulus' && !picking.id ? null : { kind: 'stimulus' })}
          >
            {picking?.kind === 'stimulus' && !picking.id && <Waiting text="Click the pin of the board that gets the signals (Esc cancels)." />}
            {tc.stimuli.length === 0 && !picking && <Empty text="Press Add, then click a pin on the board. Or use ⚡ in the inspector next to a pin." />}
            {tc.stimuli.map((st) => (
              <StimulusCard
                key={st.id}
                onPoint={onPoint}
                st={st}
                world={world}
                tick={tick}
                live={bench.live}
                edit={edit}
                picking={picking?.kind === 'stimulus' && picking.id === st.id}
                onRepick={() => onPick(picking?.id === st.id ? null : { kind: 'stimulus', id: st.id })}
                onRemove={() => edit(() => (tc.stimuli = tc.stimuli.filter((x) => x !== st)))}
                onShow={onShow}
              />
            ))}
          </Section>

          {/* checks */}
          <Section
            title="✓ Checks"
            color="text-sky-300"
            waiting={picking?.kind === 'check' && !picking.id}
            onAdd={() => onPick(picking?.kind === 'check' && !picking.id ? null : { kind: 'check' })}
          >
            {picking?.kind === 'check' && !picking.id && <Waiting text="Click the pin (or the lamp) of the board to check (Esc cancels)." />}
            {tc.checks.length === 0 && !picking && <Empty text="Press Add, then click a pin on the board: assert a signal value or a lamp state at a tick or over a tick range." />}
            {tc.checks.map((c) => (
              <CheckCard
                key={c.id}
                onPoint={onPoint}
                c={c}
                world={world}
                edit={edit}
                result={resultFor(c.id)}
                progress={progressFor(c.id)}
                picking={picking?.kind === 'check' && picking.id === c.id}
                onRepick={(lampOnly) => onPick(picking?.id === c.id ? null : { kind: 'check', id: c.id, lampOnly })}
                onNotice={onNotice}
                onRemove={() => edit(() => (tc.checks = tc.checks.filter((x) => x !== c)))}
                onShow={onShow}
              />
            ))}
          </Section>
        </div>
      )}
    </div>
  );
};

const Section: React.FC<{ title: string; color: string; onAdd: () => void; waiting?: boolean; children: React.ReactNode }> = ({ title, color, onAdd, waiting, children }) => (
  <div className="space-y-1.5">
    <div className="flex items-center justify-between">
      <span className={`text-[11px] font-semibold uppercase tracking-wider ${color}`}>{title}</span>
      <button
        onClick={onAdd}
        title="Then click a pin on the board"
        className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] ${waiting ? 'bg-amber-600 text-zinc-950' : 'bg-zinc-800 hover:bg-zinc-700'}`}
      >
        {waiting ? 'Cancel' : (<><Plus className="w-3 h-3" /> Add</>)}
      </button>
    </div>
    {children}
  </div>
);

/** Shown while a pin of the board is awaited. */
const Waiting: React.FC<{ text: string }> = ({ text }) => (
  <div className="flex items-center gap-1.5 rounded border border-amber-500/60 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-200">
    <Crosshair className="w-3.5 h-3.5 shrink-0" /> {text}
  </div>
);

const Empty: React.FC<{ text: string }> = ({ text }) => <div className="text-[11px] text-zinc-600 italic">{text}</div>;

type Edit = (fn: () => void) => void;

type Point = (focus: BenchFocus | null) => void;

const StimulusCard: React.FC<{
  st: Stimulus; world: SimulationWorld; tick: number; live: boolean; edit: Edit; picking: boolean; onRepick: () => void; onRemove: () => void;
  onShow: (entityId: number, connectorId: number) => void; onPoint: Point
}> = ({ st, world, tick, live, edit, picking, onRepick, onRemove, onShow, onPoint }) => {
  const pointing = usePointing({ kind: 'stimulus', ...st.target, mode: 'network', signals: st.signals.map((s) => s.signal) }, onPoint);
  const sch = st.schedule;
  const repeating = !!sch.period;
  const on = live && st.enabled && isActiveAt(sch, tick);
  const show = () => onShow(st.target.entityId, st.target.connectorId);
  return (
    <div
      {...pointing}
      onClick={plainClick(show)}
      className={`rounded border p-1.5 space-y-1.5 cursor-pointer hover:ring-1 hover:ring-amber-400 ${picking ? 'ring-1 ring-amber-400' : ''} ${on ? 'border-amber-500/60 bg-amber-500/5' : 'border-zinc-800 bg-zinc-900'}`}
    >
      <div className="flex items-center gap-1.5">
        <input type="checkbox" checked={st.enabled} onChange={(e) => edit(() => (st.enabled = e.target.checked))} title="Enabled" />
        <button onClick={show} title="Show it on the board" className={on ? 'text-amber-300' : 'text-zinc-500'}>
          <Zap className="w-3.5 h-3.5" />
        </button>
        <span className="flex-1 text-[11px] text-zinc-500">{picking ? 'click the new pin on the board…' : 'injects into'}</span>
        <button onClick={onRemove} title="Remove" className="text-zinc-600 hover:text-red-400">
          <Trash2 className="w-3 h-3" />
        </button>
      </div>
      <TargetChip world={world} entityId={st.target.entityId} connectorId={st.target.connectorId} picking={picking} onShow={show} onRepick={onRepick} />
      <div className="flex flex-wrap gap-1">
        {st.signals.map((s, i) => (
          <div key={i} className="flex items-center gap-1 bg-zinc-800/60 rounded p-0.5">
            <SignalPicker value={s.signal} size={24} allowEmpty={false} onChange={(sig) => sig && edit(() => (s.signal = sig))} />
            <NumberInput value={s.count} onChange={(n) => edit(() => (s.count = n))} className="w-14 !py-0.5 !text-[11px]" />
            <button onClick={() => edit(() => st.signals.splice(i, 1))} className="text-zinc-600 hover:text-red-400 px-0.5">
              ×
            </button>
          </div>
        ))}
        <button onClick={() => edit(() => st.signals.push({ signal: { type: 'virtual', name: 'signal-B' }, count: 1 }))} className="px-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-400">
          +
        </button>
      </div>
      <div className="flex items-center gap-1 flex-wrap text-[11px] text-zinc-400">
        from tick
        <NumberInput value={sch.from} onChange={(n) => edit(() => (sch.from = Math.max(0, n)))} className="w-12 !py-0 !text-[11px]" />
        to
        <input
          value={sch.to ?? ''}
          placeholder="∞"
          onChange={(e) => edit(() => (sch.to = e.target.value.trim() === '' ? undefined : Math.max(0, parseInt(e.target.value, 10) || 0)))}
          className={`${inputCls} w-12`}
        />
        <label className="flex items-center gap-1 ml-1">
          <input type="checkbox" checked={repeating} onChange={(e) => edit(() => { if (e.target.checked) { sch.period = 10; sch.width = 1; } else { sch.period = undefined; sch.width = undefined; } })} /> pulse
        </label>
        {repeating && (
          <>
            every
            <NumberInput value={sch.period ?? 10} onChange={(n) => edit(() => (sch.period = Math.max(1, n)))} className="w-10 !py-0 !text-[11px]" />
            for
            <NumberInput value={sch.width ?? 1} onChange={(n) => edit(() => (sch.width = Math.max(1, n)))} className="w-10 !py-0 !text-[11px]" />
            ticks
          </>
        )}
      </div>
    </div>
  );
};

/** How a check of a stepped test stands, in words. */
function standing(p: CheckProgress, c: Check): string {
  const ticks = `${p.evaluated} tick${p.evaluated === 1 ? '' : 's'}`;
  const now = p.now === undefined ? '' : ` · now ${p.now}`;
  switch (p.state) {
    case 'pending':
      return `starts at tick ${c.from}${now}`;
    case 'running':
      return `holding, ${ticks} so far${now}`;
    case 'passed':
      return `passed (${ticks})${now}`;
    case 'unchecked':
      return `holding, but only ${ticks} are still in the history${now}`;
    default:
      return p.failTick === undefined ? 'target entity is missing' : `failed at tick ${p.failTick}: got ${p.actual}${now}`;
  }
}

const CheckCard: React.FC<{
  c: Check; world: SimulationWorld; edit: Edit; result?: { passed: boolean; failTick?: number; actual?: number; evaluated: number }; progress?: CheckProgress;
  picking: boolean; onRepick: (lampOnly: boolean) => void; onNotice: (text: string) => void; onRemove: () => void;
  onShow: (entityId: number, connectorId: number) => void; onPoint: Point
}> = ({ c, world, edit, result, progress, picking, onRepick, onNotice, onRemove, onShow, onPoint }) => {
  const pointing = usePointing({ kind: 'check', ...c.target, mode: c.mode, signals: c.signal && c.mode !== 'lamp' ? [c.signal] : [] }, onPoint);
  const outcome = progress ? (progress.state === 'failed' ? false : progress.state === 'passed' ? true : undefined) : result?.passed;
  const show = () => onShow(c.target.entityId, c.target.connectorId);
  const changeMode = (mode: CheckMode) => {
    // a lamp check needs a lamp: take the first one, then let the player pick the right one on the board
    const needsLamp = mode === 'lamp' && world.getEntity(c.target.entityId)?.kind !== 'lamp';
    const lamp = needsLamp ? Array.from(world.entities.values()).find((x) => x.kind === 'lamp') : undefined;
    if (needsLamp && !lamp) return onNotice('There is no lamp on the board to check.');
    edit(() => {
      c.mode = mode;
      if (mode === 'lamp') {
        if (lamp) c.target = { entityId: lamp.id, connectorId: 1 };
        if (c.value !== 0 && c.value !== 1) c.value = 1;
      } else if (!c.signal) c.signal = { type: 'virtual', name: 'signal-A' };
    });
    if (needsLamp) onRepick(true);
  };
  return (
  <div
    {...pointing}
    onClick={plainClick(show)}
    className={`rounded border p-1.5 space-y-1.5 cursor-pointer hover:ring-1 hover:ring-sky-400 ${picking ? 'ring-1 ring-sky-400' : ''} ${outcome === true ? 'border-emerald-700/50' : outcome === false ? 'border-red-700/60 bg-red-900/10' : 'border-zinc-800 bg-zinc-900'}`}
  >
    <div className="flex items-center gap-1.5">
      <input type="checkbox" checked={c.enabled} onChange={(e) => edit(() => (c.enabled = e.target.checked))} title="Enabled" />
      <button onClick={show} title="Show it on the board" className="text-sky-400">
        ✓
      </button>
      <select value={c.mode} onChange={(e) => changeMode(e.target.value as CheckMode)} className={`${inputCls} flex-1 min-w-0`} title="What to check">
        <option value="network">the wire value at a pin</option>
        <option value="output">the entity's own output</option>
        <option value="lamp">that a lamp is on (1) or off (0)</option>
      </select>
      <button onClick={onRemove} title="Remove" className="text-zinc-600 hover:text-red-400">
        <Trash2 className="w-3 h-3" />
      </button>
    </div>
    <TargetChip world={world} lampOnly={c.mode === 'lamp'} entityId={c.target.entityId} connectorId={c.target.connectorId} picking={picking} onShow={show} onRepick={() => onRepick(c.mode === 'lamp')} />
    <div className="flex items-center gap-1 flex-wrap text-[11px] text-zinc-400">
      {c.mode !== 'lamp' && <SignalPicker value={c.signal} size={24} allowEmpty={false} onChange={(s) => s && edit(() => (c.signal = s))} />}
      {c.mode === 'lamp' && <span className="text-zinc-300">lamp</span>}
      <select value={c.comparator} onChange={(e) => edit(() => (c.comparator = e.target.value as Comparator))} className={`${inputCls} font-mono`}>
        {COMPARATORS.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
      <NumberInput value={c.value} onChange={(n) => edit(() => (c.value = n))} className="w-14 !py-0 !text-[11px]" />
      <span>at tick</span>
      <NumberInput value={c.from} onChange={(n) => edit(() => (c.from = Math.max(0, n)))} className="w-12 !py-0 !text-[11px]" />
      <span>to</span>
      <input
        value={c.to ?? ''}
        placeholder="="
        onChange={(e) => edit(() => (c.to = e.target.value.trim() === '' ? undefined : Math.max(0, parseInt(e.target.value, 10) || 0)))}
        className={`${inputCls} w-12`}
        title="Leave empty to check a single tick"
      />
    </div>
    {progress && <div className={`text-[11px] ${outcome === true ? 'text-emerald-400' : outcome === false ? 'text-red-300' : 'text-sky-300'}`}>{standing(progress, c)}</div>}
    {result && (
      <div className={`text-[11px] ${result.passed ? 'text-emerald-400' : 'text-red-300'}`}>
        {result.passed
          ? `passed (${result.evaluated} tick${result.evaluated === 1 ? '' : 's'})`
          : result.failTick === undefined
            ? 'target entity is missing'
            : `failed at tick ${result.failTick}: got ${result.actual}`}
      </div>
    )}
  </div>
  );
};
