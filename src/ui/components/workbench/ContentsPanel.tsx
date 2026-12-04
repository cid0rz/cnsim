import React, { useState } from 'react';
import { PanelRightClose, PanelRightOpen } from 'lucide-react';
import { Contents, contentsCsv, stacksFor, trainPlan } from '../../../core/blueprint/workbench/contents.js';
import { Layout } from '../../../core/blueprint/workbench/layout.js';
import { Button, field, Item, itemLabel } from './shared.js';

interface Props {
  contents: Contents;
  layout: Layout;
  /** The row being shown on the layout. */
  shown: string | null;
  onShow: (key: string | null) => void;
  onCopy: (text: string, what: string) => void;
}

const FOLD_KEY = 'cnsim.workbench.contents';

/** What the blueprint takes, beside whichever tab is open. */
export const ContentsPanel: React.FC<Props> = ({ contents, layout, shown, onShow, onCopy }) => {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(FOLD_KEY) !== 'folded';
    } catch {
      return true;
    }
  });
  const fold = (next: boolean) => {
    setOpen(next);
    try {
      localStorage.setItem(FOLD_KEY, next ? 'open' : 'folded');
    } catch {
      /* storage unavailable */
    }
  };
  const [query, setQuery] = useState('');

  if (!open) {
    return (
      <aside className="w-8 shrink-0 border-l border-zinc-800 flex flex-col items-center">
        <button type="button" onClick={() => fold(true)} title="Show the contents" aria-label="Show the contents" className="w-full h-9 flex items-center justify-center text-zinc-400 hover:text-amber-300">
          <PanelRightOpen className="w-4 h-4" />
        </button>
        <span className="text-[11px] text-zinc-400 [writing-mode:vertical-rl] pt-2">Contents</span>
      </aside>
    );
  }

  const q = query.trim().toLowerCase();
  const rows = contents.rows.filter((r) => !q || r.item.includes(q) || itemLabel(r.item).toLowerCase().includes(q));
  const items = contents.rows.reduce((sum, r) => sum + r.count, 0);
  const plan = trainPlan(
    contents.rows.map((r) => ({ ...r, needed: r.count, excluded: false })),
    'normal',
    1
  );
  const { x0, y0, x1, y1 } = layout.bounds;

  return (
    <aside aria-label="Contents" className="w-72 shrink-0 border-l border-zinc-800 flex flex-col min-h-0">
      <div className="flex items-center gap-2 px-2 py-1.5 border-b border-zinc-800">
        <button type="button" onClick={() => fold(false)} title="Fold the contents" aria-label="Fold the contents" className="text-zinc-500 hover:text-amber-300">
          <PanelRightClose className="w-4 h-4" />
        </button>
        <span className="font-semibold">Contents</span>
        <div className="flex-1" />
        <Button onClick={() => onCopy(contentsCsv(contents), 'The list')}>Copy as CSV</Button>
      </div>
      <div className="px-3 py-2 border-b border-zinc-800 text-zinc-400 space-y-1">
        <p data-summary>
          {contents.entities} entities, {contents.tiles} tiles · {Math.ceil(x1) - Math.floor(x0)}×{Math.ceil(y1) - Math.floor(y0)} tiles of ground
        </p>
        <p>
          {items} items in {plan.stacks} stacks · {plan.wagons} cargo wagon{plan.wagons === 1 ? '' : 's'}
        </p>
        {contents.unknown.length > 0 && (
          <p className="rounded border border-amber-700/60 bg-amber-950/30 px-2 py-1 text-amber-300">
            Not counted, because no item of this game version is known to place them (a mod, or a newer or older game):{' '}
            {contents.unknown.map((u) => `${u.name} ×${u.count}`).join(', ')}.
          </p>
        )}
        {contents.legacy && <p className="text-amber-400">This is a 1.1 blueprint: the game may count it differently once it converts it.</p>}
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search items" aria-label="Search items" className={`${field} w-full`} />
      </div>
      <div className="flex-1 overflow-y-auto">
        {rows.map((r) => (
          <button
            key={r.key}
            type="button"
            data-part={r.key}
            aria-pressed={shown === r.key}
            onClick={() => onShow(shown === r.key ? null : r.key)}
            title={`${[r.from.entity && `${r.from.entity} built`, r.from.tile && `${r.from.tile} as tiles`, r.from.inside && `${r.from.inside} as modules or fuel`, r.from.stored && `${r.from.stored} as contents`].filter(Boolean).join(', ')} · ${stacksFor(r.item, r.count)} stacks · click to see where it goes`}
            className={`w-full flex items-center gap-2 px-3 py-1 text-left border-b border-zinc-800 ${shown === r.key ? 'bg-amber-600/20' : 'hover:bg-zinc-800'}`}
          >
            <span className="flex-1 min-w-0 flex">
              <Item name={r.item} quality={r.quality} />
            </span>
            <span className="font-mono text-amber-300">{r.count}</span>
          </button>
        ))}
        {!rows.length && <p className="text-zinc-500 px-3 py-2">{contents.rows.length ? 'No item matches.' : 'This blueprint takes no items.'}</p>}
      </div>
    </aside>
  );
};
