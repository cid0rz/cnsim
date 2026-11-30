import React from 'react';
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { Point } from '../../core/trains/train-system.js';
import { NumberInput } from './SignalPicker.js';
import { LiveTrainCard, TrainCard } from './TrainCard.js';

interface Props {
  world: SimulationWorld;
  tick: number;
  selectedId: number | null;
  liveTrain: number | null;
  /** After a change of the settings. */
  onChange: () => void;
  onShow: (at: Point) => void;
  onSelect: (car: number) => void;
  onSelectLive: (train: number) => void;
  onEdit: (car: number) => void;
}

/** The trains of a board: what each is doing, carries and will do next. */
export const TrainsPanel: React.FC<Props> = ({ world, selectedId, liveTrain, onChange, onShow, onSelect, onSelectLive, onEdit }) => {
  const system = world.trains;
  const unsupported = system.unsupported();
  if (world.live) {
    return (
      <div className="p-3 space-y-3 text-xs text-zinc-100">
        <p className="text-zinc-500">
          {world.liveTrains
            ? world.liveTrains.length
              ? 'These are the trains in your game, as of the tick shown.'
              : 'The game reports no trains around this circuit.'
            : 'This version of the mod does not report trains: quit Factorio and run npm run install-mod.'}
        </p>
        {world.liveTrains?.map((train) => (
          <LiveTrainCard key={train.id} train={train} selected={train.id === liveTrain} onSelect={() => onSelectLive(train.id)} onShow={() => onShow(train.cars[0])} />
        ))}
      </div>
    );
  }
  return (
    <div className="p-3 space-y-3 text-xs text-zinc-100">
      <p className="text-zinc-500">
        Trains follow their schedules without rails: a trip takes time in proportion to the straight distance between the stops, with no signals, blocks or fuel. Inserters
        move items while a train stands. Click a train to inspect it, double-click it to edit its schedule.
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
        Train speed
        <NumberInput
          value={system.settings.speed}
          disabled={!system.settings.enabled}
          onChange={(n) => {
            system.settings.speed = Math.min(1000, Math.max(1, n));
            onChange();
          }}
          className="w-16"
        />
        <span className="text-zinc-500">tiles/s · 100 tiles take {+(100 / system.settings.speed).toFixed(1)} s</span>
      </label>
      {unsupported.length > 0 && <p className="text-amber-400">Never met here: {unsupported.join(', ')}.</p>}
      {system.trains.map((train, n) => {
        const car = train.cars[0].id;
        const place = system.place(n);
        return (
          <TrainCard
            key={car}
            world={world}
            n={n}
            selected={selectedId !== null && train.cars.some((c) => c.id === selectedId)}
            onSelect={() => onSelect(car)}
            onShow={() => onShow(place.moving ? place.at : place.cars[0])}
            onEdit={() => onEdit(car)}
          />
        );
      })}
    </div>
  );
};
