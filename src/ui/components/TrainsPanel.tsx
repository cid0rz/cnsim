import React from 'react';
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { stationLabel, ScheduleRecord } from '../../core/trains/schedule.js';
import { Point } from '../../core/trains/train-system.js';
import { signalMapEntries } from '../../core/types/signal.js';
import { NumberInput, SignalIcon } from './SignalPicker.js';
import { LocateFixed } from 'lucide-react';

interface Props {
  world: SimulationWorld;
  tick: number;
  /** After a change of the settings. */
  onChange: () => void;
  onShow: (at: Point) => void;
}

const TONE = { waiting: 'text-zinc-200', moving: 'text-sky-300', full: 'text-amber-300', 'no-path': 'text-red-300', idle: 'text-zinc-500' };

/** The simulated trains of a board: what each is doing, carries and will do next. */
export const TrainsPanel: React.FC<Props> = ({ world, onChange, onShow }) => {
  const system = world.trains;
  const unsupported = system.unsupported();
  return (
    <div className="p-3 space-y-3 text-xs text-zinc-100">
      <p className="text-zinc-500">
        Trains follow the blueprint's schedules without rails: every trip takes the same time, with no signals, blocks or fuel. Inserters move items while a train stands.
      </p>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={system.settings.enabled}
          onChange={(e) => {
            system.settings.enabled = e.target.checked;
            world.resetSimulation(); // trains and chests start over
            onChange();
          }}
        />
        Simulate the trains
        <span className="text-zinc-500">(changing this resets)</span>
      </label>
      <label className="flex items-center gap-2">
        Ticks per trip
        <NumberInput
          value={system.settings.travelTicks}
          disabled={!system.settings.enabled}
          onChange={(n) => {
            system.settings.travelTicks = Math.min(100000, Math.max(1, n));
            onChange();
          }}
          className="w-24"
        />
        <span className="text-zinc-500">{(system.settings.travelTicks / 60).toFixed(1)} s</span>
      </label>
      {unsupported.length > 0 && <p className="text-amber-400">Never met here: {unsupported.join(', ')}.</p>}
      {world.live && <p className="text-zinc-500">The live view shows the game, so the simulated trains are away.</p>}
      {system.active &&
        system.trains.map((train, n) => {
          const state = system.states[n];
          const cargo = signalMapEntries(system.cargo(n));
          const records = train.schedule.records ?? [];
          const place = system.place(n);
          return (
            <div key={train.cars[0].id} className="border border-zinc-800 rounded">
              <div className="flex items-center gap-2 px-2 py-1 border-b border-zinc-800 bg-zinc-950">
                <span className="font-semibold">Train {train.number}</span>
                <span className="flex-1 truncate text-zinc-500">
                  {train.cars.length - 1} cars behind{train.group ? ` · ${train.group}` : ''}
                </span>
                <button title="Show on the board" onClick={() => onShow(place.moving ? place.at : place.cars[0])} className="text-zinc-400 hover:text-amber-300">
                  <LocateFixed className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="px-2 py-1 space-y-1">
                <div className={TONE[state.status]}>{system.describe(n)}</div>
                <div className="flex flex-wrap gap-2">
                  {cargo.length === 0 && <span className="text-zinc-600 italic">empty</span>}
                  {cargo.map((c) => (
                    <span key={c.key} className="flex items-center gap-1 font-mono">
                      <SignalIcon signal={c.signal} size={16} /> {c.count.toLocaleString()}
                    </span>
                  ))}
                </div>
                <ol className="text-[11px]">
                  {state.added.map((a, i) => (
                    <Entry key={`a${i}`} record={a.record} current={i === 0} note={a.interrupt} />
                  ))}
                  {records.map((r, i) => (
                    <Entry key={i} record={r} current={!state.added.length && i === state.index} />
                  ))}
                </ol>
                {!!train.schedule.interrupts?.length && (
                  <div className="text-[11px] text-zinc-500">Interrupts: {train.schedule.interrupts.map((i) => i.name).join(', ')}</div>
                )}
              </div>
            </div>
          );
        })}
    </div>
  );
};

const Entry: React.FC<{ record: ScheduleRecord; current: boolean; note?: string }> = ({ record, current, note }) => (
  <li className={current ? 'text-amber-300' : 'text-zinc-400'}>
    {current ? '▸ ' : '   '}
    {stationLabel(record.station ?? '(rail)')}
    {note && <span className="text-zinc-500"> · added by {note}</span>}
  </li>
);
