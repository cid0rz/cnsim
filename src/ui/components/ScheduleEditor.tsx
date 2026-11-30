/** The schedule of a train, edited in the settings window of any of its cars. */
import React from 'react';
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { CONDITION_TYPES, Interrupt, Schedule, ScheduleRecord, WaitCondition, conditionOfType, stationLabel } from '../../core/trains/schedule.js';
import { GenericEntity } from '../../core/entities/passive.js';
import { normalizeComparator } from '../../core/math/conditions.js';
import { normalizeSignal } from '../../core/types/signal.js';
import { NumberInput, SignalPicker } from './SignalPicker.js';
import { CompSelect, Operand, Select } from './fields.js';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';

type Edit = (fn: () => void) => void;

const STATIONS_LIST = 'cnsim-station-names';

const field = 'bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-xs font-mono outline-none focus:border-amber-500';

const Button: React.FC<{ onClick: () => void; title: string; children: React.ReactNode; disabled?: boolean }> = ({ onClick, title, children, disabled }) => (
  <button title={title} aria-label={title} disabled={disabled} onClick={onClick} className="flex items-center gap-1 px-1.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] disabled:opacity-30">
    {children}
  </button>
);

/** Moves the item at `i` one place up (-1) or down (+1). */
function move<T>(list: T[], i: number, by: -1 | 1) {
  const [item] = list.splice(i, 1);
  list.splice(i + by, 0, item);
}

const StationInput: React.FC<{ value: string; onChange: (v: string) => void; label: string }> = ({ value, onChange, label }) => (
  <span className="flex-1 min-w-48">
    <input aria-label={label} list={STATIONS_LIST} value={value} placeholder="station name" onChange={(e) => onChange(e.target.value)} className={`${field} w-full`} />
    {stationLabel(value) !== value && <span className="block text-[10px] text-zinc-500">reads {stationLabel(value)}</span>}
  </span>
);

const ConditionRow: React.FC<{ w: WaitCondition; set: (next: WaitCondition) => void; edit: Edit }> = ({ w, set, edit }) => {
  const circuit = w.type === 'circuit' || w.type === 'item_count' || w.type === 'fluid_count';
  const c = w.condition ?? {};
  const change = (patch: object) => edit(() => (w.condition = { ...c, ...patch }));
  const type = CONDITION_TYPES.some((t) => t.type === w.type) ? CONDITION_TYPES : [...CONDITION_TYPES, { type: w.type, label: `${w.type} (never met here)` }];
  return (
    <>
      <Select label="Condition type" value={w.type} options={type.map((t) => ({ v: t.type, l: t.label }))} onChange={(v) => edit(() => set(conditionOfType(v, w)))} />
      {circuit && (
        <>
          <SignalPicker value={normalizeSignal(c.first_signal)} wildcards="schedule" onChange={(s) => change({ first_signal: s })} />
          <CompSelect value={normalizeComparator(c.comparator)} onChange={(comparator) => change({ comparator })} />
          <Operand
            signal={normalizeSignal(c.second_signal)}
            constant={c.constant ?? 0}
            onSignal={(s) => change({ second_signal: s, constant: undefined })}
            onConstant={(n) => change({ constant: n, second_signal: undefined })}
          />
        </>
      )}
      {(w.type === 'time' || w.type === 'inactivity') && (
        <>
          <NumberInput value={w.ticks ?? 0} onChange={(n) => edit(() => (w.ticks = Math.max(0, n)))} className="w-20" />
          <span className="text-zinc-500">ticks = {+((w.ticks ?? 0) / 60).toFixed(2)} s</span>
        </>
      )}
      {w.station !== undefined && <StationInput label="Condition station" value={w.station} onChange={(v) => edit(() => (w.station = v))} />}
    </>
  );
};

/** A list of conditions joined by "and" and "or"; `get` and `set` keep it where it belongs. */
const Conditions: React.FC<{ list: WaitCondition[]; set: (list: WaitCondition[]) => void; edit: Edit }> = ({ list, set, edit }) => (
  <div className="space-y-1">
    {list.map((w, i) => (
      <div key={i} className="flex flex-wrap items-center gap-1.5">
        {i === 0 ? (
          <span className="w-10 text-right text-zinc-500">when</span>
        ) : (
          <button
            title="and / or — “and” binds tighter"
            onClick={() => edit(() => (w.compare_type = w.compare_type === 'or' ? 'and' : 'or'))}
            className={`w-10 rounded border py-0.5 text-[11px] ${w.compare_type === 'or' ? 'border-amber-600 text-amber-300' : 'border-zinc-700 text-zinc-300'}`}
          >
            {w.compare_type === 'or' ? 'or' : 'and'}
          </button>
        )}
        <ConditionRow w={w} edit={edit} set={(next) => set(list.map((x) => (x === w ? next : x)))} />
        <Button title="Remove condition" onClick={() => edit(() => set(list.filter((x) => x !== w)))}>
          <Trash2 className="w-3 h-3" />
        </Button>
      </div>
    ))}
    <Button title="Add condition" onClick={() => edit(() => set([...list, { ...conditionOfType('time'), ...(list.length ? { compare_type: 'and' as const } : {}) }]))}>
      <Plus className="w-3 h-3" /> condition
    </Button>
  </div>
);

