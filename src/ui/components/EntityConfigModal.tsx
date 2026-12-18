import { ProgramEditor, isProgrammable } from './ProgramPanel.js';
import React, { useEffect, useReducer, useRef, useState } from 'react';
import { DescriptionFields } from './DescriptionFields.js';
import { GenericEntity } from '../../core/entities/passive.js';
import { stationLabel } from '../../core/trains/schedule.js';
import { catalogEntry, enableBehavior, controlsFor, canRead, readLabel, isWireable, wireSelection } from '../../core/entity-catalog.js';
import { BaseEntity } from '../../core/entities/base-entity.js';
import { ConstantCombinator } from '../../core/entities/constant-combinator.js';
import { ArithmeticCombinator } from '../../core/entities/arithmetic-combinator.js';
import { DeciderCombinator, DeciderCondition, DeciderOutput } from '../../core/entities/decider-combinator.js';
import { SelectorCombinator, SelectorMode, QUALITIES } from '../../core/entities/selector-combinator.js';
import { SmallLamp, LampColorMode } from '../../core/entities/small-lamp.js';
import { StorageChest, DEFAULT_DELIVERY_TICKS, deliverable } from '../../core/entities/storage-chest.js';
import { signalDisplay } from '../../core/types/signal-catalog.js';
import { DisplayPanel } from '../../core/entities/display-panel.js';
import { ARITHMETIC_OPS, ArithmeticOp } from '../../core/math/int32.js';
import { CircuitCondition } from '../../core/math/conditions.js';
import { isEach } from '../../core/types/signal.js';
import { prettyName } from '../../renderer/circuit-canvas.js';
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { SignalPicker, NetworkToggle, NumberInput } from './SignalPicker.js';
import { CompSelect, Operand, Select } from './fields.js';
import { ScheduleEditor } from './ScheduleEditor.js';
import { ROLLING_STOCK } from '../../core/trains/train-system.js';
import { X, Plus, Trash2 } from 'lucide-react';

interface Props {
  world: SimulationWorld;
  entity: BaseEntity | null;
  onClose: () => void;
  /** Called after every edit; the world refreshes sources/sinks. */
  onUpdate: () => void;
}

/** How much of the window must stay on screen, so that it can always be grabbed again. */
const KEEP_VISIBLE = 80;

/** Moves a window by its title bar. The place is remembered while the app is open. */
function useDragToMove() {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const start = useRef<{ x: number; y: number; ox: number; oy: number; box: DOMRect } | null>(null);
  const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
  const handle = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      // the title bar also holds the label field and the close button
      if (e.button !== 0 || (e.target as HTMLElement).closest('input, button')) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      start.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y, box: e.currentTarget.parentElement!.getBoundingClientRect() };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const s = start.current;
      if (!s) return;
      const dx = clamp(e.clientX - s.x, KEEP_VISIBLE - s.box.right, window.innerWidth - KEEP_VISIBLE - s.box.left);
      const dy = clamp(e.clientY - s.y, -s.box.top, window.innerHeight - KEEP_VISIBLE / 2 - s.box.top);
      setOffset({ x: s.ox + dx, y: s.oy + dy });
    },
    onPointerUp: () => (start.current = null),
    onPointerCancel: () => (start.current = null),
    onDoubleClick: (e: React.MouseEvent) => {
      if (!(e.target as HTMLElement).closest('input, button')) setOffset({ x: 0, y: 0 });
    }
  };
  return { offset, handle };
}

/** Edits mutate the entity in place; a local counter forces a re-render. */
function useEdit(onUpdate: () => void) {
  const [, force] = useReducer((x) => x + 1, 0);
  return (fn: () => void) => {
    fn();
    force();
    onUpdate();
  };
}

