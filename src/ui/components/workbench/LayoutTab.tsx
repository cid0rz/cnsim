import React, { useEffect, useMemo, useState } from 'react';
import { gridOf, moveEntities, overlapping, rotateEntities } from '../../../core/blueprint/workbench/arrange.js';
import { keepEntities, namesIn, replaceName, replaceWarning } from '../../../core/blueprint/workbench/edit.js';
import { Layout } from '../../../core/blueprint/workbench/layout.js';
import { ENTITY_ITEMS } from '../../../core/types/build-data.js';
import { labelOf, LayoutPreview } from './LayoutPreview.js';
import { Button, field } from './shared.js';

interface Props {
  bp: any;
  layout: Layout;
  highlight: Set<number>;
  highlightTiles: Set<string>;
  fitKey: string;
  onChange: (bp: any, done?: string) => void;
  /** Opens the selected entities as a blueprint of their own. */
  onExtract: (bp: any) => void;
}

export const LayoutTab: React.FC<Props> = ({ bp, layout, highlight, highlightTiles, fitKey, onChange, onExtract }) => {
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [to, setTo] = useState('');
  const chosen = useMemo(() => new Set(layout.boxes.filter((b) => selected.has(b.n)).map((b) => b.n)), [layout, selected]);
  const entities = useMemo(() => (bp.entities ?? []).filter((e: any) => chosen.has(e.entity_number)), [bp, chosen]);
  const kinds = useMemo(() => namesIn({ entities }, 'entity'), [entities]);
  const grid = useMemo(() => gridOf(entities.map((e: any) => e.name)), [entities]);
  const overlaps = useMemo(() => (chosen.size && chosen.size <= 5000 ? overlapping(bp, chosen) : 0), [bp, chosen]);
  useEffect(() => setSelected(new Set()), [fitKey]);

  const remove = () => {
    onChange(keepEntities(bp, (e) => !chosen.has(e.entity_number)), `Removed ${chosen.size} entit${chosen.size === 1 ? 'y' : 'ies'}.`);
    setSelected(new Set());
  };
  const rotate = () => onChange(rotateEntities(bp, chosen));
  const move = (dx: number, dy: number) => {
    if (dx || dy) onChange(moveEntities(bp, chosen.size ? chosen : selected, dx, dy));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) || e.ctrlKey || e.metaKey) return;
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (e.key === 'Escape') return setSelected(new Set());
      if (!chosen.size) return;
      if (e.key === 'Delete' || e.key === 'Backspace') remove();
      else if (e.key.toLowerCase() === 'r') rotate();
      else if (arrows[e.key]) move(arrows[e.key][0] * grid, arrows[e.key][1] * grid);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <>
      <div className="flex items-center gap-2 flex-wrap shrink-0">
        <span data-selection className="text-zinc-400">
          {chosen.size ? `${chosen.size} selected${kinds.length === 1 ? ` (${labelOf(kinds[0].name)})` : ''}` : 'Nothing selected'}
        </span>
        <Button disabled={!chosen.size} onClick={rotate} title="Rotate (R)">
          Rotate
        </Button>
        <Button disabled={!chosen.size} onClick={remove} title="Delete (Del)">
          Delete
        </Button>
        <Button disabled={!chosen.size} onClick={() => onExtract(keepEntities({ ...bp, tiles: undefined }, (e) => chosen.has(e.entity_number)))}>
          Open as its own blueprint
        </Button>
        <Button onClick={() => setSelected(new Set(layout.boxes.map((b) => b.n)))}>Select all</Button>
        {kinds.length === 1 && (
          <>
            <Button onClick={() => setSelected(new Set(layout.boxes.filter((b) => b.name === kinds[0].name).map((b) => b.n)))}>Select every {labelOf(kinds[0].name)}</Button>
            <input aria-label="Replace the selection by" list="wb-entities" value={to} onChange={(e) => setTo(e.target.value)} placeholder="replace by…" className={`${field} w-52`} />
            <datalist id="wb-entities">
              {Object.keys(ENTITY_ITEMS).map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            <Button
              disabled={!Object.hasOwn(ENTITY_ITEMS, to) || to === kinds[0].name}
              onClick={() => {
                // only the selected ones: replace in them alone and put them back
                const swapped = new Map(replaceName({ entities }, 'entity', kinds[0].name, to).bp.entities.map((e: any) => [e.entity_number, e]));
                onChange({ ...bp, entities: bp.entities.map((e: any) => swapped.get(e.entity_number) ?? e) }, replaceWarning('entity', kinds[0].name, to) ?? `Replaced ${chosen.size}.`);
                setTo('');
              }}
            >
              Replace
            </Button>
          </>
        )}
        {overlaps > 0 && <span className="text-amber-400">{overlaps} overlap{overlaps === 1 ? '' : 's'} with the selection: the game will not build those.</span>}
      </div>
      <LayoutPreview
        layout={layout}
        wires={bp.wires}
        highlight={highlight}
        highlightTiles={highlightTiles}
        fitKey={fitKey}
        selected={chosen}
        onSelect={setSelected}
        onMove={move}
        grid={grid}
      />
    </>
  );
};
