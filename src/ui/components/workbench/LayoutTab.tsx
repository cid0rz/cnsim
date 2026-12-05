import React, { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { MousePointer2, Plus, Scissors } from 'lucide-react';
import { gridOf, moveEntities, overlapping, rotateEntities } from '../../../core/blueprint/workbench/arrange.js';
import { BoardView, commitBoard, openBoardView } from '../../../core/blueprint/workbench/board-sync.js';
import { keepEntities, namesIn, replaceName, replaceWarning } from '../../../core/blueprint/workbench/edit.js';
import { Layout } from '../../../core/blueprint/workbench/layout.js';
import { StorageChest } from '../../../core/entities/storage-chest.js';
import { Direction } from '../../../core/entities/base-entity.js';
import { ROLLING_STOCK } from '../../../core/trains/train-system.js';
import { ENTITY_ITEMS } from '../../../core/types/build-data.js';
import { CircuitCanvas, Tool } from '../../../renderer/circuit-canvas.js';
import { EntityConfigModal } from '../EntityConfigModal.js';
import { EntityPalette } from '../EntityPalette.js';
import { WireInspector } from '../WireInspector.js';
import { PinMenu } from '../PinMenu.js';
import { Settings, copySettings, pasteSettings, takesSettings } from '../../../core/engine/settings-clipboard.js';
import { labelOf } from './BlueprintBoard.js';
import { Button, field } from './shared.js';

interface Props {
  bp: any;
  layout: Layout;
  /** Entities and tiles to bring out. */
  highlight: Set<number>;
  highlightTiles: Set<string>;
  /** Changing it fits the view anew and forgets the selection. */
  fitKey: string;
  onChange: (bp: any, done?: string) => void;
  /** Opens the selected entities as a blueprint of their own. */
  onExtract: (bp: any) => void;
}

const SELECT: Tool = { mode: 'select' };
const PROBES: never[] = [];

export const LayoutTab: React.FC<Props> = ({ bp, layout, highlight, highlightTiles, fitKey, onChange, onExtract }) => {
  // the board follows the blueprint; its own edits go back to the blueprint and keep the same board
  const viewRef = useRef<BoardView | null>(null);
  if (!viewRef.current || viewRef.current.bp !== bp) viewRef.current = openBoardView(bp);
  const view = viewRef.current;
  const world = view.world;

  const [, rerender] = useReducer((x) => x + 1, 0);
  const [tool, setTool] = useState<Tool>(SELECT);
  const [placeDir, setPlaceDir] = useState<Direction>(0);
  const [selection, setSelection] = useState<number[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [wireId, setWireId] = useState<string | null>(null);
  const [alt, setAlt] = useState(true);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [centerOn, setCenterOn] = useState<{ x: number; y: number; zoom?: number }>();
  const [fits, setFits] = useState(0);
  const [note, setNote] = useState<string>();
  const [to, setTo] = useState('');
  const [menu, setMenu] = useState<{ id: number; x: number; y: number } | null>(null);
  const settings = useRef<Settings | null>(null);
  const hoveredId = useRef<number | null>(null);

  useEffect(() => {
    setSelection([]);
    setWireId(null);
    setEditingId(null);
    setNote(undefined);
    setFits((f) => f + 1);
  }, [fitKey]);

  const chosen = useMemo(() => new Set(selection.filter((id) => world.getEntity(id))), [world, selection, bp]);
  const entities = useMemo(() => (bp.entities ?? []).filter((e: any) => chosen.has(e.entity_number)), [bp, chosen]);
  const kinds = useMemo(() => namesIn({ entities }, 'entity'), [entities]);
  const grid = useMemo(() => gridOf(entities.map((e: any) => e.name)), [entities]);
  const overlaps = useMemo(() => (chosen.size && chosen.size <= 5000 ? overlapping(bp, chosen) : 0), [bp, chosen]);
  const tint = useMemo(() => new Map([...highlight].map((n) => [n, '#f59e0b'])), [highlight]);
  const wire = wireId === null ? undefined : world.getAllWires().find((w) => w.id === wireId);
  // another board (undo, an edit elsewhere) numbers its wires anew
  useEffect(() => setWireId(null), [view]);

  /** Writes what was done on the board into the blueprint. */
  const commit = () => {
    if (!view.editable) {
      viewRef.current = openBoardView(bp);
      setNote('This is a 1.1 blueprint: wiring, placing and settings cannot be changed here. Rotate, Delete and the arrow keys do work.');
      return rerender();
    }
    const next = commitBoard(view);
    if (next) {
      setNote(undefined);
      onChange(next);
    }
    rerender();
  };
  const pick = (ids: number[]) => {
    setWireId(null);
    setSelection(ids);
  };
  const remove = () => {
    onChange(keepEntities(bp, (e) => !chosen.has(e.entity_number)), `Removed ${chosen.size} entit${chosen.size === 1 ? 'y' : 'ies'}.`);
    pick([]);
  };
  const rotate = () => onChange(rotateEntities(bp, chosen));
  const move = (dx: number, dy: number) => onChange(moveEntities(bp, chosen, dx, dy));
  const edit = (id: number) => {
    const e = world.getEntity(id);
    if (!e) return;
    if (ROLLING_STOCK.has(e.name)) return setNote('Train schedules are not edited here: open the blueprint on the board for that.');
    if (e instanceof StorageChest) return setNote('What a chest holds is changed in the Replace or Text tab.');
    setEditingId(id);
  };

  const takeSettings = (id: number) => {
    const e = world.getEntity(id);
    if (!e) return;
    settings.current = copySettings(e);
    setNote(`Copied the settings of ${labelOf(e.name)}: Shift+click another to paste them.`);
  };
  const giveSettings = (id: number) => {
    const e = world.getEntity(id);
    if (!e) return;
    if (!settings.current) return setNote('No settings copied yet: Shift+right click an entity first.');
    if (!takesSettings(settings.current, e)) return setNote(`Those settings do not fit ${labelOf(e.name)}.`);
    pasteSettings(world, settings.current, id);
    commit();
  };
  const menuItems = () => {
    const e = world.getEntity(menu!.id);
    if (!e) return null;
    const id = e.id;
    // one of several selected stands for all of them
    const ids = chosen.size > 1 && chosen.has(id) ? chosen : new Set([id]);
    return {
      title: ids.size > 1 ? `${ids.size} entities` : labelOf(e.name),
      items: [
        ...(ids.size > 1 ? [] : [{ label: 'Configure', run: () => edit(id) }, { label: 'Copy settings', hint: 'Shift+right click', run: () => takeSettings(id) }]),
        ...(ids.size === 1 && settings.current && takesSettings(settings.current, e) ? [{ label: 'Paste settings', hint: 'Shift+click', run: () => giveSettings(id) }] : []),
        { label: 'Rotate', hint: 'R', run: () => onChange(rotateEntities(bp, ids)) },
        {
          label: 'Delete',
          hint: 'Del',
          run: () => {
            onChange(keepEntities(bp, (x) => !ids.has(x.entity_number)), `Removed ${ids.size} entit${ids.size === 1 ? 'y' : 'ies'}.`);
            pick([]);
          }
        }
      ]
    };
  };
  const shownMenu = menu && menuItems();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editingId !== null || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)) return;
      const key = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        if (key !== 'a') return;
        e.preventDefault();
        return pick([...world.entities.keys()]);
      }
      if (e.altKey && (e.code === 'KeyR' || e.code === 'KeyG')) {
        e.preventDefault();
        return setTool({ mode: 'wire', color: e.code === 'KeyR' ? 'red' : 'green' });
      }
      if (e.altKey) return;
      const under = hoveredId.current === null ? undefined : world.getEntity(hoveredId.current);
      if (key === 'q' && tool.mode === 'select' && under) {
        setPlaceDir(under.direction);
        return setTool({ mode: 'place', name: under.name });
      }
      const arrows: Record<string, [number, number]> = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
      if (key === 'escape' || key === 'q' || key === 'v') {
        if (tool.mode === 'select' && key !== 'v') pick([]);
        setTool(SELECT);
      } else if (key === '1') setTool({ mode: 'wire', color: 'red' });
      else if (key === '2') setTool({ mode: 'wire', color: 'green' });
      else if (key === 'x') setTool({ mode: 'cutter' });
      else if (key === 'f') setFits((f) => f + 1);
      else if (key === 'tab') setAlt((a) => !a);
      else if (key === 'r' && tool.mode === 'place') setPlaceDir((d) => (d + (e.shiftKey ? 12 : 4)) % 16);
      else if (!chosen.size) return;
      else if (key === 'delete' || key === 'backspace') remove();
      else if (key === 'r') rotate();
      else if (arrows[key]) move(arrows[key][0] * grid, arrows[key][1] * grid);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const toolButton = (active: boolean, run: () => void, title: string, children: React.ReactNode) => (
    <Button onClick={run} title={title} aria-label={title} aria-pressed={active} className={active ? '!bg-amber-600/25 !border-amber-500 text-amber-300' : ''}>
      {children}
    </Button>
  );

  return (
    <>
      {/* one row, scrolled sideways if need be: a second row would shift the board under the pointer */}
      <div className="flex items-center gap-2 shrink-0 overflow-x-auto whitespace-nowrap">
        {toolButton(tool.mode === 'select', () => setTool(SELECT), 'Select and move (V, Esc)', <MousePointer2 className="w-4 h-4" />)}
        {toolButton(tool.mode === 'wire' && tool.color === 'red', () => setTool({ mode: 'wire', color: 'red' }), 'Red wire (1)', <span className="w-4 h-1.5 my-1 rounded-full bg-red-500 rotate-[-30deg]" />)}
        {toolButton(tool.mode === 'wire' && tool.color === 'green', () => setTool({ mode: 'wire', color: 'green' }), 'Green wire (2)', <span className="w-4 h-1.5 my-1 rounded-full bg-emerald-500 rotate-[-30deg]" />)}
        {toolButton(tool.mode === 'cutter', () => setTool({ mode: 'cutter' }), 'Wire cutter (X)', <Scissors className="w-4 h-4" />)}
        {toolButton(paletteOpen || tool.mode === 'place', () => setPaletteOpen((o) => !o), 'Add an entity', <Plus className="w-4 h-4" />)}
        <span className="w-px h-5 bg-zinc-700" />
        <span data-selection className="text-zinc-400">
          {chosen.size ? `${chosen.size} selected${kinds.length === 1 ? ` (${labelOf(kinds[0].name)})` : ''}` : 'Nothing selected'}
        </span>
        <Button disabled={!chosen.size} onClick={rotate} title="Rotate (R)">
          Rotate
        </Button>
        <Button disabled={!chosen.size} onClick={remove} title="Delete (Del)">
          Delete
        </Button>
        <Button disabled={chosen.size !== 1} onClick={() => edit([...chosen][0])} title="Settings and description (double-click)">
          Configure
        </Button>
        <Button disabled={!chosen.size} onClick={() => onExtract(keepEntities({ ...bp, tiles: undefined }, (e) => chosen.has(e.entity_number)))}>
          Open as its own blueprint
        </Button>
        <Button onClick={() => pick(layout.boxes.map((b) => b.n))}>Select all</Button>
        {kinds.length === 1 && (
          <>
            <Button onClick={() => pick(layout.boxes.filter((b) => b.name === kinds[0].name).map((b) => b.n))}>Select every {labelOf(kinds[0].name)}</Button>
            <input aria-label="Replace the selection by" list="wb-entities" value={to} onChange={(e) => setTo(e.target.value)} placeholder="replace by…" className={`${field} w-44 shrink-0`} />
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
      </div>
      <div className="flex-1 min-h-0 flex rounded border border-zinc-800 overflow-hidden">
        <div className="flex-1 min-w-0 relative">
          <CircuitCanvas
            world={world}
            tool={tool}
            placeDirection={placeDir}
            selectedId={selection.length === 1 ? selection[0] : null}
            selection={selection}
            onSelectMany={pick}
            onSelect={(id) => pick(id === null ? [] : [id])}
            onSelectWire={(id) => {
              setSelection([]);
              setWireId(id);
            }}
            selectedWireId={wireId}
            clip={null}
            altMode={alt}
            wireView="normal"
            probes={PROBES}
            liveTrain={null}
            onSelectLiveTrain={() => {}}
            onEdit={edit}
            onBeforeChange={() => {}}
            onChange={commit}
            onToolDone={() => setTool(SELECT)}
            onStartWire={(color) => setTool({ mode: 'wire', color })}
            onEntityMenu={(id, x, y) => setMenu({ id, x, y })}
            onCopySettings={takeSettings}
            onPasteSettings={giveSettings}
            hovered={hoveredId}
            onTooFar={(reach) => setNote(`Too far: this wire reaches ${reach} tiles.`)}
            focusRequest={fits}
            centerOn={centerOn}
            fitBounds={layout.bounds}
            tiles={layout.tiles}
            markedTiles={highlightTiles}
            tint={tint}
          />
          {menu && shownMenu && <PinMenu x={menu.x} y={menu.y} title={shownMenu.title} items={shownMenu.items} onClose={() => setMenu(null)} />}
          <div className="absolute bottom-2 left-2 right-12 flex flex-col items-start gap-1 pointer-events-none text-[11px] text-amber-300">
            {overlaps > 0 && (
              <p className="bg-zinc-900/90 border border-amber-700/60 rounded px-2 py-1">
                {overlaps} overlap{overlaps === 1 ? '' : 's'} with the selection: the game will not build those.
              </p>
            )}
            {note && <p className="bg-zinc-900/90 border border-amber-700/60 rounded px-2 py-1">{note}</p>}
          </div>
          {paletteOpen && (
            <div className="absolute inset-y-0 -left-14">
              <EntityPalette
                current={tool.mode === 'place' ? tool.name : undefined}
                onClose={() => setPaletteOpen(false)}
                onPick={(name) => {
                  setTool({ mode: 'place', name });
                  setPaletteOpen(false);
                }}
              />
            </div>
          )}
          <div className="absolute top-2 left-2 text-[11px] text-zinc-400 bg-zinc-900/85 border border-zinc-800 rounded px-2 py-1 pointer-events-none">
            {tool.mode === 'select' && 'Drag to move · click a pin to wire · R rotates · double-click configures · right-click for more · click a wire for its network'}
            {tool.mode === 'wire' && `${tool.color} wire: click a pin, then the next, and so on · right-click puts it away`}
            {tool.mode === 'cutter' && 'Click a wire to cut it, or a terminal to cut all its wires'}
            {tool.mode === 'place' && `Click to place ${labelOf(tool.name)} · R rotates · right-click / Esc to stop`}
          </div>
        </div>
        {wire && (
          <aside className="w-72 shrink-0 border-l border-zinc-800 overflow-y-auto">
            <WireInspector
              world={world}
              wire={wire}
              shownId={selection.length === 1 ? selection[0] : undefined}
              onShow={(id) => {
                const e = world.getEntity(id);
                if (!e) return;
                setSelection([id]);
                setCenterOn({ ...e.position, zoom: 24 });
              }}
              onInspect={edit}
              inspectLabel="Configure"
              onClose={() => setWireId(null)}
            />
          </aside>
        )}
      </div>
      <EntityConfigModal
        world={world}
        entity={editingId === null ? null : (world.getEntity(editingId) ?? null)}
        onUpdate={() => {
          world.touch();
          rerender();
        }}
        onClose={() => {
          setEditingId(null);
          commit();
        }}
      />
    </>
  );
};