export const EntityConfigModal: React.FC<Props> = ({ world, entity, onClose, onUpdate }) => {
  const edit = useEdit(onUpdate);
  useEffect(() => {
    if (!entity) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || (e.key === 'e' && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement))) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [entity, onClose]);
  const drag = useDragToMove();
  if (!entity) return null;

  return (
    // no dimming: the point of moving the window is to watch the board beside it
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="bg-zinc-900 border border-zinc-600 rounded-lg shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col text-zinc-100"
        style={{ transform: `translate(${drag.offset.x}px, ${drag.offset.y}px)` }}
      >
        <div
          {...drag.handle}
          title="Drag to move · double-click to centre"
          className="px-4 py-2.5 border-b border-zinc-700 flex items-center gap-3 bg-zinc-800/70 rounded-t-lg cursor-move touch-none select-none"
        >
          <h3 className="font-semibold text-sm flex-1">{prettyName(entity)}</h3>
          <button onClick={onClose} className="p-1 rounded hover:bg-zinc-700 text-zinc-400 hover:text-zinc-100">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 overflow-y-auto space-y-4 text-xs">
          <DescriptionFields key={entity.id} entity={entity} onEdit={edit} />
          {entity instanceof ConstantCombinator && <ConstantConfig c={entity} edit={edit} />}
          {entity instanceof ArithmeticCombinator && <ArithmeticConfig c={entity} edit={edit} />}
          {entity instanceof DeciderCombinator && <DeciderConfig c={entity} edit={edit} />}
          {entity instanceof SelectorCombinator && <SelectorConfig c={entity} edit={edit} />}
          {entity instanceof SmallLamp && <LampConfig lamp={entity} edit={edit} />}
          {entity instanceof StorageChest && <ChestConfig chest={entity} edit={edit} />}
          {entity instanceof DisplayPanel && <DisplayConfig d={entity} edit={edit} />}
          {ROLLING_STOCK.has(entity.name) && <ScheduleEditor world={world} car={entity.id} edit={edit} />}
          {isProgrammable(entity) && <ProgramEditor entity={entity} edit={edit} />}
          {entity instanceof GenericEntity && !ROLLING_STOCK.has(entity.name) && !isProgrammable(entity) && <GenericConfig e={entity} edit={edit} />}
          {!ROLLING_STOCK.has(entity.name) && <WireSelectionConfig e={entity} edit={edit} />}
          {['pole', 'radar'].includes(entity.kind) && (
            <p className="text-zinc-400">
              {entity.kind === 'radar'
                ? 'Radars share one red and one green wireless channel with every other radar. Wire signals into one radar and read them from any other.'
                : entity.kind === 'pole'
                  ? 'Electric poles are passive junctions: they join wires of the same colour into one network.'
                  : ''}
            </p>
          )}
        </div>
        <div className="px-4 py-2 border-t border-zinc-700 text-[10px] text-zinc-500 flex justify-between">
          <span>Changes apply immediately · Esc / E to close · Ctrl+Z to undo</span>
          <button onClick={onClose} className="px-3 py-1 rounded bg-amber-600 hover:bg-amber-500 text-zinc-950 font-semibold text-xs">
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

type Edit = (fn: () => void) => void;

const Box: React.FC<{ title?: string; children: React.ReactNode; right?: React.ReactNode }> = ({ title, children, right }) => (
  <div className="bg-zinc-950/50 border border-zinc-800 rounded p-3 space-y-2">
    {(title || right) && (
      <div className="flex items-center justify-between">
        <span className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">{title}</span>
        {right}
      </div>
    )}
    {children}
  </div>
);

const SmallBtn: React.FC<{ onClick: () => void; children: React.ReactNode; title?: string }> = ({ onClick, children, title }) => (
  <button title={title} onClick={onClick} className="flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px]">
    {children}
  </button>
);

// ------------------------------------------------------------------ constant combinator

const ConstantConfig: React.FC<{ c: ConstantCombinator; edit: Edit }> = ({ c, edit }) => (
  <>
    <Box
      title="Output"
      right={
        <button
          onClick={() => edit(() => (c.enabled = !c.enabled))}
          className={`px-3 py-1 rounded font-semibold text-[11px] ${c.enabled ? 'bg-emerald-600 text-white' : 'bg-zinc-700 text-zinc-300'}`}
        >
          {c.enabled ? 'ON' : 'OFF'}
        </button>
      }
    >
      <p className="text-zinc-500">Signals are on the wire immediately (no tick delay), on both red and green.</p>
    </Box>
    {c.sections.map((s, si) => (
      <Box
        key={si}
        title={`Section ${si + 1}${s.group ? ` · ${s.group}` : ''}`}
        right={
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1 text-zinc-400">
              <input type="checkbox" checked={s.enabled} onChange={(e) => edit(() => (s.enabled = e.target.checked))} /> active
            </label>
            {c.sections.length > 1 && (
              <button onClick={() => edit(() => c.sections.splice(si, 1))} className="text-zinc-500 hover:text-red-400">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        }
      >
        <div className="grid grid-cols-2 gap-2">
          {s.filters.map((f, fi) => (
            <div key={fi} className="flex items-center gap-1.5 bg-zinc-900 rounded p-1">
              <SignalPicker value={f.signal} allowEmpty={false} onChange={(sig) => sig && edit(() => (f.signal = sig))} />
              <NumberInput value={f.count} onChange={(n) => edit(() => (f.count = n))} className="flex-1 min-w-0" />
              <button onClick={() => edit(() => s.filters.splice(fi, 1))} className="text-zinc-500 hover:text-red-400 p-1">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
        <SmallBtn onClick={() => edit(() => s.filters.push({ signal: { type: 'virtual', name: 'signal-A' }, count: 1 }))}>
          <Plus className="w-3 h-3" /> Add signal
        </SmallBtn>
      </Box>
    ))}
    <SmallBtn onClick={() => edit(() => c.sections.push({ enabled: true, filters: [] }))}>
      <Plus className="w-3 h-3" /> Add section
    </SmallBtn>
  </>
);

// ------------------------------------------------------------------ arithmetic

const ArithmeticConfig: React.FC<{ c: ArithmeticCombinator; edit: Edit }> = ({ c, edit }) => {
  const p = c.params;
  const eachUsed = isEach(p.first_signal) || isEach(p.second_signal);
  return (
    <>
      <Box title="Operation">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-1">
            {p.first_signal && <NetworkToggle value={p.first_signal_networks} onChange={(n) => edit(() => (p.first_signal_networks = n))} />}
            <Operand
              signal={p.first_signal}
              constant={p.first_constant}
              wildcards={isEach(p.second_signal) ? 'none' : 'each'}
              onSignal={(s) => edit(() => { p.first_signal = s; p.first_constant = undefined; })}
              onConstant={(n) => edit(() => { p.first_signal = undefined; p.first_constant = n; })}
            />
          </div>
          <Select value={p.operation} options={ARITHMETIC_OPS.map((o) => ({ v: o, l: o }))} onChange={(o: ArithmeticOp) => edit(() => (p.operation = o))} className="font-mono" />
          <div className="flex items-center gap-1">
            {p.second_signal && <NetworkToggle value={p.second_signal_networks} onChange={(n) => edit(() => (p.second_signal_networks = n))} />}
            <Operand
              signal={p.second_signal}
              constant={p.second_constant}
              wildcards={isEach(p.first_signal) ? 'none' : 'each'}
              onSignal={(s) => edit(() => { p.second_signal = s; p.second_constant = undefined; })}
              onConstant={(n) => edit(() => { p.second_signal = undefined; p.second_constant = n; })}
            />
          </div>
          <span className="text-zinc-500 text-lg">→</span>
          <SignalPicker value={p.output_signal} wildcards={eachUsed ? 'each' : 'none'} onChange={(s) => edit(() => (p.output_signal = s))} />
        </div>
      </Box>
      <p className="text-zinc-500 leading-relaxed">
        32-bit signed integer math with wrap-around; division and modulo by zero give 0; division truncates toward zero. With <b>Each</b> as an operand the
        operation runs for every input signal: output <b>Each</b> keeps them separate, a specific output signal receives the sum. The red/green squares
        select which input wires an operand reads (Factorio 2.0). The result appears on the output one tick later.
      </p>
    </>
  );
};

// ------------------------------------------------------------------ decider

const DeciderOutputs: React.FC<{ title: string; list: DeciderOutput[]; edit: Edit }> = ({ title, list, edit }) => (
  <Box
    title={title}
    right={
      <SmallBtn onClick={() => edit(() => list.push({ signal: undefined, copy_count_from_input: false, constant: 1 }))}>
        <Plus className="w-3 h-3" /> Add output
      </SmallBtn>
    }
  >
    {list.length === 0 && <p className="text-zinc-500 italic">None.</p>}
    {list.map((o, i) => (
      <div key={i} className="flex items-center gap-2 bg-zinc-900 rounded p-1.5">
        <SignalPicker value={o.signal} wildcards="output" onChange={(s) => edit(() => (o.signal = s))} />
        <Select
          value={o.copy_count_from_input ? 'input' : 'const'}
          options={[
            { v: 'input', l: 'Input count' },
            { v: 'const', l: 'Constant' }
          ]}
          onChange={(v) => edit(() => (o.copy_count_from_input = v === 'input'))}
        />
        {o.copy_count_from_input ? (
          <span className="flex items-center gap-1 text-zinc-500">
            from <NetworkToggle value={o.networks} onChange={(n) => edit(() => (o.networks = n))} title="Input networks the count is copied from" />
          </span>
        ) : (
          <NumberInput value={o.constant ?? 1} onChange={(n) => edit(() => (o.constant = n))} className="w-20" />
        )}
        <div className="flex-1" />
        <button onClick={() => edit(() => list.splice(i, 1))} className="text-zinc-500 hover:text-red-400 p-1">
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    ))}
  </Box>
);

const DeciderConfig: React.FC<{ c: DeciderCombinator; edit: Edit }> = ({ c, edit }) => {
  const p = c.params;
  const hasEach = p.conditions.some((x) => isEach(x.first_signal) || isEach(x.second_signal));
  const newCond = (): DeciderCondition => ({ first_signal: { type: 'virtual', name: 'signal-A' }, comparator: '>', constant: 0, compare_type: 'and' });
  return (
    <>
      <Box
        title="Conditions"
        right={
          <SmallBtn onClick={() => edit(() => p.conditions.push(newCond()))}>
            <Plus className="w-3 h-3" /> Add condition
          </SmallBtn>
        }
      >
        {p.conditions.map((cond, i) => (
          <React.Fragment key={i}>
            {i > 0 && (
              <div className="flex items-center gap-2 pl-2">
                <button
                  onClick={() => edit(() => (cond.compare_type = (cond.compare_type ?? 'or') === 'and' ? 'or' : 'and'))}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${(cond.compare_type ?? 'or') === 'and' ? 'bg-sky-800 text-sky-100' : 'bg-violet-800 text-violet-100'}`}
                >
                  {(cond.compare_type ?? 'or').toUpperCase()}
                </button>
              </div>
            )}
            <div className={`flex items-center gap-2 bg-zinc-900 rounded p-1.5 ${i > 0 && (cond.compare_type ?? 'or') === 'and' ? 'ml-6' : ''}`}>
              <NetworkToggle value={cond.first_signal_networks} onChange={(n) => edit(() => (cond.first_signal_networks = n))} />
              <SignalPicker value={cond.first_signal} wildcards="condition" onChange={(s) => edit(() => (cond.first_signal = s))} />
              <CompSelect value={cond.comparator} onChange={(v) => edit(() => (cond.comparator = v))} />
              {cond.second_signal && <NetworkToggle value={cond.second_signal_networks} onChange={(n) => edit(() => (cond.second_signal_networks = n))} />}
              <Operand
                signal={cond.second_signal}
                constant={cond.constant}
                wildcards="each"
                onSignal={(s) => edit(() => (cond.second_signal = s))}
                onConstant={(n) => edit(() => { cond.second_signal = undefined; cond.constant = n; })}
              />
              <div className="flex-1" />
              {p.conditions.length > 1 && (
                <button onClick={() => edit(() => p.conditions.splice(i, 1))} className="text-zinc-500 hover:text-red-400 p-1">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </React.Fragment>
        ))}
        <p className="text-zinc-500">AND binds tighter than OR: indented rows form AND-groups, groups are OR-ed together.</p>
      </Box>
      <DeciderOutputs title="Outputs" list={p.outputs} edit={edit} />
      <DeciderOutputs title="Else outputs (sent while the conditions are false)" list={(p.else_outputs ??= [])} edit={edit} />
      <p className="text-zinc-500 leading-relaxed">
        <b>Anything</b>: true if any input signal matches. <b>Everything</b>: true if all match (also true with no signals). <b>Each</b>: the conditions are
        evaluated per input signal; output <b>Each</b> passes the matching signals, a specific output is summed over them. Output <b>Everything</b> copies all
        inputs; output <b>Anything</b> takes the first one in the game's order. With <b>Each</b> in the conditions, every signal goes either to the outputs or to the
        else outputs. Results appear one tick later on both output wires.
      </p>
    </>
  );
};

// ------------------------------------------------------------------ selector

const SelectorConfig: React.FC<{ c: SelectorCombinator; edit: Edit }> = ({ c, edit }) => {
  const p = c.params;
  const modes: { v: SelectorMode; l: string }[] = [
    { v: 'select', l: 'Select input (sort & index)' },
    { v: 'count', l: 'Count inputs' },
    { v: 'random', l: 'Random input' },
    { v: 'stack-size', l: 'Stack size' },
    { v: 'rocket-capacity', l: 'Rocket capacity' },
    { v: 'quality-filter', l: 'Quality filter' },
    { v: 'quality-select', l: 'Quality select' },
    { v: 'quality-transfer', l: 'Quality transfer' },
    { v: 'time', l: 'Time' }
  ];
  return (
    <>
      <Box title="Mode">
        <Select value={p.operation} options={modes} onChange={(m) => edit(() => (p.operation = m))} className="w-full" />
      </Box>
      {p.operation === 'select' && (
        <Box title="Select">
          <div className="flex items-center gap-3 flex-wrap">
            <Select
              value={p.select_max ?? true ? 'max' : 'min'}
              options={[
                { v: 'max', l: 'Descending (index 0 = largest)' },
                { v: 'min', l: 'Ascending (index 0 = smallest)' }
              ]}
              onChange={(v) => edit(() => (p.select_max = v === 'max'))}
            />
            <span className="text-zinc-400">index</span>
            <CompSelect value={p.index_comparator ?? '='} onChange={(v) => edit(() => (p.index_comparator = v))} />
            <Operand
              signal={p.index_signal}
              constant={p.index_constant}
              onSignal={(s) => edit(() => (p.index_signal = s))}
              onConstant={(n) => edit(() => { p.index_signal = undefined; p.index_constant = n; })}
            />
          </div>
          <p className="text-zinc-500">Positions are counted from 0. Every signal whose position matches is passed through with its value, so &lt; 3 gives the first three. A signal used as the index is left out of the list.</p>
        </Box>
      )}
      {p.operation === 'count' && (
        <Box title="Count">
          <div className="flex items-center gap-2">
            <span className="text-zinc-400">Output count of distinct input signals as</span>
            <SignalPicker value={p.count_signal} onChange={(s) => edit(() => (p.count_signal = s))} />
          </div>
        </Box>
      )}
      {p.operation === 'random' && (
        <Box title="Random">
          <div className="flex items-center gap-2">
            <span className="text-zinc-400">Pick a new random input every</span>
            <NumberInput value={p.random_update_interval ?? 0} onChange={(n) => edit(() => (p.random_update_interval = Math.max(0, n)))} className="w-20" />
            <span className="text-zinc-400">ticks</span>
          </div>
          <p className="text-zinc-500">The simulator uses a seeded generator so runs are reproducible and time travel is exact.</p>
        </Box>
      )}
      {p.operation === 'stack-size' && (
        <Box title="Stack size">
          <p className="text-zinc-500">Outputs the stack size of every item on the input (values ignored). Fluids and virtual signals are skipped.</p>
        </Box>
      )}
      {p.operation === 'rocket-capacity' && (
        <Box title="Rocket capacity">
          <p className="text-zinc-500">Outputs how many of each input item fit in one rocket (1 000 kg), or −1 for weightless items.</p>
        </Box>
      )}
      {p.operation === 'quality-filter' && (
        <Box title="Quality filter">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-zinc-400">Pass signals whose quality is</span>
            {p.quality_filter && (
              <CompSelect value={p.quality_filter.comparator} onChange={(v) => edit(() => (p.quality_filter = { ...p.quality_filter!, comparator: v }))} />
            )}
            <Select
              value={p.quality_filter?.quality ?? 'any'}
              options={['any', ...QUALITIES].map((q) => ({ v: q, l: q }))}
              onChange={(q) => edit(() => (p.quality_filter = q === 'any' ? undefined : { quality: q, comparator: p.quality_filter?.comparator ?? '=' }))}
            />
          </div>
        </Box>
      )}
      {p.operation === 'quality-select' && (
        <Box title="Quality select">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-zinc-400">Of each signal, pass only the</span>
            <Select
              value={p.select_highest_quality ?? true ? 'highest' : 'lowest'}
              options={[{ v: 'highest', l: 'highest' }, { v: 'lowest', l: 'lowest' }]}
              onChange={(v) => edit(() => (p.select_highest_quality = v === 'highest'))}
            />
            <span className="text-zinc-400">quality present on the input</span>
          </div>
        </Box>
      )}
      {p.operation === 'time' && (
        <Box title="Time">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-zinc-400">Game tick</span>
            <SignalPicker value={p.time_game_tick_signal} onChange={(s) => edit(() => (p.time_game_tick_signal = s))} />
            <span className="text-zinc-400">day tick</span>
            <SignalPicker value={p.time_day_tick_signal} onChange={(s) => edit(() => (p.time_day_tick_signal = s))} />
            <span className="text-zinc-400">day length</span>
            <SignalPicker value={p.time_day_length_signal} onChange={(s) => edit(() => (p.time_day_length_signal = s))} />
          </div>
          <p className="text-zinc-500">The day comes from the planet; the simulator uses Nauvis (25 200 ticks).</p>
        </Box>
      )}
      {p.operation === 'quality-transfer' && (
        <Box title="Quality transfer">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-zinc-400">Output</span>
            <SignalPicker value={p.quality_destination_signal} wildcards="each" onChange={(s) => edit(() => (p.quality_destination_signal = s))} />
            <span className="text-zinc-400">with quality</span>
            <Select
              value={(p.quality_source_static ?? 'normal') as any}
              options={QUALITIES.map((q) => ({ v: q, l: q }))}
              onChange={(q: string) => edit(() => (p.quality_source_static = q === 'normal' ? undefined : q))}
            />
            <span className="text-zinc-400">or from</span>
            <SignalPicker value={p.quality_source_signal} onChange={(s) => edit(() => (p.quality_source_signal = s))} />
          </div>
        </Box>
      )}
    </>
  );
};

// ------------------------------------------------------------------ wire selection

/** Factorio 2.1: which wire colours an entity reads and writes. */
const WireSelectionConfig: React.FC<{ e: BaseEntity; edit: Edit }> = ({ e, edit }) => {
  const select = wireSelection(e.name);
  if (!select.input && !select.output) return null;
  return (
    <Box title="Wires used">
      <div className="flex items-center gap-6">
        {select.input && (
          <span className="flex items-center gap-2 text-zinc-300">
            Read <NetworkToggle value={e.inputNetworks} onChange={(n) => edit(() => (e.inputNetworks = n))} title="Wires this entity reads" />
          </span>
        )}
        {select.output && (
          <span className="flex items-center gap-2 text-zinc-300">
            Write <NetworkToggle value={e.outputNetworks} onChange={(n) => edit(() => (e.outputNetworks = n))} title="Wires this entity writes to" />
          </span>
        )}
      </div>
    </Box>
  );
};

// ------------------------------------------------------------------ conditions (lamp / display)

const ConditionEditor: React.FC<{ cond: CircuitCondition; edit: Edit }> = ({ cond, edit }) => (
  <div className="flex items-center gap-2">
    <SignalPicker value={cond.first_signal} wildcards="all" onChange={(s) => edit(() => (cond.first_signal = isEach(s) ? undefined : s))} />
    <CompSelect value={cond.comparator} onChange={(v) => edit(() => (cond.comparator = v))} />
    <Operand
      signal={cond.second_signal}
      constant={cond.constant}
      onSignal={(s) => edit(() => (cond.second_signal = s))}
      onConstant={(n) => edit(() => { cond.second_signal = undefined; cond.constant = n; })}
    />
  </div>
);

const LampConfig: React.FC<{ lamp: SmallLamp; edit: Edit }> = ({ lamp, edit }) => (
  <>
    <Box
      title="Enable / disable"
      right={
        <label className="flex items-center gap-1 text-zinc-400">
          <input type="checkbox" checked={lamp.circuitEnableDisable} onChange={(e) => edit(() => (lamp.circuitEnableDisable = e.target.checked))} /> use condition
        </label>
      }
    >
      <ConditionEditor cond={lamp.condition} edit={edit} />
      <p className="text-zinc-500">The lamp switches one tick after the network changes. An unwired lamp is always on.</p>
    </Box>
    <Box
      title="Colour"
      right={
        <label className="flex items-center gap-1 text-zinc-400">
          <input type="checkbox" checked={lamp.useColors} onChange={(e) => edit(() => (lamp.useColors = e.target.checked))} /> use colours
        </label>
      }
    >
      {lamp.useColors && (
        <>
          <Select
            value={lamp.colorMode}
            options={[
              { v: 'color_mapping', l: 'Colour mapping (first colour signal > 0)' },
              { v: 'components', l: 'Components (R, G, B signals 0–255)' },
              { v: 'packed_rgb', l: 'Packed RGB (0xRRGGBB in one signal)' }
            ]}
            onChange={(m: LampColorMode) => edit(() => (lamp.colorMode = m))}
            className="w-full"
          />
          {lamp.colorMode === 'components' && (
            <div className="flex gap-2 items-center">
              R <SignalPicker value={lamp.redSignal} allowEmpty={false} onChange={(s) => s && edit(() => (lamp.redSignal = s))} />
              G <SignalPicker value={lamp.greenSignal} allowEmpty={false} onChange={(s) => s && edit(() => (lamp.greenSignal = s))} />
              B <SignalPicker value={lamp.blueSignal} allowEmpty={false} onChange={(s) => s && edit(() => (lamp.blueSignal = s))} />
            </div>
          )}
          {lamp.colorMode === 'packed_rgb' && (
            <div className="flex gap-2 items-center">
              RGB signal <SignalPicker value={lamp.rgbSignal} allowEmpty={false} onChange={(s) => s && edit(() => (lamp.rgbSignal = s))} />
            </div>
          )}
          {lamp.colorMode === 'color_mapping' && <p className="text-zinc-500">Priority: red, green, blue, yellow, pink, cyan, white, grey, black.</p>}
        </>
      )}
    </Box>
  </>
);

const ChestConfig: React.FC<{ chest: StorageChest; edit: Edit }> = ({ chest, edit }) => {
  /** A change by hand replaces whatever trains left in the chest. */
  const change = (fn: () => void) =>
    edit(() => {
      fn();
      chest.held = undefined;
    });
  return (
  <>
  <Box
    title={chest.sendsContents ? 'Contents (read onto the wire)' : 'Contents (not sent to the wire)'}
    right={
      <SmallBtn onClick={() => change(() => chest.inventory.push({ signal: { type: 'item', name: 'iron-plate' }, count: 100 }))}>
        <Plus className="w-3 h-3" /> Add item
      </SmallBtn>
    }
  >
    {chest.held && (
      <p className="text-amber-400">
        Inserters or deliveries have moved items: it now holds {chest.held.reduce((sum, i) => sum + i.count, 0)}. What you set here is what a reset starts with; changing it also refills the chest now.
      </p>
    )}
    {chest.inventory.length === 0 && <p className="text-zinc-500 italic">Empty. Add items to use the chest as a test input.</p>}
    <div className="grid grid-cols-2 gap-2">
      {chest.inventory.map((it, i) => (
        <div key={i} className="flex items-center gap-1.5 bg-zinc-900 rounded p-1">
          <SignalPicker value={it.signal} allowEmpty={false} onChange={(s) => s && change(() => (it.signal = s))} />
          <NumberInput value={it.count} onChange={(n) => change(() => (it.count = Math.max(0, n)))} className="flex-1 min-w-0" />
          <button onClick={() => change(() => chest.inventory.splice(i, 1))} className="text-zinc-500 hover:text-red-400 p-1">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
    <p className="text-zinc-500">Contents are simulator-only. A blueprint only says which items to put into a chest when it is built.</p>
  </Box>
  {chest.requests && <RequestsConfig chest={chest} edit={edit} />}
  </>
  );
};

/** What a requester or buffer chest asks for, and how long its deliveries take. */
const RequestsConfig: React.FC<{ chest: StorageChest; edit: Edit }> = ({ chest, edit }) => {
  const filters = chest.requestFilters();
  return (
    <Box
      title="Requests"
      right={
        <SmallBtn onClick={() => edit(() => chest.addRequest({ type: 'item', name: 'iron-plate' }, 100))}>
          <Plus className="w-3 h-3" /> Add request
        </SmallBtn>
      }
    >
      {filters.length === 0 && <p className="text-zinc-500 italic">Nothing requested by hand.</p>}
      <div className="grid grid-cols-2 gap-2">
        {filters.map((f, i) => (
          <div key={i} className="flex items-center gap-1.5 bg-zinc-900 rounded p-1">
            <SignalPicker
              value={{ type: 'item', name: f.name, quality: f.quality && f.quality !== 'normal' ? f.quality : undefined }}
              allowEmpty={false}
              onChange={(s) => s && s.type === 'item' && edit(() => { f.name = s.name; f.quality = s.quality ?? 'normal'; })}
            />
            <NumberInput value={f.count ?? 0} onChange={(n) => edit(() => (f.count = Math.max(0, n)))} className="flex-1 min-w-0" />
            <button onClick={() => edit(() => chest.removeRequest(f))} className="text-zinc-500 hover:text-red-400 p-1">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
      {filters.some((f) => f.name && !deliverable(f.name)) && (
        <p className="text-amber-400">
          {filters.filter((f) => f.name && !deliverable(f.name)).map((f) => signalDisplay({ type: 'item', name: f.name }).label).join(', ')}: only exists in the cursor, so robots never bring it. It is not requested.
        </p>
      )}
      <label className="flex items-center gap-2 text-zinc-300">
        <input type="checkbox" checked={chest.requestsFromCircuit} onChange={(e) => edit(() => chest.setCircuit('set_requests', e.target.checked))} /> set requests from the circuit (positive item signals)
      </label>
      <label className="flex items-center gap-2 text-zinc-300">
        <input type="checkbox" checked={chest.sendsContents} onChange={(e) => edit(() => chest.setCircuit('read_contents', e.target.checked))} /> send contents to the circuit
      </label>
      {chest.requestsFromCircuit && chest.sendsContents && (
        <p className="text-amber-400">Both on the same wire: what the chest holds is requested again, so it never stops asking.</p>
      )}
      <div className="flex items-center gap-2 text-zinc-300">
        <span className="flex-1">Delivery time (ticks)</span>
        <NumberInput value={chest.deliveryTicks ?? DEFAULT_DELIVERY_TICKS} onChange={(n) => edit(() => (chest.deliveryTicks = Math.max(0, Math.round(n))))} className="w-24" />
      </div>
      <label className="flex items-center gap-2 text-zinc-300">
        <input type="checkbox" checked={!!chest.unlimited} onChange={(e) => edit(() => (chest.unlimited = e.target.checked || undefined))} /> unlimited supply (items come from nowhere, for testing circuits)
      </label>
      <p className="text-zinc-500">
        When something is missing, a delivery comes after this time and brings what is missing then, all at once, as robots would. It is taken from the active provider, buffer, then the nearest passive provider and storage chests on the board{chest.name === 'buffer-chest' ? ' (not from other buffer chests)' : ''}; until they hold it, the order waits. Nothing is simulated in between. 60 ticks are a second.
      </p>
      {!chest.unlimited && !chest.supply && (
        <p className="text-amber-400">No provider, storage or buffer chest on the board: nothing will come. Add one, or tick unlimited supply.</p>
      )}
    </Box>
  );
};

const GenericConfig: React.FC<{ e: GenericEntity; edit: Edit }> = ({ e, edit }) => {
  const cat = catalogEntry(e.name);
  const eb = enableBehavior(e.name);
  const controls = controlsFor(e.name);
  const readable = canRead(e.name);
  const wireable = isWireable(e.name);
  return (
    <>
      <p className="text-zinc-400">
        {wireable ? (
          <>
            {cat?.cn ? `Circuit network: ${cat.cn}. ` : ''}
            <span className="text-amber-400">Physical behaviour is not simulated</span>; the circuit side below is. Unlisted blueprint settings are kept on export.
          </>
        ) : (
          'This entity has no circuit connection. It is decoration and is kept so blueprints round-trip.'
        )}
      </p>
      {e.name === 'train-stop' && (
        <Box title="Station name">
          <input
            aria-label="Station name"
            value={String(e.raw.station ?? '')}
            onChange={(ev) => edit(() => (e.raw = { ...e.raw, station: ev.target.value }))}
            className="w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 font-mono outline-none focus:border-amber-500"
          />
          <p className="text-zinc-500">
            Reads <b className="text-zinc-300">{stationLabel(String(e.raw.station ?? '')) || 'unnamed'}</b>. The game writes a signal inside a name as a tag, for example [virtual-signal=signal-A] Load.
          </p>
        </Box>
      )}
      {eb && wireable && (
        <Box
          title={eb.label + ' on condition'}
          right={
            <label className="flex items-center gap-1 text-zinc-400">
              <input type="checkbox" checked={e.useCondition} onChange={(ev) => edit(() => (e.useCondition = ev.target.checked))} /> use condition
            </label>
          }
        >
          <ConditionEditor cond={e.condition} edit={edit} />
          <p className="text-zinc-500">
            Now: <b className={e.conditionMet ? 'text-emerald-400' : 'text-red-400'}>{e.conditionMet ? 'condition true' : 'condition false'}</b>
            {eb.kind === 'enable' && ' — the entity works only while it is true.'}
            {eb.kind === 'close' && ' — the signal is closed (red) while it is true.'}
            {eb.kind === 'open' && ' — the gate opens while it is true.'}
            {eb.kind === 'switch' && ' — the switch is on while it is true.'}
          </p>
        </Box>
      )}
      {controls.length > 0 && wireable && (
        <Box title="Set from the circuit network">
          {controls.map((c) => (
            <div key={c.field} className="flex items-center gap-2">
              <label className="flex items-center gap-1 text-zinc-300 w-28">
                <input type="checkbox" checked={!!e.controlFlags[c.field]} onChange={(ev) => edit(() => (e.controlFlags[c.field] = ev.target.checked))} /> {c.label}
              </label>
              <SignalPicker value={e.controlSignals[c.field]} onChange={(s) => edit(() => (e.controlSignals[c.field] = s))} />
              <span className="font-mono text-zinc-300">{c.field in e.controlValues ? `= ${e.controlValues[c.field]}` : ''}</span>
            </div>
          ))}
        </Box>
      )}
      {readable && wireable && (
        <Box
          title={readLabel(e.name)}
          right={
            <SmallBtn onClick={() => edit(() => e.readings.push({ signal: { type: 'item', name: 'iron-plate' }, count: 100 }))}>
              <Plus className="w-3 h-3" /> Add value
            </SmallBtn>
          }
        >
          {e.readings.length === 0 && <p className="text-zinc-500 italic">Nothing reported. Add values to use this entity as a test input (the real game would read them from the world).</p>}
          <div className="grid grid-cols-2 gap-2">
            {e.readings.map((it, i) => (
              <div key={i} className="flex items-center gap-1.5 bg-zinc-900 rounded p-1">
                <SignalPicker value={it.signal} allowEmpty={false} onChange={(s) => s && edit(() => (it.signal = s))} />
                <NumberInput value={it.count} onChange={(n) => edit(() => (it.count = n))} className="flex-1 min-w-0" />
                <button onClick={() => edit(() => e.readings.splice(i, 1))} className="text-zinc-500 hover:text-red-400 p-1">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
          <p className="text-zinc-500">Stand-in values are simulator-only (not stored in blueprints).</p>
        </Box>
      )}
    </>
  );
};

const DisplayConfig: React.FC<{ d: DisplayPanel; edit: Edit }> = ({ d, edit }) => (
  <>
    <Box title="When not wired">
      <div className="flex items-center gap-2">
        <SignalPicker value={d.staticIcon} onChange={(s) => edit(() => (d.staticIcon = s))} />
        <input value={d.staticText} onChange={(e) => edit(() => (d.staticText = e.target.value))} placeholder="text" className="flex-1 bg-zinc-800 border border-zinc-600 rounded px-2 py-1" />
      </div>
    </Box>
    <Box
      title="Messages (first matching condition is shown)"
      right={
        <SmallBtn onClick={() => edit(() => d.messages.push({ text: '', condition: { first_signal: { type: 'virtual', name: 'signal-A' }, comparator: '>', constant: 0 } }))}>
          <Plus className="w-3 h-3" /> Add message
        </SmallBtn>
      }
    >
      {d.messages.map((m, i) => (
        <div key={i} className="bg-zinc-900 rounded p-1.5 space-y-1.5">
          <div className="flex items-center gap-2">
            <SignalPicker value={m.icon} onChange={(s) => edit(() => (m.icon = s))} />
            <input value={m.text} onChange={(e) => edit(() => (m.text = e.target.value))} placeholder="text" className="flex-1 bg-zinc-800 border border-zinc-600 rounded px-2 py-1" />
            <button onClick={() => edit(() => d.messages.splice(i, 1))} className="text-zinc-500 hover:text-red-400 p-1">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
          {m.condition && <ConditionEditor cond={m.condition} edit={edit} />}
        </div>
      ))}
    </Box>
  </>
);
