import React from 'react';
import { TriangleAlert } from 'lucide-react';
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { longWires, longWireWarning } from '../../core/wire-reach.js';

/** Stays over the board while some wire could not be built in the game. */
export const LongWireNotice: React.FC<{ world: SimulationWorld; onShow: (entityIds: number[]) => void }> = ({ world, onShow }) => {
  const wires = longWires(world);
  if (!wires.length) return null;
  return (
    <div className="absolute bottom-7 right-2 z-20 flex items-center gap-2 max-w-sm rounded-lg border border-amber-500/70 bg-zinc-900/95 px-3 py-1.5 text-xs text-zinc-200 shadow-lg">
      <TriangleAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
      <span>{longWireWarning(wires.length)}</span>
      <button
        onClick={() => onShow(Array.from(new Set(wires.flatMap((w) => [w.fromEntityId, w.toEntityId]))))}
        title="Selects the entities at the ends of these wires"
        className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700"
      >
        Show
      </button>
    </div>
  );
};
