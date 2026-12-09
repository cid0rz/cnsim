import React, { useEffect, useRef, useState } from 'react';
import { Download, FolderOpen, Save, Trash2, X } from 'lucide-react';
import { deleteSave, listSaves, SavedBoard, Store } from '../../core/board-store.js';
import { boardFileName, downloadText } from '../download.js';
import type { Measure } from '../../core/metrics.js';
import { FiguresSection } from './MetricsCard.js';
import { formatDateTime } from '../../core/dates.js';

interface Props {
  store: Store;
  /** The name the board on screen was last saved or opened as. */
  currentName?: string;
  /** The board on screen as saved text. */
  current: (name?: string) => string;
  /** Saves under a name; returns what went wrong. */
  onSave: (name: string) => string | undefined;
  /** Replaces the board on screen; throws when the text is not a board. */
  onLoad: (data: string, name?: string) => void;
  /** Measures the board on screen; unset when it is empty. */
  figures?: () => Measure;
  onClose: () => void;
}

const button = 'flex items-center gap-1.5 px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 disabled:opacity-40';

/** Named saves in the browser, and boards as files. */
export const BoardsModal: React.FC<Props> = ({ store, currentName, current, onSave, onLoad, figures, onClose }) => {
  const [name, setName] = useState(currentName ?? '');
  const [error, setError] = useState<string | null>(null);
  const [, setChanges] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const saves = listSaves(store);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = () => {
    const wanted = name.trim();
    if (!wanted) return;
    if (wanted !== currentName && saves.some((s) => s.name === wanted) && !confirm(`Replace the saved board “${wanted}”?`)) return;
    setError(onSave(wanted) ?? null);
    setChanges((n) => n + 1);
  };
  const load = (data: string, as?: string) => {
    try {
      onLoad(data, as);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const remove = (s: SavedBoard) => {
    if (!confirm(`Delete the saved board “${s.name}”? This cannot be undone.`)) return;
    try {
      deleteSave(store, s.name);
      setError(null);
    } catch {
      setError('Could not delete it: browser storage is blocked or full.');
    }
    setChanges((n) => n + 1);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="bg-zinc-900 border border-zinc-600 rounded-lg shadow-2xl w-full max-w-xl flex flex-col text-zinc-100 text-xs max-h-[88vh]">
        <div className="flex items-center border-b border-zinc-700 px-4 py-2">
          <h2 className="font-bold text-sm text-amber-300">Boards</h2>
          <div className="flex-1" />
          <button onClick={onClose} title="Close (Esc)" className="p-1 rounded hover:bg-zinc-700 text-zinc-400">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 space-y-3 border-b border-zinc-800">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Name for the board on screen"
              maxLength={80}
              className="flex-1 min-w-0 bg-zinc-950 border border-zinc-700 rounded px-2 py-1 outline-none focus:border-amber-500"
            />
            <button type="submit" disabled={!name.trim()} className="flex items-center gap-1.5 px-3 py-1 rounded bg-amber-600 hover:bg-amber-500 text-zinc-950 font-semibold disabled:opacity-40">
              <Save className="w-3.5 h-3.5" /> Save
            </button>
          </form>
          <div className="flex flex-wrap gap-2">
            <button className={button} onClick={() => downloadText(boardFileName(name || 'board'), current(name.trim() || undefined))}>
              <Download className="w-3.5 h-3.5" /> Download as a file
            </button>
            <button className={button} onClick={() => file.current?.click()}>
              <FolderOpen className="w-3.5 h-3.5" /> Open a file…
            </button>
            <input
              ref={file}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={async (e) => {
                const chosen = e.target.files?.[0];
                e.target.value = ''; // so that the same file can be opened again
                if (chosen) load(await chosen.text());
              }}
            />
          </div>
          {figures && <FiguresSection compute={figures} of={null} title="Figures of the board on screen: size, timing and run cost" />}
          <p className="text-zinc-500">Saved boards live in this browser and keep the circuit, test cases, probes and breakpoints. A file is a copy you can keep or move elsewhere.</p>
          {error && <p className="text-red-400">{error}</p>}
        </div>
        <div className="p-2 overflow-y-auto min-h-24">
          {!saves.length && <p className="text-zinc-500 p-2">No saved boards yet.</p>}
          {saves.map((s) => (
            <div key={s.name} className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-zinc-800/60">
              <div className="flex-1 min-w-0">
                <div className="truncate font-semibold">
                  {s.name}
                  {s.name === currentName && <span className="ml-2 text-[10px] font-normal text-amber-400">on screen</span>}
                </div>
                <div className="text-zinc-500 text-[10px]">
                  {formatDateTime(s.savedAt)}
                  {s.kept === 'replaced' && ' · kept when a share link was opened'}
                  {s.kept === 'unreadable' && ' · could not be read; download it to look at it'}
                  {s.kept === 'set-aside' && ' · set aside after a problem'}
                </div>
              </div>
              {s.kept !== 'unreadable' && (
                // a copy kept by the app is not a save to write over
                <button className={button} title="Replaces the board on screen (Ctrl+Z restores it)" onClick={() => load(s.data, s.kept ? undefined : s.name)}>
                  Open
                </button>
              )}
              <button className={button} title="Download as a file" onClick={() => downloadText(boardFileName(s.name), s.data)}>
                <Download className="w-3.5 h-3.5" />
              </button>
              <button className={button} title="Delete" onClick={() => remove(s)}>
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
