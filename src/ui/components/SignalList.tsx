import React, { useState } from 'react';
import { SimulationWorld, WorldSnapshot } from '../../core/engine/simulation-world.js';
import { BaseEntity } from '../../core/entities/base-entity.js';
import { SignalID, SignalMap, parseSignalKey } from '../../core/types/signal.js';
import { signalDisplay } from '../../core/types/signal-catalog.js';
import { SeenSignals } from '../../debugger/seen.js';
import { SignalIcon } from './SignalPicker.js';
import { ChevronDown, ChevronRight, LineChart } from 'lucide-react';

/** What each entity's places have carried, for as long as the entity is on the board. */
const memory = new WeakMap<BaseEntity, SeenSignals>();
/** The lists folded away, by place: it holds from one entity to the next. */
const folded = new Set<string>();

interface Props {
  world: SimulationWorld;
  entity: BaseEntity;
  /** Which pin or output of the entity this lists. */
  place: string;
  signals: SignalMap;
  /** The same at a past moment, to list from the start what has been there. */
  at: (s: WorldSnapshot) => SignalMap;
  onProbe?: (s: SignalID) => void;
  empty?: string;
}

/**
 * The signals on a pin or an output. A signal keeps its line once it has appeared, at 0 while it is
 * away, so that nothing under the pointer moves; the list folds, and scrolls when it is long.
 */
export const SignalList: React.FC<Props> = ({ world, entity, place, signals, at, onProbe, empty }) => {
  const [, redraw] = useState(0);
  let seen = memory.get(entity);
  if (!seen) memory.set(entity, (seen = new SeenSignals()));
  seen.update(place, world.getHistory(), at);
  const keys = seen.add(place, signals);
  if (!keys.length) return <div className="px-2 py-1 text-[11px] text-zinc-600 italic">{empty ?? 'no signals'}</div>;

  const open = !folded.has(place);
  const away = keys.filter((key) => !signals[key]).length;
  return (
    <div>
      <div className="flex items-center justify-between px-2 text-[10px] text-zinc-500">
        <button
          onClick={() => {
            if (open) folded.add(place);
            else folded.delete(place);
            redraw((n) => n + 1);
          }}
          aria-expanded={open}
          className="flex items-center gap-1 hover:text-zinc-200"
        >
          {open ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
          {keys.length} signal{keys.length === 1 ? '' : 's'}
        </button>
        {/* kept in place while hidden, so that the line does not change */}
        <button
          onClick={() => {
            seen.forget(place, signals);
            redraw((n) => n + 1);
          }}
          title="Drop the lines of the signals that are not there now"
          className={`hover:text-zinc-200 ${away ? '' : 'invisible'}`}
        >
          clear idle
        </button>
      </div>
      {open && (
        <div className="max-h-44 overflow-y-auto">
          {keys.map((key) => {
            const signal = parseSignalKey(key);
            const count = signals[key] ?? 0;
            return (
              <div key={key} data-signal={key} className="group flex items-center gap-1.5 px-2 py-0.5 hover:bg-zinc-800/60 text-[11px]">
                <SignalIcon signal={signal} size={16} />
                <span className={`flex-1 truncate ${count ? 'text-zinc-300' : 'text-zinc-600'}`}>{signalDisplay(signal).label}</span>
                <span className={`font-mono tabular-nums ${count < 0 ? 'text-red-300' : count ? 'text-zinc-100' : 'text-zinc-600'}`}>{count.toLocaleString()}</span>
                {onProbe && (
                  <button title="Add to logic analyzer" onClick={() => onProbe(signal)} className="opacity-0 group-hover:opacity-100 text-amber-400 hover:text-amber-300">
                    <LineChart className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