const Records: React.FC<{ list: ScheduleRecord[]; set: (list: ScheduleRecord[]) => void; edit: Edit; noun: string }> = ({ list, set, edit, noun }) => (
  <div className="space-y-2">
    {list.map((record, i) => (
      <div key={i} className="border border-zinc-800 rounded p-2 space-y-1.5">
        <div className="flex items-start gap-1.5">
          <span className="w-5 pt-1 text-right text-zinc-500">{i + 1}</span>
          <StationInput label={`${noun} ${i + 1} station`} value={record.station ?? ''} onChange={(v) => edit(() => (record.station = v))} />
          <Button title="Move up" disabled={i === 0} onClick={() => edit(() => move(list, i, -1))}>
            <ArrowUp className="w-3 h-3" />
          </Button>
          <Button title="Move down" disabled={i === list.length - 1} onClick={() => edit(() => move(list, i, 1))}>
            <ArrowDown className="w-3 h-3" />
          </Button>
          <Button title={`Remove ${noun.toLowerCase()}`} onClick={() => edit(() => set(list.filter((x) => x !== record)))}>
            <Trash2 className="w-3 h-3" />
          </Button>
        </div>
        <Conditions list={record.wait_conditions ?? []} edit={edit} set={(next) => (record.wait_conditions = next)} />
      </div>
    ))}
    <Button title={`Add ${noun.toLowerCase()}`} onClick={() => edit(() => set([...list, { station: '', wait_conditions: [conditionOfType('time')] }]))}>
      <Plus className="w-3 h-3" /> {noun.toLowerCase()}
    </Button>
  </div>
);

const Heading: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">{children}</div>
);

const InterruptEditor: React.FC<{ interrupt: Interrupt; schedule: Schedule; edit: Edit }> = ({ interrupt, schedule, edit }) => {
  const list = schedule.interrupts!;
  const i = list.indexOf(interrupt);
  return (
    <div className="border border-sky-900 rounded p-2 space-y-2">
      <div className="flex items-center gap-1.5">
        <input aria-label="Interrupt name" value={interrupt.name} onChange={(e) => edit(() => (interrupt.name = e.target.value))} className={`${field} flex-1`} />
        <Button title="Check this interrupt earlier" disabled={i === 0} onClick={() => edit(() => move(list, i, -1))}>
          <ArrowUp className="w-3 h-3" />
        </Button>
        <Button title="Check this interrupt later" disabled={i === list.length - 1} onClick={() => edit(() => move(list, i, 1))}>
          <ArrowDown className="w-3 h-3" />
        </Button>
        <Button title="Remove interrupt" onClick={() => edit(() => (schedule.interrupts = list.filter((x) => x !== interrupt)))}>
          <Trash2 className="w-3 h-3" />
        </Button>
      </div>
      <Conditions list={interrupt.conditions ?? []} edit={edit} set={(next) => (interrupt.conditions = next)} />
      <div className="text-zinc-500">then go to</div>
      <Records list={interrupt.targets ?? []} edit={edit} noun="Added stop" set={(next) => (interrupt.targets = next)} />
      <label className="flex items-center gap-2 text-zinc-400">
        <input type="checkbox" checked={!!interrupt.inside_interrupt} onChange={(e) => edit(() => (interrupt.inside_interrupt = e.target.checked))} />
        May cut in while another interrupt's stops remain
      </label>
    </div>
  );
};

export const ScheduleEditor: React.FC<{ world: SimulationWorld; car: number; edit: Edit }> = ({ world, car, edit }) => {
  const trains = world.trains;
  const found = trains.scheduleOf(car);
  if (!found) {
    return world.getEntity(car)?.name === 'locomotive' ? (
      <div className="space-y-2">
        <p className="text-zinc-400">This locomotive has no schedule, so it is not a train here.</p>
        <Button title="Add a schedule" onClick={() => edit(() => trains.addSchedule(car))}>
          <Plus className="w-3 h-3" /> schedule
        </Button>
      </div>
    ) : (
      <p className="text-zinc-400">This wagon is not part of a train with a schedule. Edit one of its locomotives.</p>
    );
  }
  const { schedule } = found;
  const number = trains.trainOf(car) + 1;
  const others = found.trains.filter((n) => n !== number);
  const stops = Array.from(world.entities.values())
    .filter((e): e is GenericEntity => e instanceof GenericEntity && e.name === 'train-stop')
    .map((e) => String(e.raw.station ?? ''));
  const records = [...(schedule.records ?? []), ...(schedule.interrupts ?? []).flatMap((i) => i.targets ?? [])];
  const names = [...new Set([...stops, ...records.map((r) => r.station ?? '')])].filter(Boolean).sort();
  return (
    <div className="space-y-3">
      <datalist id={STATIONS_LIST}>
        {names.map((n) => (
          <option key={n} value={n}>
            {stationLabel(n)}
          </option>
        ))}
      </datalist>
      <p className="text-zinc-400">
        Train {number}
        {others.length > 0 && <span className="text-amber-300"> · shared with {others.length > 1 ? 'trains' : 'train'} {others.join(', ')}: changes apply to all of them</span>}
        {schedule.group ? ` · group ${schedule.group}` : ''}
      </p>
      <Heading>Stops</Heading>
      <Records list={schedule.records ?? []} edit={edit} noun="Stop" set={(next) => (schedule.records = next)} />
      <Heading>Interrupts</Heading>
      <p className="text-zinc-500">Checked in order each time a train is about to leave a stop. The first one whose conditions hold adds its stops.</p>
      {(schedule.interrupts ?? []).map((interrupt, i) => (
        <InterruptEditor key={i} interrupt={interrupt} schedule={schedule} edit={edit} />
      ))}
      <Button
        title="Add interrupt"
        onClick={() => edit(() => (schedule.interrupts = [...(schedule.interrupts ?? []), { name: `Interrupt ${(schedule.interrupts?.length ?? 0) + 1}`, conditions: [conditionOfType('empty')], targets: [] }]))}
      >
        <Plus className="w-3 h-3" /> interrupt
      </Button>
    </div>
  );
};
