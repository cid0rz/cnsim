import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Redo2, Undo2, X } from 'lucide-react';
import { documentString, DocumentNode, listNodes, openDocument, Path } from '../../../core/blueprint/workbench/document.js';
import { contentsOf } from '../../../core/blueprint/workbench/contents.js';
import { NO_ORDER_CHANGES, OrderOptions } from '../../../core/blueprint/workbench/order.js';
import type { BlueprintRoot } from '../../../core/blueprint/decoder.js';
import { moveInBook, removeFromBook, replaceNode, setDetails } from '../../../core/blueprint/workbench/edit.js';
import { layoutOf, usersOf } from '../../../core/blueprint/workbench/layout.js';
import { ContentsPanel } from './ContentsPanel.js';
import { DetailsTab } from './DetailsTab.js';
import { CompareTab } from './CompareTab.js';
import { LayoutTab } from './LayoutTab.js';
import { TileTab } from './TileTab.js';
import { ReplaceTab } from './ReplaceTab.js';
import { TextTab } from './TextTab.js';
import { OrderTab } from './OrderTab.js';
import { Button, field } from './shared.js';

export interface WorkbenchProps {
  isOpen: boolean;
  onClose: () => void;
  /** The board, and its selection, as blueprint strings; null when empty. */
  boardString: () => string | null;
  selectionString: () => string | null;
  /** The last area or blueprint that arrived from the game. */
  gameString?: string;
  onPlace: (blueprint: string) => void;
  onOpenOnBoard: (blueprint: string) => void;
  onSendToGame?: (blueprint: string) => void;
  /** A document to open, from the library; a new `seq` opens it again. */
  request?: { text: string; seq: number; libraryId?: string };
  /** Keeps the document in the library, in the place of the entry it came from if there is one. Returns what went wrong, or the message to show. */
  onKeep?: (blueprint: string, libraryId?: string) => { error?: string; done: string; libraryId: string };
}

type Tab = 'layout' | 'order' | 'replace' | 'tile' | 'compare' | 'details' | 'text';
const TABS: [Tab, string][] = [
  ['layout', 'Layout'],
  ['order', 'Order'],
  ['replace', 'Replace'],
  ['tile', 'Repeat'],
  ['compare', 'Compare'],
  ['details', 'Details'],
  ['text', 'Text']
];
/** Edits that can be undone. */
const HISTORY = 50;

