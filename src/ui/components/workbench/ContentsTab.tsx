import React, { useState } from 'react';
import { Contents, contentsCsv, stacksFor } from '../../../core/blueprint/workbench/contents.js';
import { Button, field, Item, itemLabel, td, th } from './shared.js';

interface Props {
  contents: Contents;
  onCopy: (text: string, what: string) => void;
  /** Shows where a row's items go in the layout. */
  onShow: (key: string) => void;
}

export const ContentsTab: React.FC<Props> = ({ contents, onCopy, onShow }) => {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const rows = contents.rows.filter((r) => !q || r.item.includes(q) || itemLabel(r.item).toLowerCase().includes(q));
  const total = rows.reduce((sum, r) => sum + r.count, 0);
  const stacks = rows.reduce((sum, r) => sum + stacksFor(r.item, r.count), 0);

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 flex-wrap">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search items" aria-label="Search items" className={`${field} w-56`} />
        <span className="text-zinc-400">
          {contents.entities} entities, {contents.tiles} tiles · {total} items in {stacks} stacks
        </span>
        <div className="flex-1" />
        <Button onClick={() => onCopy(contentsCsv(contents), 'The list')}>Copy as CSV</Button>
      </div>
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={th}>Item</th>
            <th className={`${th} text-right`}>Count</th>
            <th className={`${th} text-right`}>Stacks</th>
            <th className={th}>Needed for</th>
            <th className={th} />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} data-part={r.key}>
              <td className={td}>
                <Item name={r.item} quality={r.quality} />
              </td>
              <td className={`${td} text-right font-mono text-amber-300`}>{r.count}</td>
              <td className={`${td} text-right font-mono`}>{stacksFor(r.item, r.count)}</td>
              <td className={`${td} text-zinc-400`}>
                {[r.from.entity && `${r.from.entity} built`, r.from.tile && `${r.from.tile} as tiles`, r.from.inside && `${r.from.inside} as modules or fuel`, r.from.stored && `${r.from.stored} as contents`].filter(Boolean).join(', ')}
                {Object.keys(r.used).some((name) => name !== r.item) && <span className="text-zinc-500"> · {Object.keys(r.used).slice(0, 4).join(', ')}</span>}
              </td>
              <td className={`${td} text-right`}>
                <button type="button" onClick={() => onShow(r.key)} className="text-sky-300 hover:underline">
                  Show
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="text-zinc-500">{contents.rows.length ? 'No item matches.' : 'This blueprint takes no items.'}</p>}
    </div>
  );
};
