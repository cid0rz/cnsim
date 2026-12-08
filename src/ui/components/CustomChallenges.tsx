import { readZip } from '../../core/zip.js';
import { SOLUTION_ENTRY } from '../../core/solution-file.js';
import React, { useState } from 'react';
import { StoredChallenge } from '../../core/challenge.js';
import { CheckCircle2, Link2, Download, Pencil, Trash2, Plus, Upload } from 'lucide-react';

interface Props {
  challenges: StoredChallenge[];
  activeId: string | null;
  solved: string[];
  onPlay: (c: StoredChallenge) => void;
  onNew: () => void;
  onEdit: (c: StoredChallenge) => void;
  onShare: (c: StoredChallenge) => void;
  onDownload: (c: StoredChallenge) => void;
  onDelete: (c: StoredChallenge) => void;
  /** Keeps a pasted or opened challenge; returns what is wrong with it. */
  onImport: (text: string) => string | undefined;
}

/** The challenges made here or received from others. */
export const CustomChallenges: React.FC<Props> = ({ challenges, activeId, solved, onPlay, onNew, onEdit, onShare, onDownload, onDelete, onImport }) => {
  const [importing, setImporting] = useState(false);
  const [pasted, setPasted] = useState('');
  const [problem, setProblem] = useState<string>();
  const take = (text: string) => {
    const wrong = onImport(text);
    setProblem(wrong);
    if (!wrong) {
      setPasted('');
      setImporting(false);
    }
  };
  const action = 'p-1 rounded text-zinc-500 hover:text-zinc-100 hover:bg-zinc-700';

  return (
    <div className="space-y-1">
      <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">Made by players</div>
      {challenges.map((c) => (
        <div
          key={c.def.id}
          data-challenge={c.def.id}
          className={`flex items-center gap-1 rounded border pr-1 text-xs ${c.def.id === activeId ? 'bg-amber-500/15 border-amber-500/60' : 'bg-zinc-800/50 border-zinc-800'}`}
        >
          <button onClick={() => onPlay(c)} title={`Play “${c.def.title}” (${c.def.difficulty})`} className="flex-1 min-w-0 flex items-center gap-2 px-2 py-1.5 text-left hover:bg-zinc-800 rounded">
            {solved.includes(c.def.id) ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> : <span className="w-3.5 h-3.5 rounded-full border border-zinc-600 shrink-0" />}
            <span className="truncate">{c.def.title}</span>
          </button>
          <button onClick={() => onShare(c)} title="Copy a link to share it" className={action}>
            <Link2 className="w-3.5 h-3.5" />
          </button>
          <button onClick={() => onDownload(c)} title="Download it as a file" className={action}>
            <Download className="w-3.5 h-3.5" />
          </button>
          <button onClick={() => onEdit(c)} title={c.solution ? 'Edit it, on the board you made it on' : 'Edit it: its pieces and tests, without a solution'} className={action}>
            <Pencil className="w-3.5 h-3.5" />
          </button>
          <button onClick={() => onDelete(c)} title="Delete it" className={`${action} hover:!text-red-400`}>
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
      <div className="flex gap-1">
        <button
          onClick={onNew}
          title="Make a challenge from the test cases of the board on screen"
          className="flex-1 flex items-center justify-center gap-1 py-1 rounded border border-dashed border-zinc-700 text-xs text-zinc-400 hover:text-zinc-200 hover:border-zinc-500"
        >
          <Plus className="w-3 h-3" /> New challenge
        </button>
        <button
          onClick={() => setImporting(!importing)}
          aria-expanded={importing}
          className="flex-1 flex items-center justify-center gap-1 py-1 rounded border border-dashed border-zinc-700 text-xs text-zinc-400 hover:text-zinc-200 hover:border-zinc-500"
        >
          <Upload className="w-3 h-3" /> Import
        </button>
      </div>
      {importing && (
        <div className="space-y-1 rounded border border-zinc-700 p-2 text-[11px]">
          <textarea
            aria-label="Challenge link or code"
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            rows={3}
            placeholder="Paste a challenge link or code"
            className="w-full bg-zinc-800 border border-zinc-700 rounded px-2 py-1 font-mono outline-none focus:border-amber-500"
          />
          <div className="flex items-center gap-2">
            <button onClick={() => take(pasted)} disabled={!pasted.trim()} className="px-2 py-1 rounded bg-amber-600 hover:bg-amber-500 text-zinc-950 font-semibold disabled:opacity-40">
              Add
            </button>
            <label className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 cursor-pointer">
              Open a file…
              <input
                type="file"
                accept=".json,.txt,.zip,application/json,application/zip"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  if (file.size > 8 * 1048576) return setProblem('That file is too large to be a challenge.');
                  if (/\.zip$/i.test(file.name)) {
                    // a downloaded solution: the challenge and the solution are in it
                    file.arrayBuffer().then(
                      (buffer) => {
                        try {
                          const inside = readZip(new Uint8Array(buffer));
                          const entry = inside.get(SOLUTION_ENTRY) ?? [...inside].find(([name]) => /\.json$/i.test(name))?.[1];
                          if (!entry) return setProblem('There is no challenge or solution in this zip.');
                          take(new TextDecoder().decode(entry));
                        } catch (err) {
                          setProblem((err as Error).message);
                        }
                      },
                      () => setProblem('The file could not be read.')
                    );
                    return;
                  }
                  file.text().then(take, () => setProblem('The file could not be read.'));
                }}
              />
            </label>
          </div>
          {problem && <p className="text-red-300">{problem}</p>}
        </div>
      )}
    </div>
  );
};
