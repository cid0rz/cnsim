import React, { useEffect, useMemo, useReducer, useState } from 'react';
import { Pause, Play, RotateCcw, StepForward } from 'lucide-react';
import { isProgrammable, Programmable } from '../../core/mods/scripted.js';
import type { BaseEntity } from '../../core/entities/base-entity.js';

/** The program of an entity that runs one, as text with the mistakes of each line pointed out. */
export const ProgramEditor: React.FC<{ entity: BaseEntity & Programmable; edit: (fn: () => void) => void }> = ({ entity, edit }) => {
  const [text, setText] = useState(entity.programText);
  useEffect(() => setText(entity.programText), [entity]);
  const problems = useMemo(() => entity.check(text), [entity, text]);
  const rows = text.split('\n').length;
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
      <div className="flex rounded border border-zinc-700 bg-zinc-950 focus-within:border-amber-500 font-mono text-[12px] leading-5 max-h-72 overflow-auto">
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
      <p className="text-zinc-600">Edit the program with double-click. Vector instructions and memory channels are not simulated yet.</p>
    </div>
  );
};

export { isProgrammable };