export const BlueprintWorkbench: React.FC<WorkbenchProps> = ({ isOpen, onClose, boardString, selectionString, gameString, onPlace, onOpenOnBoard, onSendToGame, request, onKeep }) => {
  const [history, setHistory] = useState<{ past: BlueprintRoot[]; root: BlueprintRoot | null; future: BlueprintRoot[] }>({ past: [], root: null, future: [] });
  const root = history.root;
  /** A part list row being shown in the layout. */
  const [shown, setShown] = useState<string | null>(null);
  /** Counts documents opened, so the layout fits each one when it appears. */
  const [opened, setOpened] = useState(0);
  const [path, setPath] = useState<Path>([]);
  const [tab, setTab] = useState<Tab>('layout');
  const [text, setText] = useState('');
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [options, setOptions] = useState<OrderOptions>(NO_ORDER_CHANGES);
  const [train, setTrain] = useState({ quality: 'normal', wagons: 2 });
  const fileRef = useRef<HTMLInputElement>(null);
  /** The library entry the document was opened from. */
  const [libraryId, setLibraryId] = useState<string | undefined>();

  const nodes = useMemo(() => (root ? listNodes(root) : []), [root]);
  const node: DocumentNode | undefined = nodes.find((n) => n.path.join() === path.join()) ?? nodes[0];
  const contents = useMemo(() => (node?.kind === 'blueprint' ? contentsOf(node.data) : null), [node?.data]);

  const open = (source: string | null | undefined, what: string, fromLibrary?: string) => {
    if (!source?.trim()) return setMessage({ text: `There is nothing to open: ${what} is empty.`, bad: true });
    try {
      const next = openDocument(source);
      setLibraryId(fromLibrary);
      setHistory({ past: [], root: next, future: [] });
      setShown(null);
      setOpened((n) => n + 1);
      // the first blueprint, so that a book opens on something to look at
      setPath(listNodes(next).find((n) => n.kind === 'blueprint')?.path ?? []);
      setOptions(NO_ORDER_CHANGES);
      setTab('layout');
      setText('');
      setMessage(null);
    } catch (e) {
      setMessage({ text: (e as Error).message, bad: true });
    }
  };
  useEffect(() => {
    if (request) open(request.text, 'the library entry', request.libraryId);
  }, [request?.seq]);
  const keep = () => {
    if (!root || !onKeep) return;
    const result = onKeep(documentString(root), libraryId);
    if (result.error) return setMessage({ text: result.error, bad: true });
    setLibraryId(result.libraryId);
    setMessage({ text: result.done });
  };
  const copy = (value: string, what: string) => {
    Promise.resolve(navigator.clipboard?.writeText(value) ?? Promise.reject()).then(
      () => setMessage({ text: `${what} is on the clipboard.` }),
      () => setMessage({ text: 'Could not access the clipboard.', bad: true })
    );
  };

  const edit = (next: BlueprintRoot, done?: string) => {
    setHistory((h) => ({ past: h.root ? [...h.past, h.root].slice(-HISTORY) : h.past, root: next, future: [] }));
    setMessage(done ? { text: done } : null);
  };
  const editNode = (data: unknown, done?: string) => root && node && edit(replaceNode(root, node.path, data), done);
  /** Makes a part the whole document; Undo brings the rest back. */
  const extract = (next: BlueprintRoot) => {
    edit(next, 'This part is now on its own. Undo brings the whole back.');
    setPath([]);
    setShown(null);
    setOpened((n) => n + 1);
  };
  const undo = () => setHistory((h) => (h.past.length ? { past: h.past.slice(0, -1), root: h.past[h.past.length - 1], future: [h.root!, ...h.future] } : h));
  const redo = () => setHistory((h) => (h.future.length ? { past: [...h.past, h.root!], root: h.future[0], future: h.future.slice(1) } : h));

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || !(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      e.preventDefault();
      if (key === 'y' || e.shiftKey) redo();
      else undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  const layout = useMemo(() => (node?.kind === 'blueprint' ? layoutOf(node.data) : null), [node?.data]);
  const marks = useMemo(() => (shown && node?.kind === 'blueprint' ? usersOf(node.data, shown) : null), [node?.data, shown]);
  const highlight = useMemo(() => new Set(marks?.entities), [marks]);
  const highlightTiles = useMemo(() => new Set(marks?.tiles), [marks]);

  if (!isOpen) return null;

  const bookEntry =
    root && node && node.path.length
      ? (() => {
          const siblings = nodes.filter((n) => n.path.length === node.path.length && n.path.slice(0, -1).join() === node.path.slice(0, -1).join());
          const at = node.path[node.path.length - 1];
          return {
            first: at === 0,
            last: at === siblings.length - 1,
            onMove: (delta: -1 | 1) => {
              const moved = moveInBook(root, node.path, delta);
              edit(moved.root);
              setPath(moved.path);
            },
            onRemove: () => {
              edit(removeFromBook(root, node.path), `Removed “${node.label}” from the book (Undo brings it back).`);
              setPath(node.path.slice(0, -1));
            },
            onExtract: () => extract({ [node.kind]: node.data })
          };
        })()
      : undefined;

  return (
    <div role="dialog" aria-label="Blueprint workbench" className="fixed inset-0 z-40 bg-zinc-900 text-zinc-100 text-xs flex flex-col">
      <div className="h-12 shrink-0 flex items-center gap-2 px-3 border-b border-zinc-800 overflow-x-auto">
        <span className="font-semibold text-sm text-amber-400 whitespace-nowrap">Blueprint workbench</span>
        <span className="w-px h-5 bg-zinc-700 mx-1" />
        <span className="text-zinc-500">Open</span>
        <Button
          onClick={() => {
            setHistory({ past: [], root: null, future: [] });
            setLibraryId(undefined);
          }}
        >
          Paste
        </Button>
        <Button onClick={() => fileRef.current?.click()}>File</Button>
        <Button onClick={() => open(boardString(), 'the board')}>Board</Button>
        <Button onClick={() => open(selectionString(), 'the selection')}>Selection</Button>
        <Button disabled={!gameString} onClick={() => open(gameString, 'the capture')} title={gameString ? 'The last area or blueprint sent from Factorio' : 'Send an area or a blueprint from Factorio first (Game tab)'}>
          From game
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".txt,.json,text/plain,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            if (file.size > 32 * 1024 * 1024) return setMessage({ text: 'This file is too large.', bad: true });
            file.text().then((t) => open(t, 'the file'));
          }}
        />
        <div className="flex-1" />
        {root && (
          <>
            <Button disabled={!history.past.length} onClick={undo} title="Undo (Ctrl+Z)" aria-label="Undo">
              <Undo2 className="w-4 h-4" />
            </Button>
            <Button disabled={!history.future.length} onClick={redo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
              <Redo2 className="w-4 h-4" />
            </Button>
            <Button onClick={() => copy(documentString(root), 'The whole blueprint string')}>Copy string</Button>
            {onKeep && (
              <Button onClick={keep} title={libraryId ? 'Puts the changes back in the library, in the place it came from' : 'Adds it to the blueprint library (B)'}>
                Keep in library
              </Button>
            )}
            <Button disabled={!node || node.kind !== 'blueprint' || !node.data.entities?.length} onClick={() => node && onOpenOnBoard(documentString({ blueprint: node.data }))} title="Replaces the board with this blueprint (Ctrl+Z brings it back)">
              Open on board
            </Button>
          </>
        )}
        <button type="button" aria-label="Close the workbench" onClick={onClose} className="p-1 rounded hover:bg-zinc-700 text-zinc-400">
          <X className="w-4 h-4" />
        </button>
      </div>

      {message && (
        <div role="status" className={`px-3 py-1.5 border-b border-zinc-800 ${message.bad ? 'text-red-400' : 'text-emerald-400'}`}>
          {message.text}
        </div>
      )}

      {!root ? (
        <div className="p-4 max-w-3xl w-full mx-auto space-y-3">
          <p className="text-zinc-400">
            Paste a blueprint or blueprint book string from Factorio, or its JSON. The workbench keeps it whole: nothing here changes your board unless you ask it to.
          </p>
          <textarea
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="0eNq..."
            aria-label="Blueprint string"
            spellCheck={false}
            className={`${field} w-full h-48 font-mono text-[11px]`}
          />
          <Button primary onClick={() => open(text, 'the text box')}>
            Open
          </Button>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex">
          {nodes.length > 1 && (
            <nav aria-label="Book" className="w-56 shrink-0 border-r border-zinc-800 overflow-y-auto py-2">
              {nodes.map((n) => (
                <button
                  key={n.path.join('.')}
                  type="button"
                  onClick={() => {
                    setPath(n.path);
                    setOptions(NO_ORDER_CHANGES);
                    setShown(null);
                    setOpened((c) => c + 1);
                  }}
                  style={{ paddingLeft: 12 + n.path.length * 12 }}
                  className={`block w-full text-left truncate pr-2 py-1 ${n === node ? 'bg-zinc-800 text-amber-300' : 'hover:bg-zinc-800/60'} ${n.kind === 'blueprint' ? '' : 'text-zinc-400 font-semibold'}`}
                >
                  {n.label}
                </button>
              ))}
            </nav>
          )}
          <div className="flex-1 min-w-0 flex flex-col">
            <div className="flex items-center gap-1 px-3 border-b border-zinc-800 shrink-0">
              {TABS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`px-3 py-2 border-b-2 ${tab === id ? 'border-amber-500 text-amber-300' : 'border-transparent text-zinc-400 hover:text-zinc-200'}`}
                >
                  {label}
                </button>
              ))}
              <div className="flex-1" />
              <span className="truncate text-zinc-500">{node?.label}</span>
            </div>
            <div className={`flex-1 min-h-0 p-3 flex flex-col gap-2 ${['layout', 'tile', 'compare'].includes(tab) ? '' : 'overflow-auto [&>*]:shrink-0'}`}>
              {!contents && tab !== 'details' && tab !== 'text' && <p className="text-zinc-500">Pick a blueprint in the book to see what it takes.</p>}
              {contents && tab === 'layout' && layout && (
                <>
                  {shown && (
                    <p className="flex items-center gap-2 text-amber-300">
                      Showing where {shown} goes: {highlight.size} entities{contents.rows.find((r) => r.key === shown)?.from.tile ? ' and its tiles' : ''}.
                      <Button onClick={() => setShown(null)}>Show all</Button>
                    </p>
                  )}
                  <LayoutTab
                    bp={node!.data}
                    layout={layout}
                    highlight={highlight}
                    highlightTiles={highlightTiles}
                    fitKey={String(opened)}
                    onChange={editNode}
                    onExtract={(bp) => extract({ blueprint: { ...bp, label: `Part of ${node!.label}` } })}
                  />
                </>
              )}
              {contents && tab === 'tile' && <TileTab key={node!.path.join()} bp={node!.data} onChange={editNode} />}
              {contents && tab === 'compare' && <CompareTab key={node!.path.join()} node={node!} others={nodes.filter((n) => n.kind === 'blueprint' && n !== node)} onChange={editNode} />}
              {contents && tab === 'replace' && <ReplaceTab key={node!.path.join()} bp={node!.data} onChange={editNode} />}
              {node && tab === 'details' && <DetailsTab data={node.data} onDetails={(details) => editNode(setDetails(node.data, details))} book={bookEntry} />}
              {node && tab === 'text' && <TextTab data={node.data} isBook={node.kind === 'blueprint_book'} onApply={(data) => editNode(data, 'The changes are in.')} />}
              {contents && tab === 'order' && (
                <OrderTab
                  contents={contents}
                  label={node!.label}
                  options={options}
                  onOptions={setOptions}
                  train={train}
                  onTrain={setTrain}
                  onCopy={copy}
                  onPlace={onPlace}
                  onSendToGame={onSendToGame}
                />
              )}
            </div>
          </div>
          {contents && layout && (
            <ContentsPanel
              contents={contents}
              layout={layout}
              shown={shown}
              onShow={(key) => {
                setShown(key);
                if (key) setTab('layout');
              }}
              onCopy={copy}
            />
          )}
        </div>
      )}
    </div>
  );
};
