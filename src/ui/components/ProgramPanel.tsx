import React, { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, StepForward } from 'lucide-react';
import { isProgrammable, Programmable, ProgramDebug } from '../../core/mods/scripted.js';
import type { BaseEntity } from '../../core/entities/base-entity.js';

/** Pixels of one line of code (leading-5) and above the first (py-1). */
const LINE = 20;
const PAD = 4;

/** The colour of the bar on the line the processor is at. */
const MARK: Record<ProgramDebug['status'], string> = {
  running: 'bg-emerald-500/25 border-emerald-400',
  halted: 'bg-amber-500/25 border-amber-400',
  sleeping: 'bg-sky-500/25 border-sky-400',
  error: 'bg-red-500/30 border-red-400'
};

/** Keeps a line of a scrolling listing in sight, moving only the listing and only when the line leaves it. */
function follow(box: HTMLElement | null, line: number) {
  if (!box) return;
  const top = PAD + (line - 1) * LINE;
  if (top < box.scrollTop + LINE || top > box.scrollTop + box.clientHeight - 2 * LINE) box.scrollTop = Math.max(0, top - box.clientHeight / 2);
}

/** Where the processor is, asked often enough to be seen moving while the simulation runs. */
function useWhere(entity: Programmable): { line: number; status: ProgramDebug['status'] } {
  const [where, set] = useState(() => entity.debug());
  useEffect(() => {
    const look = () => {
      const d = entity.debug();
      set((old) => (old.line === d.line && old.status === d.status ? old : d));
    };
    look();
    const timer = setInterval(look, 50);
    return () => clearInterval(timer);
  }, [entity]);
  return where;
}

/** The program of an entity that runs one, as text with the mistakes of each line pointed out. */
export const ProgramEditor: React.FC<{ entity: BaseEntity & Programmable; edit: (fn: () => void) => void }> = ({ entity, edit }) => {
  const [text, setText] = useState(entity.programText);
  useEffect(() => setText(entity.programText), [entity]);
  const problems = useMemo(() => entity.check(text), [entity, text]);
  const rows = text.split('\n').length;
  const where = useWhere(entity);
  const box = useRef<HTMLDivElement>(null);
  const typing = useRef(false);
  // not while typing: the listing must stay where the writer is
  useEffect(() => {
    if (!typing.current) follow(box.current, where.line);
  }, [where.line]);
  const apply = (value: string) => {
    setText(value);
    edit(() => entity.setProgram(value));
  };
  return (
    <section className="space-y-1.5" aria-label="Program">
      <div className="flex items-baseline gap-2">
        <h4 className="font-semibold text-zinc-200">Program</h4>
        <span className="text-zinc-500">{entity.language} · {rows} line{rows === 1 ? '' : 's'}</span>
      </div>
      <div ref={box} className="relative flex items-start rounded border border-zinc-700 bg-zinc-950 focus-within:border-amber-500 font-mono text-[12px] leading-5 max-h-72 overflow-auto">
        <div aria-hidden data-testid="running-line" className={`absolute left-0 right-0 h-5 border-l-2 pointer-events-none ${MARK[where.status]}`} style={{ top: PAD + (where.line - 1) * LINE }} />
        <div aria-hidden className="select-none text-right text-zinc-600 py-1 pl-2 pr-2 border-r border-zinc-800 shrink-0">
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className={problems.some((p) => p.line === i + 1) ? 'text-red-400' : ''}>
              {i + 1}
            </div>
          ))}
        </div>
        <textarea
          value={text}
          onChange={(e) => apply(e.target.value)}
          onFocus={() => (typing.current = true)}
          onBlur={() => (typing.current = false)}
          spellCheck={false}
          wrap="off"
          aria-label="Program text"
          rows={Math.max(6, rows)}
          placeholder={'; one instruction a line\nmov out1 5[virtual-signal=signal-A]'}
          className="flex-1 min-w-0 bg-transparent py-1 px-2 outline-none resize-none whitespace-pre text-zinc-100"
        />
      </div>
      {problems.slice(0, 6).map((p) => (
        <p key={p.line} className="text-red-300">
          Line {p.line}: {p.message}
        </p>
      ))}
      {problems.length > 6 && <p className="text-zinc-500">and {problems.length - 6} more</p>}
    </section>
  );
};

