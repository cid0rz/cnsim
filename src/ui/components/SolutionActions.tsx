import React, { useState } from 'react';
import { Download, FolderOpen, Loader2, Save, Trash2 } from 'lucide-react';
import type { Store } from '../../core/board-store.js';
import { listSlots, saveSlot, SolutionSlot } from '../../core/solution-file.js';
import { formatDateTime } from '../../core/dates.js';

const button = 'flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 disabled:opacity-40 disabled:hover:bg-zinc-800';

interface Props {
  store: Store;
  challengeId: string;
  /** The board on screen passed the tests the last time they ran, and has not changed since. */
  passed: boolean;
  /** The tests ran on this board as it is now (passing or not). */
  current: boolean;
  onDownload: () => Promise<void>;
  /** A solution kept now, from the board on screen. */
  makeSlot: () => SolutionSlot;
  onLoad: (slot: SolutionSlot) => void;
}

const describe = (s: SolutionSlot) =>
  `${s.summary.combinators} combinator${s.summary.combinators === 1 ? '' : 's'}, ${s.summary.width} × ${s.summary.height}${s.summary.reaction !== undefined ? `, reacts in ${s.summary.reaction}` : ''}`;

/** Under a challenge's figures: download the solution, and keep it in one of three places. */
export const SolutionActions: React.FC<Props> = ({ store, challengeId, passed, current, onDownload, makeSlot, onLoad }) => {
  const [changes, setChanges] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const slots = React.useMemo(() => listSlots(store, challengeId), [store, challengeId, changes]);

  const put = (i: number, slot: SolutionSlot | null) => {
    try {
      saveSlot(store, challengeId, i, slot);
      setChanges((n) => n + 1);
      setProblem(null);
    } catch (e) {
      setProblem((e as Error).message);
    }
  };
  const why = passed ? undefined : current ? 'The tests do not pass yet' : 'Run the tests on the board as it is now first';

  return (
    <div className="space-y-2 text-[11px]">
      {passed && (
        <button
          disabled={busy}
          onClick={() => {
            setBusy(true);
            onDownload()
              .catch((e) => setProblem((e as Error).message))
              .finally(() => setBusy(false));
          }}
          title="A zip with a picture of the figures, a picture of the board, and the challenge with your solution, which another CNSim opens with Import"
          className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded bg-sky-700 hover:bg-sky-600 text-white font-semibold disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} Download the solution
        </button>
      )}
      <div className="rounded border border-zinc-800 p-2 space-y-1">
        <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">Saved solutions</div>
        {slots.map((slot, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <span className="w-4 text-zinc-500 font-mono">{i + 1}</span>
            <span className="flex-1 min-w-0 truncate" title={slot ? `Saved ${formatDateTime(slot.savedAt)}` : undefined}>
              {slot ? describe(slot) : <span className="text-zinc-600">empty</span>}
            </span>
            {slot && (
              <button className={button} onClick={() => onLoad(slot)} title="Puts this solution on the board (Ctrl+Z brings the board back)">
                <FolderOpen className="w-3 h-3" /> Load
              </button>
            )}
            <button
              className={button}
              disabled={!passed}
              onClick={() => (!slot || confirm(`Save over solution ${i + 1}?`)) && put(i, makeSlot())}
              title={why ?? (slot ? 'Puts the board on screen here, over this one' : 'Keeps the board on screen here')}
            >
              <Save className="w-3 h-3" /> Save
            </button>
            {slot && (
              <button className={button} onClick={() => confirm(`Forget solution ${i + 1}? This cannot be undone.`) && put(i, null)} title="Forget this one" aria-label={`Forget solution ${i + 1}`}>
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
        ))}
        {!passed && <p className="text-zinc-500">{why}: a solution is saved once it passes.</p>}
        {problem && <p className="text-red-400">{problem}</p>}
      </div>
    </div>
  );
};
