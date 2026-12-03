import React, { useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { documentString, DocumentNode, listNodes, openDocument, Path } from '../../../core/blueprint/workbench/document.js';
import { contentsOf } from '../../../core/blueprint/workbench/contents.js';
import { NO_ORDER_CHANGES, OrderOptions } from '../../../core/blueprint/workbench/order.js';
import type { BlueprintRoot } from '../../../core/blueprint/decoder.js';
import { ContentsTab } from './ContentsTab.js';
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
}

type Tab = 'contents' | 'order';
const TABS: [Tab, string][] = [
  ['contents', 'Contents'],
  ['order', 'Order']
];

export const BlueprintWorkbench: React.FC<WorkbenchProps> = ({ isOpen, onClose, boardString, selectionString, gameString, onPlace, onOpenOnBoard, onSendToGame }) => {
  const [root, setRoot] = useState<BlueprintRoot | null>(null);
  const [path, setPath] = useState<Path>([]);
  const [tab, setTab] = useState<Tab>('contents');
  const [text, setText] = useState('');
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [options, setOptions] = useState<OrderOptions>(NO_ORDER_CHANGES);
  const [train, setTrain] = useState({ quality: 'normal', wagons: 2 });
  const fileRef = useRef<HTMLInputElement>(null);

  const nodes = useMemo(() => (root ? listNodes(root) : []), [root]);
  const node: DocumentNode | undefined = nodes.find((n) => n.path.join() === path.join()) ?? nodes[0];
  const contents = useMemo(() => (node?.kind === 'blueprint' ? contentsOf(node.data) : null), [node?.data]);

  const open = (source: string | null | undefined, what: string) => {
    if (!source?.trim()) return setMessage({ text: `There is nothing to open: ${what} is empty.`, bad: true });
    try {
      const next = openDocument(source);
      setRoot(next);
      // the first blueprint, so that a book opens on something to look at
      setPath(listNodes(next).find((n) => n.kind === 'blueprint')?.path ?? []);
      setOptions(NO_ORDER_CHANGES);
      setText('');
      setMessage(null);
    } catch (e) {
      setMessage({ text: (e as Error).message, bad: true });
    }
  };
  const copy = (value: string, what: string) => {
    Promise.resolve(navigator.clipboard?.writeText(value) ?? Promise.reject()).then(
      () => setMessage({ text: `${what} is on the clipboard.` }),
      () => setMessage({ text: 'Could not access the clipboard.', bad: true })
    );
  };

  if (!isOpen) return null;

  return (
    <div role="dialog" aria-label="Blueprint workbench" className="fixed inset-0 z-40 bg-zinc-900 text-zinc-100 text-xs flex flex-col">
      <div className="h-12 shrink-0 flex items-center gap-2 px-3 border-b border-zinc-800 overflow-x-auto">
        <span className="font-semibold text-sm text-amber-400 whitespace-nowrap">Blueprint workbench</span>
        <span className="w-px h-5 bg-zinc-700 mx-1" />
        <span className="text-zinc-500">Open</span>
        <Button onClick={() => setRoot(null)}>Paste</Button>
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
            <Button onClick={() => copy(documentString(root), 'The whole blueprint string')}>Copy string</Button>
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
            <div className="flex-1 overflow-auto p-3 space-y-2">
              {contents && contents.unknown.length > 0 && (
                <p className="rounded border border-amber-700/60 bg-amber-950/30 px-3 py-2 text-amber-300">
                  Not counted, because no item of this game version is known to place them (a mod, or a newer or older game):{' '}
                  {contents.unknown.map((u) => `${u.name} ×${u.count}`).join(', ')}.
                </p>
              )}
              {contents?.legacy && <p className="text-amber-400">This is a 1.1 blueprint: the game may count it differently once it converts it.</p>}
              {!contents && <p className="text-zinc-500">Pick a blueprint in the book to see what it takes.</p>}
              {contents && tab === 'contents' && <ContentsTab contents={contents} onCopy={copy} />}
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
        </div>
      )}
    </div>
  );
};