const STATUS: Record<string, { label: string; tone: string }> = {
  running: { label: 'Running', tone: 'text-emerald-400' },
  halted: { label: 'Halted', tone: 'text-amber-300' },
  sleeping: { label: 'Sleeping', tone: 'text-sky-300' },
  error: { label: 'Error', tone: 'text-red-400' }
};

/** What a running program is doing: where it is, its registers and outputs; with the controls of the processor. */
export const ProgramState: React.FC<{ entity: BaseEntity & Programmable }> = ({ entity }) => {
  const [, again] = useReducer((n: number) => n + 1, 0);
  const d = entity.debug();
  const s = STATUS[d.status];
  const box = useRef<HTMLDivElement>(null);
  const code = entity.programText.split('\n');
  useLayoutEffect(() => follow(box.current, d.line), [d.line]);
  const act = (a: 'run' | 'halt' | 'step' | 'restart') => {
    entity.control(a);
    again();
  };
  return (
    <div className="mt-2 text-[11px] bg-zinc-950 border border-zinc-800 rounded px-2 py-1.5 space-y-1" aria-label="Processor state">
      <div className="flex items-center gap-2">
        <span className={`font-semibold ${s.tone}`}>{s.label}</span>
        <span className="text-zinc-400">line {d.line} of {d.lines} · tick {d.clock}</span>
        <span className="flex-1" />
        {d.status === 'running' ? (
          <button title="Halt" aria-label="Halt" onClick={() => act('halt')} className="p-1 rounded bg-zinc-800 hover:bg-zinc-700">
            <Pause className="w-3 h-3" />
          </button>
        ) : (
          <button title="Run" aria-label="Run" onClick={() => act('run')} className="p-1 rounded bg-zinc-800 hover:bg-zinc-700">
            <Play className="w-3 h-3" />
          </button>
        )}
        <button title="Run one instruction" aria-label="Step" onClick={() => act('step')} className="p-1 rounded bg-zinc-800 hover:bg-zinc-700">
          <StepForward className="w-3 h-3" />
        </button>
        <button title="Start again from the first line, with empty registers" aria-label="Restart" onClick={() => act('restart')} className="p-1 rounded bg-zinc-800 hover:bg-zinc-700">
          <RotateCcw className="w-3 h-3" />
        </button>
      </div>
      {d.message && <p className="text-red-300">Line {d.line}: {d.message}</p>}
      {entity.programText && (
        <div ref={box} aria-label="Running program" className="relative max-h-56 overflow-auto rounded border border-zinc-800 font-mono leading-5 py-1">
          {code.map((line, i) => (
            <div key={i} aria-current={i + 1 === d.line ? 'step' : undefined} className={`flex gap-2 h-5 whitespace-pre border-l-2 ${i + 1 === d.line ? `${MARK[d.status]} text-zinc-50` : 'border-transparent text-zinc-400'}`}>
              <span className="w-7 shrink-0 text-right text-zinc-600 select-none">{i + 1}</span>
              <span>{line}</span>
            </div>
          ))}
        </div>
      )}
      {d.registers.length > 0 && (
        <div className="grid grid-cols-2 gap-x-3 font-mono text-zinc-300">
          {d.registers.map((r) => (
            <span key={r.name} className="truncate">
              <span className="text-zinc-500">{r.name}</span> {r.text}
            </span>
          ))}
        </div>
      )}
      {d.outputs.length > 0 && (
        <div className="grid grid-cols-2 gap-x-3 font-mono text-amber-200/90">
          {d.outputs.map((r) => (
            <span key={r.name} className="truncate">
              <span className="text-zinc-500">{r.name}</span> {r.text}
            </span>
          ))}
        </div>
      )}
      <p className="text-zinc-600">The marked line is the one the processor is at. Edit the program with double-click. The logistic network channel is not simulated yet.</p>
    </div>
  );
};

export { isProgrammable };
