import React, { useMemo, useState } from 'react';
import { ENTITY_CATALOG, CATEGORY_LABELS, EntityCategory } from '../../core/entity-catalog.js';
import { EntityIcon } from './EntityIcon.js';

/** Searchable catalogue of every placeable entity, grouped by category. */
export const EntityPalette: React.FC<{ current?: string; onPick: (name: string) => void; onClose: () => void }> = ({ current, onPick, onClose }) => {
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const query = q.trim().toLowerCase();
    const by = new Map<EntityCategory, typeof ENTITY_CATALOG>();
    for (const e of ENTITY_CATALOG) {
      if (e.hidden) continue;
      if (query && !(e.label.toLowerCase().includes(query) || e.name.includes(query) || (e.cn ?? '').toLowerCase().includes(query))) continue;
      by.set(e.category, [...(by.get(e.category) ?? []), e]);
    }
    return Array.from(by);
  }, [q]);

  return (
    <div className="absolute left-14 top-0 bottom-0 z-40 w-[26rem] max-w-[90vw] bg-zinc-900/98 border-r border-zinc-700 shadow-2xl flex flex-col">
      <div className="flex items-center gap-2 p-2 border-b border-zinc-800">
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && onClose()}
          placeholder="Search entities, e.g. inserter, belt, train…"
          className="flex-1 bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs outline-none focus:border-amber-500"
        />
        <button onClick={onClose} className="text-zinc-400 hover:text-white text-xs px-2">Close</button>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-3">
        {groups.map(([cat, list]) => (
          <section key={cat}>
            <h3 className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">{CATEGORY_LABELS[cat]}</h3>
            <div className="grid grid-cols-2 gap-1.5">
              {list.map((e) => (
                <button
                  key={e.name}
                  onClick={() => onPick(e.name)}
                  title={e.cn ?? 'Not connectable to the circuit network (decoration)'}
                  className={`flex items-center gap-2 text-left rounded-md border px-1.5 py-1 ${
                    current === e.name ? 'border-amber-500 bg-amber-600/20' : 'border-zinc-700/70 bg-zinc-800/70 hover:bg-zinc-700/80'
                  }`}
                >
                  <EntityIcon name={e.name} size={32} />
                  <span className="min-w-0">
                    <span className="block text-[11px] text-zinc-200 truncate">{e.label}</span>
                    <span className="block text-[9px] text-zinc-500 truncate">
                      {e.w}×{e.h} · {e.cn === undefined ? 'no wires' : e.simulated ? 'simulated' : 'wire only'}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        ))}
        {groups.length === 0 && <p className="text-xs text-zinc-500 p-2">No entity matches “{q}”.</p>}
      </div>
      <p className="text-[10px] text-zinc-500 border-t border-zinc-800 px-3 py-1.5">
        “Wire only” entities can be wired and keep their blueprint settings, but their behaviour (belts, inserters, machines…) is not simulated.
      </p>
    </div>
  );
};
