import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, BookOpen, Upload, ChevronDown, ChevronRight, Copy, FileText, Gamepad2, Package, Plus, Trash2, X } from 'lucide-react';
import type { Store } from '../../core/board-store.js';
import { encodeBlueprintString } from '../../core/blueprint/decoder.js';
import { DocumentNode, listNodes, openDocument, Path } from '../../core/blueprint/workbench/document.js';
import { layoutOf } from '../../core/blueprint/workbench/layout.js';
import { addToLibrary, LibraryEntry, LibrarySource, librarySize, listLibrary, moveInLibrary, removeFromLibrary } from '../../core/blueprint/library.js';
import { Item, itemLabel } from './workbench/shared.js';
import { measureBlueprint } from '../../core/metrics.js';
import { FiguresSection } from './MetricsCard.js';
import { formatDateTime } from '../../core/dates.js';

interface Props {
  store: Store;
  /** The board as a blueprint string; null when it is empty. */
  boardString: () => string | null;
  /** Replaces the board with a blueprint. */
  onOpenOnBoard: (text: string) => void;
  /** Puts a blueprint in the hand to place on the board. */
  onPlace: (text: string) => void;
  /** Opens an entry in the workbench, to be kept back in its place. */
  onWorkbench: (text: string, id: string) => void;
  /** Puts a blueprint or book in the player's cursor in Factorio; unset while the game is not connected. */
  onSendToGame?: (text: string) => void;
  /** Shows the board as a blueprint string to copy into the game. */
  onExportBoard: () => void;
  onClose: () => void;
}

const button = 'flex items-center gap-1.5 px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 disabled:opacity-40 disabled:hover:bg-zinc-800';
const KIND_NAME = { blueprint: 'Blueprint', blueprint_book: 'Book', upgrade_planner: 'Upgrade planner', deconstruction_planner: 'Deconstruction planner' } as const;
const FROM: Record<LibrarySource, string> = { game: 'from the game', paste: 'pasted', board: 'from the board', workbench: 'from the workbench' };
/** The browser keeps about five million characters for the whole app. */
const BROWSER_ROOM = 5_000_000;

const nodesOf = (entry: LibraryEntry): DocumentNode[] => {
  try {
    return listNodes(openDocument(entry.text));
  } catch {
    return [];
  }
};
const samePath = (a: Path, b: Path) => a.length === b.length && a.every((v, i) => v === b[i]);
const stringOf = (node: DocumentNode) => encodeBlueprintString({ [node.kind]: node.data } as any);

/** A drawing of where a blueprint's entities and tiles are. */
const Thumbnail: React.FC<{ bp: any }> = ({ bp }) => {
  const layout = useMemo(() => layoutOf(bp), [bp]);
  const { x0, y0, x1, y1 } = layout.bounds;
  const w = Math.max(x1 - x0, 1);
  const h = Math.max(y1 - y0, 1);
  if (!layout.boxes.length && !layout.tiles.length) return <p className="text-zinc-500">This blueprint is empty.</p>;
  return (
    <svg viewBox={`${x0 - 0.5} ${y0 - 0.5} ${w + 1} ${h + 1}`} className="w-full h-56 bg-zinc-950 rounded border border-zinc-800" preserveAspectRatio="xMidYMid meet" aria-label="Drawing of the blueprint">
      {layout.tiles.slice(0, 20000).map((t, i) => (
        <rect key={`t${i}`} x={t.x} y={t.y} width={1} height={1} className="fill-zinc-800" />
      ))}
      {layout.boxes.slice(0, 20000).map((b) => (
        <rect key={b.n} x={b.x0 + 0.08} y={b.y0 + 0.08} width={b.x1 - b.x0 - 0.16} height={b.y1 - b.y0 - 0.16} rx={0.15} className={/combinator|lamp|display|pole|substation/.test(b.name) ? 'fill-amber-500/80' : 'fill-sky-500/60'}>
          <title>{itemLabel(b.name)}</title>
        </rect>
      ))}
    </svg>
  );
};

/** What a blueprint holds, most first. */
const partsOf = (bp: any): [string, number][] => {
  const count = new Map<string, number>();
  for (const e of bp.entities ?? []) count.set(e.name, (count.get(e.name) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]);
};

const COMBINATOR = /^(arithmetic|decider|selector|constant)-combinator$/;

