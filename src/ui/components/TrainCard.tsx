/** One train in the side panel: a simulated one, or one the game reports in the live view. */
import React from 'react';
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { LiveTrain } from '../../core/live.js';
import { ScheduleRecord, conditionText, stationLabel } from '../../core/trains/schedule.js';
import { SignalMap, addSignals, signalMapEntries } from '../../core/types/signal.js';
import { SignalIcon } from './SignalPicker.js';
import { LocateFixed, Pencil } from 'lucide-react';

const TONE = { waiting: 'text-zinc-200', moving: 'text-sky-300', full: 'text-amber-300', 'no-path': 'text-red-300', idle: 'text-zinc-500' };

const Cargo: React.FC<{ cargo: SignalMap }> = ({ cargo }) => {
  const entries = signalMapEntries(cargo);
  return (
    <div className="flex flex-wrap gap-2">
      {entries.length === 0 && <span className="text-zinc-600 italic">empty</span>}
      {entries.map((c) => (
        <span key={c.key} className="flex items-center gap-1 font-mono">
          <SignalIcon signal={c.signal} size={16} /> {c.count.toLocaleString()}
        </span>
      ))}
    </div>
  );
};

const Frame: React.FC<{ title: string; note: string; selected?: boolean; onSelect?: () => void; onShow?: () => void; onEdit?: () => void; children: React.ReactNode }> = ({ title, note, selected, onSelect, onShow, onEdit, children }) => (
  <div className={`border rounded ${selected ? 'border-amber-500' : 'border-zinc-800'}`}>
    <div className="flex items-center gap-2 px-2 py-1 border-b border-zinc-800 bg-zinc-950">
      <button onClick={onSelect} disabled={!onSelect} title="Inspect this train" className="font-semibold enabled:hover:text-amber-300">
        {title}
      </button>
      <span className="flex-1 truncate text-zinc-500">{note}</span>
      {onEdit && (
        <button title="Edit the schedule" onClick={onEdit} className="text-zinc-400 hover:text-amber-300">
          <Pencil className="w-3.5 h-3.5" />
        </button>
      )}
      {onShow && (
        <button title="Show on the board" onClick={onShow} className="text-zinc-400 hover:text-amber-300">
          <LocateFixed className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
    <div className="px-2 py-1 space-y-1">{children}</div>
  </div>
);

const Entry: React.FC<{ record: ScheduleRecord; current: boolean; note?: string; detail?: boolean }> = ({ record, current, note, detail }) => (
  <li className={current ? 'text-amber-300' : 'text-zinc-400'}>
    {current ? '▸ ' : '   '}
    {stationLabel(record.station ?? '(rail)') || 'unnamed'}
    {note && <span className="text-zinc-500"> · added by {note}</span>}
    {detail && !!record.wait_conditions?.length && <Waits list={record.wait_conditions} />}
  </li>
);

const Waits: React.FC<{ list: NonNullable<ScheduleRecord['wait_conditions']> }> = ({ list }) => (
  <ul className="pl-5 text-zinc-500">
    {list.map((w, i) => (
      <li key={i}>
        {i > 0 && `${w.compare_type === 'or' ? 'or' : 'and'} `}
        {conditionText(w)}
      </li>
    ))}
  </ul>
);

interface Props {
  world: SimulationWorld;
  /** Index of the train. */
  n: number;
  /** Spell out the wait conditions and interrupts. */
  detail?: boolean;
  selected?: boolean;
  onSelect?: () => void;
  onShow?: () => void;
  onEdit?: () => void;
}

export const TrainCard: React.FC<Props> = ({ world, n, detail, ...actions }) => {
  const system = world.trains;
  const train = system.trains[n];
  const state = system.states[n];
  const records = train.schedule.records ?? [];
  const interrupts = train.schedule.interrupts ?? [];
  return (
    <Frame title={`Train ${train.number}`} note={`${train.cars.length - 1} cars behind${train.group ? ` · ${train.group}` : ''}`} {...actions}>
      {system.active ? (
        <>
          <div className={TONE[state.status]}>{system.describe(n)}</div>
          <Cargo cargo={system.cargo(n)} />
        </>
      ) : (
        <div className="text-zinc-500">The trains are not simulated now.</div>
      )}
      <ol className="text-[11px] whitespace-pre-wrap">
        {system.active && state.added.map((a, i) => <Entry key={`a${i}`} record={a.record} current={i === 0} note={a.interrupt} detail={detail} />)}
        {records.map((r, i) => (
          <Entry key={i} record={r} current={system.active && !state.added.length && i === state.index} detail={detail} />
        ))}
      </ol>
      {!records.length && <div className="text-[11px] text-zinc-500">No fixed stops.</div>}
      {interrupts.length > 0 && !detail && <div className="text-[11px] text-zinc-500">Interrupts: {interrupts.map((i) => i.name).join(', ')}</div>}
      {detail &&
        interrupts.map((interrupt, i) => (
          <div key={i} className="text-[11px] border-t border-zinc-800 pt-1">
            <div className="text-sky-300">{interrupt.name}</div>
            <Waits list={interrupt.conditions ?? []} />
            <ol className="whitespace-pre-wrap">
              {(interrupt.targets ?? []).map((r, j) => (
                <Entry key={j} record={r} current={false} detail />
              ))}
            </ol>
          </div>
        ))}
    </Frame>
  );
};

const STATES: Record<string, string> = {
  on_the_path: 'Travelling',
  arrive_signal: 'Braking for a signal',
  wait_signal: 'Waiting at a signal',
  arrive_station: 'Arriving',
  wait_station: 'Waiting at a station',
  no_schedule: 'No schedule',
  no_path: 'No path',
  destination_full: 'Destination full',
  manual_control: 'Driven by hand',
  manual_control_stop: 'Stopping, driven by hand'
};

export const LiveTrainCard: React.FC<{ train: LiveTrain; selected?: boolean; onSelect?: () => void; onShow?: () => void }> = ({ train, ...actions }) => {
  const cargo: SignalMap = {};
  for (const car of train.cars) addSignals(cargo, car.cargo);
  return (
    <Frame title={`Train ${train.id}`} note={`${train.cars.length} cars · in the game`} {...actions}>
      <div className={train.moving ? 'text-sky-300' : 'text-zinc-200'}>
        {STATES[train.state] ?? train.state.replace(/_/g, ' ')}
        {train.at ? ` · at ${stationLabel(train.at)}` : train.to ? ` · to ${stationLabel(train.to)}` : ''}
        {train.manual && !train.state.startsWith('manual') ? ' · manual mode' : ''}
      </div>
      <Cargo cargo={cargo} />
      <ol className="text-[11px] whitespace-pre-wrap">
        {train.records.map((station, i) => (
          <Entry key={i} record={{ station }} current={i === train.current} />
        ))}
      </ol>
    </Frame>
  );
};
