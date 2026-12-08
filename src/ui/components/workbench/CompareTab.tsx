import React, { useMemo, useRef, useState } from 'react';
import { wireKey } from '../../../core/blueprint/workbench/board-sync.js';
import { applyAll, applyEntityChange, applyHunk, changesOf, Hunk } from '../../../core/blueprint/workbench/diff.js';
import { PinMenu } from '../PinMenu.js';
import { DocumentNode, listNodes, openDocument } from '../../../core/blueprint/workbench/document.js';
import { layoutOf } from '../../../core/blueprint/workbench/layout.js';
import { WireConnection } from '../../../core/graph/wire-network.js';
import { BlueprintBoard } from './BlueprintBoard.js';
import { Button, field, Item, td, th } from './shared.js';

const ADDED = '#4ade80';
const CHANGED = '#fbbf24';
const REMOVED = '#f87171';
const KIND = { added: ADDED, changed: CHANGED, removed: REMOVED, wires: '#7dd3fc' };
/** Hunks listed at once; the rest appear as these are dealt with. */
const SHOWN = 100;

interface Props {
  node: DocumentNode;
  /** The other blueprints of the book, to compare with without pasting. */
  others: DocumentNode[];
  onChange: (bp: any, done: string) => void;
}

export const CompareTab: React.FC<Props> = ({ node, others, onChange }) => {
  const [text, setText] = useState('');
  const [second, setSecond] = useState<{ label: string; data: any } | null>(null);
  const [error, setError] = useState<string>();
  const [mode, setMode] = useState<'boards' | 'text'>('boards');
  const [edited, setEdited] = useState<Record<string, string>>({});
  const camera = useRef({ x: 0, y: 0, zoom: 16 });
  /** The right-clicked entity, by its number in this blueprint (an added one by the number it gets). */
  const [menu, setMenu] = useState<{ n: number; x: number; y: number } | null>(null);

  const use = (source: string) => {
    try {
      const found = listNodes(openDocument(source)).find((n) => n.kind === 'blueprint');
      if (!found) throw new Error('There is no blueprint in that.');
      setSecond({ label: found.label, data: found.data });
      setError(undefined);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const changes = useMemo(() => (second ? changesOf(node.data, second.data) : null), [node.data, second]);
  // both boards show the same ground
  const area = useMemo(() => {
    if (!changes) return undefined;
    const a = layoutOf(node.data).bounds, b = layoutOf(changes.other).bounds;
    return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
  }, [second]);
  const tints = useMemo(() => {
    if (!changes) return null;
    const of = (numbers: Set<number>, colour: string) => [...numbers].map((n) => [n, colour] as const);
    return {
      here: new Map([...of(changes.changed, CHANGED), ...of(changes.removed, REMOVED)]),
      there: new Map([...of(changes.changed, CHANGED), ...of(changes.added, ADDED)])
    };
  }, [changes]);
  const wireTint = (keys: Set<string>, colour: string) => (w: WireConnection) => (keys.has(wireKey(w.fromEntityId, w.fromConnectorId, w.toEntityId, w.toConnectorId)) ? colour : undefined);

  if (!second || !changes || !tints) {
    return (
      <div className="space-y-2 max-w-3xl">
        <p className="text-zinc-400">Compare “{node.label}” with another blueprint: it is what the other one adds, removes and sets up differently.</p>
        {others.length > 0 && (
          <select
            aria-label="Compare with a blueprint of the book"
            value=""
            onChange={(e) => {
              const other = others[Number(e.target.value)];
              if (other) setSecond({ label: other.label, data: other.data });
            }}
            className={field}
          >
            <option value="">From this book…</option>
            {others.map((o, i) => (
              <option key={o.path.join('.')} value={i}>
                {o.label}
              </option>
            ))}
          </select>
        )}
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the other blueprint string" aria-label="Other blueprint string" spellCheck={false} className={`${field} w-full h-32 font-mono text-[11px]`} />
        <Button primary disabled={!text.trim()} onClick={() => use(text)}>
          Compare
        </Button>
        {error && <p className="text-red-400">{error}</p>}
      </div>
    );
  }

  const { comparison } = changes;
  const apply = (make: () => any, done: string) => {
    try {
      onChange(make(), done);
      setError(undefined);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const forget = (id: string) => setEdited(({ [id]: _, ...rest }) => rest);
  const kindOf = (n: number) => (changes.added.has(n) ? 'added' : changes.removed.has(n) ? 'removed' : changes.changed.has(n) ? 'modified' : null);
  const openMenu = (n: number, x: number, y: number) => {
    if (kindOf(n)) setMenu({ n, x, y });
  };
  const menuItems = () => {
    if (!menu) return [];
    const kind = kindOf(menu.n);
    const label = kind === 'added' ? 'Add it here' : kind === 'removed' ? 'Remove it here' : 'Set it up as in the other';
    return [
      {
        label,
        hint: kind ?? undefined,
        run: () => {
          setMenu(null);
          const result = applyEntityChange(node.data, changes, menu.n);
          if (result) apply(() => result.bp, result.done);
        }
      }
    ];
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2">
      <div className="flex items-center gap-3 flex-wrap shrink-0">
        <span data-comparison>
          “{second.label}”: <span style={{ color: ADDED }}>{changes.added.size} added</span>, <span style={{ color: REMOVED }}>{changes.removed.size} removed</span>,{' '}
          <span style={{ color: CHANGED }}>{changes.changed.size} modified</span>, {comparison.pairs.length - changes.changed.size} the same
        </span>
        <div className="flex rounded border border-zinc-700 overflow-hidden">
          {(['boards', 'text'] as const).map((id) => (
            <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)} className={`px-3 py-1 ${mode === id ? 'bg-amber-600 text-zinc-950 font-semibold' : 'bg-zinc-800 hover:bg-zinc-700'}`}>
              {id === 'boards' ? 'Side by side' : 'Text changes'}
            </button>
          ))}
        </div>
        <Button
          onClick={() => {
            setSecond(null);
            setEdited({});
          }}
        >
          Compare with another
        </Button>
      </div>
      {error && <p className="text-red-400 shrink-0">{error}</p>}
      {menu && <PinMenu x={menu.x} y={menu.y} title={`#${menu.n}: ${kindOf(menu.n)} in “${second.label}”`} items={menuItems()} onClose={() => setMenu(null)} />}

      {mode === 'boards' ? (
        <>
          <div className="flex-1 min-h-0 flex gap-2">
            <div className="flex-1 min-w-0 flex flex-col gap-1">
              <span className="text-zinc-400 truncate">
                This blueprint · <span style={{ color: REMOVED }}>removed</span> and <span style={{ color: CHANGED }}>modified</span> marked · right-click one to take the change
              </span>
              <BlueprintBoard bp={node.data} view={camera} fitBounds={area} tint={tints.here} wireTint={wireTint(changes.wiresRemoved, REMOVED)} onEntityMenu={openMenu} />
            </div>
            <div className="flex-1 min-w-0 flex flex-col gap-1">
              <span className="text-zinc-400 truncate">
                {second.label} · <span style={{ color: ADDED }}>added</span> and <span style={{ color: CHANGED }}>modified</span> marked
              </span>
              <BlueprintBoard bp={changes.other} view={camera} fitBounds={area} tint={tints.there} wireTint={wireTint(changes.wiresAdded, ADDED)} onEntityMenu={openMenu} />
            </div>
          </div>
          {comparison.items.length > 0 && (
            <div className="max-h-40 overflow-auto shrink-0">
              <table className="w-full max-w-xl border-collapse">
                <thead>
                  <tr>
                    <th className={th}>Item</th>
                    <th className={`${th} text-right`}>Here</th>
                    <th className={`${th} text-right`}>Other</th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.items.map((i) => (
                    <tr key={i.key}>
                      <td className={td}>
                        <Item name={i.item} quality={i.quality} />
                      </td>
                      <td className={`${td} text-right font-mono`}>{i.before}</td>
                      <td className={`${td} text-right font-mono`} style={{ color: i.after > i.before ? ADDED : REMOVED }}>
                        {i.after}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <div className="flex-1 min-h-0 overflow-auto space-y-3">
          <div className="flex items-center gap-3 flex-wrap">
            <p className="text-zinc-500 flex-1 min-w-64">
              Applying a change writes it into this blueprint. Edit it first if you want something else: the lines without “-” are what the entity becomes. Tiles, labels and schedules are not compared here.
            </p>
            <Button
              primary
              disabled={!changes.hunks.length}
              onClick={() => {
                apply(() => applyAll(node.data, changes.hunks, edited), `Applied ${changes.hunks.length} changes. Undo brings it back.`);
                setEdited({});
              }}
            >
              Apply all
            </Button>
          </div>
          {!changes.hunks.length && <p className="text-zinc-400">The entities and wires are the same.</p>}
          {changes.hunks.slice(0, SHOWN).map((hunk) => (
            <HunkView
              key={hunk.id}
              hunk={hunk}
              text={edited[hunk.id]}
              onText={(value) => setEdited((all) => ({ ...all, [hunk.id]: value }))}
              onReset={() => forget(hunk.id)}
              onApply={() => {
                apply(() => applyHunk(node.data, hunk, edited[hunk.id]), `Applied: ${hunk.title}`);
                forget(hunk.id);
              }}
            />
          ))}
          {changes.hunks.length > SHOWN && <p className="text-zinc-500">…and {changes.hunks.length - SHOWN} more changes.</p>}
        </div>
      )}
    </div>
  );
};

const LINE: Record<string, string> = { '+': 'bg-emerald-950/60 text-emerald-300', '-': 'bg-red-950/60 text-red-300' };

const HunkView: React.FC<{ hunk: Hunk; text?: string; onText: (text: string) => void; onReset: () => void; onApply: () => void }> = ({ hunk, text, onText, onReset, onApply }) => (
  <section data-hunk={hunk.id} className="rounded border border-zinc-700 overflow-hidden">
    <div className="flex items-center gap-2 px-2 py-1 bg-zinc-800/70">
      <span className="font-semibold uppercase text-[10px]" style={{ color: KIND[hunk.kind] }}>
        {hunk.kind === 'changed' ? 'modified' : hunk.kind}
      </span>
      <span className="flex-1 min-w-0 truncate">{hunk.title}</span>
      {text === undefined ? <Button onClick={() => onText(hunk.lines.join('\n'))}>Edit</Button> : <Button onClick={onReset}>Undo my edit</Button>}
      <Button onClick={onApply}>Apply</Button>
    </div>
    {text === undefined ? (
      <pre className="font-mono text-[11px] overflow-x-auto py-1">
        {hunk.lines.map((line, i) => (
          <div key={i} className={`px-2 whitespace-pre ${LINE[line[0]] ?? 'text-zinc-400'}`}>
            {line}
          </div>
        ))}
      </pre>
    ) : (
      <textarea
        aria-label={`Edit the change of ${hunk.title}`}
        value={text}
        onChange={(e) => onText(e.target.value)}
        spellCheck={false}
        rows={Math.min(24, text.split('\n').length + 1)}
        className="w-full bg-zinc-950 font-mono text-[11px] px-2 py-1 outline-none"
      />
    )}
  </section>
);