/** What the blueprints of a book hold, all together. */
const BookTotals: React.FC<{ nodes: DocumentNode[] }> = ({ nodes }) => {
  const prints = nodes.filter((n) => n.kind === 'blueprint');
  const entities = prints.flatMap((n) => (n.data.entities ?? []) as { name: string }[]);
  return (
    <p className="text-zinc-400">
      {prints.length} blueprint{prints.length === 1 ? '' : 's'} with <b className="text-zinc-200">{entities.filter((e) => COMBINATOR.test(e.name)).length}</b> combinators and {entities.length} entities in all. Pick one for its figures.
    </p>
  );
};

/** The app's own blueprint library (B): what was sent from the game, pasted or kept from the board. */
export const LibraryModal: React.FC<Props> = ({ store, boardString, onOpenOnBoard, onPlace, onWorkbench, onSendToGame, onExportBoard, onClose }) => {
  const [changes, setChanges] = useState(0);
  const entries = useMemo(() => listLibrary(store), [store, changes]);
  const [picked, setPicked] = useState<{ id: string; path: Path } | null>(() => (entries[0] ? { id: entries[0].id, path: [] } : null));
  const [open, setOpen] = useState<Set<string>>(() => new Set(entries[0] ? [entries[0].id] : []));
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === 'Escape' || ((e.key === 'b' || e.key === 'B') && !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !e.ctrlKey && !e.metaKey && !e.altKey)) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const entry = entries.find((e) => e.id === picked?.id);
  const nodes = useMemo(() => (entry ? nodesOf(entry) : []), [entry?.text]);
  const node = nodes.find((n) => picked && samePath(n.path, picked.path)) ?? nodes[0];
  const used = librarySize(store);

  const pick = (id: string, path: Path = []) => {
    setPicked({ id, path });
    setCopied(false);
  };
  const add = (source: string | null, from: LibrarySource) => {
    if (!source?.trim()) return setMessage({ text: from === 'board' ? 'The board is empty.' : 'Paste a blueprint string first.', bad: true });
    try {
      const { entry: added, existed } = addToLibrary(store, source, from, Date.now());
      setChanges((n) => n + 1);
      pick(added.id);
      setOpen((o) => new Set(o).add(added.id));
      setText('');
      setAdding(false);
      setMessage({ text: existed ? `“${added.label}” was already in the library: it is at the top now.` : `“${added.label}” is in the library.` });
    } catch (e) {
      setMessage({ text: (e as Error).message, bad: true });
    }
  };
  const remove = (e: LibraryEntry) => {
    if (!confirm(`Remove “${e.label}” from the library? This cannot be undone.`)) return;
    try {
      removeFromLibrary(store, e.id);
      setChanges((n) => n + 1);
      if (picked?.id === e.id) setPicked(null);
      setMessage(null);
    } catch (err) {
      setMessage({ text: (err as Error).message, bad: true });
    }
  };
  const move = (e: LibraryEntry, delta: -1 | 1) => {
    try {
      moveInLibrary(store, e.id, delta);
      setChanges((n) => n + 1);
    } catch (err) {
      setMessage({ text: (err as Error).message, bad: true });
    }
  };
  const copy = (value: string) =>
    Promise.resolve(navigator.clipboard?.writeText(value) ?? Promise.reject()).then(
      () => setCopied(true),
      () => setMessage({ text: 'Could not access the clipboard.', bad: true })
    );

  const isBlueprint = node?.kind === 'blueprint';
  const hasEntities = isBlueprint && !!node.data.entities?.length;
  const nodeText = node ? stringOf(node) : '';
  const parts = isBlueprint ? partsOf(node.data) : [];
  const inside = node && node.kind === 'blueprint_book' ? nodes.filter((n) => n.path.length > node.path.length && samePath(n.path.slice(0, node.path.length), node.path)) : [];

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label="Blueprint library" className="bg-zinc-900 border border-zinc-600 rounded-lg shadow-2xl w-full max-w-4xl h-[80vh] flex flex-col text-zinc-100 text-xs">
        <div className="flex items-center gap-2 border-b border-zinc-700 px-4 py-2">
          <BookOpen className="w-4 h-4 text-amber-400" />
          <h2 className="font-bold text-sm text-amber-300">Blueprint library</h2>
          <div className="flex-1" />
          <button className={button} onClick={() => { setAdding((a) => !a); setTimeout(() => area.current?.focus()); }}>
            <Plus className="w-3.5 h-3.5" /> Paste a string
          </button>
          <button className={button} onClick={onExportBoard} title="The board as a blueprint string, to paste into the game">
            <Upload className="w-3.5 h-3.5" /> Export the board
          </button>
          <button className={button} onClick={() => add(boardString(), 'board')} title="Keeps the board on screen as a blueprint">
            <Plus className="w-3.5 h-3.5" /> Add the board
          </button>
          <button onClick={onClose} title="Close (B or Esc)" aria-label="Close the library" className="p-1 rounded hover:bg-zinc-700 text-zinc-400">
            <X className="w-4 h-4" />
          </button>
        </div>
        {adding && (
          <div className="p-3 border-b border-zinc-800 space-y-2">
            <textarea
              ref={area}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="0eNq…  a blueprint, a book or a planner"
              aria-label="Blueprint string to add"
              spellCheck={false}
              className="w-full h-24 bg-zinc-950 border border-zinc-700 rounded px-2 py-1 font-mono text-[11px] outline-none focus:border-amber-500"
            />
            <button className="px-3 py-1 rounded bg-amber-600 hover:bg-amber-500 text-zinc-950 font-semibold" onClick={() => add(text, 'paste')}>
              Add to the library
            </button>
          </div>
        )}
        {message && (
          <div role="status" className={`px-4 py-1.5 border-b border-zinc-800 ${message.bad ? 'text-red-400' : 'text-emerald-400'}`}>
            {message.text}
          </div>
        )}

        <div className="flex-1 min-h-0 flex">
          <nav aria-label="Library" className="w-72 shrink-0 border-r border-zinc-800 overflow-y-auto py-1">
            {!entries.length && (
              <p className="text-zinc-500 p-3 leading-relaxed">
                The library is empty. In Factorio, open a blueprint or a book and press <b className="text-zinc-300">Send to library</b> next to its window, or hold it and press <b className="text-zinc-300">Ctrl+Alt+V</b>, while the app is connected: it lands here. From the game's library, pick it up first. You can also paste a string or add the board.
              </p>
            )}
            {entries.map((e) => {
              const expanded = open.has(e.id) && e.kind === 'blueprint_book';
              const inner = expanded ? nodesOf(e).slice(1) : [];
              return (
                <div key={e.id}>
                  <div className={`flex items-center gap-1 pr-2 ${picked?.id === e.id && !picked.path.length ? 'bg-zinc-800' : 'hover:bg-zinc-800/60'}`}>
                    <button
                      type="button"
                      aria-label={expanded ? 'Fold the book' : 'Unfold the book'}
                      disabled={e.kind !== 'blueprint_book'}
                      onClick={() => setOpen((o) => { const n = new Set(o); n.has(e.id) ? n.delete(e.id) : n.add(e.id); return n; })}
                      className="p-1 text-zinc-500 disabled:invisible"
                    >
                      {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    </button>
                    <button type="button" onClick={() => pick(e.id)} className="flex-1 min-w-0 text-left py-1.5">
                      <div className={`truncate ${e.kind === 'blueprint_book' ? 'font-semibold' : ''} ${picked?.id === e.id && !picked.path.length ? 'text-amber-300' : ''}`}>{e.label}</div>
                      <div className="text-[10px] text-zinc-500">
                        {KIND_NAME[e.kind]}
                        {e.kind === 'blueprint_book' && ` · ${e.blueprints} blueprint${e.blueprints === 1 ? '' : 's'}`} · {FROM[e.from] ?? ''}
                      </div>
                    </button>
                  </div>
                  {inner.map((n) => (
                    <button
                      key={n.path.join('.')}
                      type="button"
                      onClick={() => pick(e.id, n.path)}
                      style={{ paddingLeft: 24 + n.path.length * 12 }}
                      className={`block w-full text-left truncate pr-2 py-1 ${picked?.id === e.id && samePath(picked.path, n.path) ? 'bg-zinc-800 text-amber-300' : 'hover:bg-zinc-800/60'} ${n.kind === 'blueprint' ? '' : 'text-zinc-400 font-semibold'}`}
                    >
                      {n.label}
                    </button>
                  ))}
                </div>
              );
            })}
          </nav>

          <section className="flex-1 min-w-0 overflow-y-auto p-4 space-y-3">
            {!entry || !node ? (
              <p className="text-zinc-500">{entries.length ? 'Pick something in the library.' : ''}</p>
            ) : (
              <>
                <div>
                  <h3 className="text-sm font-semibold text-zinc-100 truncate">{node.label}</h3>
                  <p className="text-zinc-500">
                    {KIND_NAME[node.kind]}
                    {node.path.length ? ` in “${entry.label}”` : ` · added ${formatDateTime(entry.addedAt)}, ${FROM[entry.from] ?? ''}`}
                  </p>
                  {node.data.description && <p className="text-zinc-400 mt-1 whitespace-pre-line">{String(node.data.description)}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {isBlueprint && (
                    <>
                      <button className={button} disabled={!hasEntities} onClick={() => onOpenOnBoard(nodeText)} title="Replaces the board with this blueprint (Ctrl+Z brings it back)">
                        Open on board
                      </button>
                      <button className={button} disabled={!hasEntities} onClick={() => onPlace(nodeText)} title="Puts it in your hand to place on the board">
                        Place
                      </button>
                    </>
                  )}
                  <button className={button} onClick={() => onWorkbench(entry.text, entry.id)} title="Opens the whole entry in the workbench; Keep in library puts the changes back here">
                    <Package className="w-3.5 h-3.5" /> Workbench
                  </button>
                  <button className={button} disabled={!onSendToGame} onClick={() => onSendToGame?.(nodeText)} title={onSendToGame ? 'Puts it in your cursor in Factorio' : 'Connect the game first (Game tab)'}>
                    <Gamepad2 className="w-3.5 h-3.5" /> Send to game
                  </button>
                  <button className={button} onClick={() => copy(nodeText)}>
                    <Copy className="w-3.5 h-3.5" /> {copied ? 'Copied' : 'Copy string'}
                  </button>
                  {!node.path.length && (
                    <>
                      <span className="flex-1" />
                      <button className={button} disabled={entries[0] === entry} onClick={() => move(entry, -1)} title="Move up" aria-label="Move up">
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button className={button} disabled={entries[entries.length - 1] === entry} onClick={() => move(entry, 1)} title="Move down" aria-label="Move down">
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button className={button} onClick={() => remove(entry)} title="Remove from the library" aria-label="Remove from the library">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
                {isBlueprint && <Thumbnail bp={node.data} />}
                {isBlueprint && parts.length > 0 && (
                  <ul className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-zinc-300">
                    {parts.slice(0, 24).map(([name, n]) => (
                      <li key={name} className="flex justify-between gap-2">
                        <span className="min-w-0"><Item name={name} /></span>
                        <span className="text-zinc-500 tabular-nums">{n}</span>
                      </li>
                    ))}
                    {parts.length > 24 && <li className="text-zinc-500">and {parts.length - 24} more kinds</li>}
                  </ul>
                )}
                {hasEntities && <FiguresSection compute={() => measureBlueprint(node.data)} of={node.data} defaultOpen title="Figures: size, timing and run cost" />}
                {node.kind === 'blueprint_book' && <BookTotals nodes={inside} />}
                {node.kind === 'blueprint_book' && (
                  <ul className="space-y-0.5">
                    {inside.map((n) => (
                      <li key={n.path.join('.')} style={{ paddingLeft: (n.path.length - node.path.length - 1) * 12 }}>
                        <button type="button" className={`flex items-center gap-1.5 hover:text-amber-300 ${n.kind === 'blueprint' ? '' : 'text-zinc-400 font-semibold'}`} onClick={() => { pick(entry.id, n.path); setOpen((o) => new Set(o).add(entry.id)); }}>
                          <FileText className="w-3 h-3 text-zinc-500" /> {n.label}
                        </button>
                      </li>
                    ))}
                    {!inside.length && <li className="text-zinc-500">The book is empty.</li>}
                  </ul>
                )}
              </>
            )}
          </section>
        </div>
        <div className="px-4 py-1.5 border-t border-zinc-800 text-[10px] text-zinc-500 flex gap-3">
          <span className="flex-1">
            Kept in this browser. In Factorio, Send to library (next to the blueprint windows) or Ctrl+Alt+V sends a blueprint or book here; Factorio's own library file cannot be read.
          </span>
          <span className={used > BROWSER_ROOM * 0.6 ? 'text-amber-400' : ''}>{(used / 1_000_000).toFixed(used < 100_000 ? 2 : 1)} of about {BROWSER_ROOM / 1_000_000} MB used</span>
        </div>
      </div>
    </div>
  );
};
