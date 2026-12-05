import React from 'react';
import { Lock } from 'lucide-react';
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { PUZZLE_LEVELS } from '../../minigame/puzzle-definitions.js';

interface Props {
  world: SimulationWorld;
  /** Shows the level's description and tests. */
  onOpen: () => void;
  onLeave: () => void;
}

/** Stays over the board while it is a challenge, so that locked pieces never come as a surprise. */
export const ChallengeBanner: React.FC<Props> = ({ world, onOpen, onLeave }) => {
  const level = PUZZLE_LEVELS.find((l) => l.id === world.challenge) ?? world.challengeDef;
  // boards saved before the challenge was remembered still have their locked pieces
  const locked = Array.from(world.entities.values()).some((e) => e.locked);
  if (!level && !locked) return null;
  return (
    <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 whitespace-nowrap rounded-lg border border-amber-500/70 bg-zinc-900/95 px-3 py-1.5 text-xs text-zinc-200 shadow-lg">
      <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
      <span>
        {level ? (
          <>
            Challenge: <b className="text-amber-300">{level.title}</b>
          </>
        ) : (
          <b className="text-amber-300">Challenge board</b>
        )}
        {locked && <span className="text-zinc-400"> · yellow pieces are locked</span>}
      </span>
      {level && (
        <button onClick={onOpen} className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700">
          Goal
        </button>
      )}
      <button
        onClick={onLeave}
        title="Keeps the circuit and unlocks every piece (Ctrl+Z restores the challenge)"
        className="px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-500 text-zinc-950 font-semibold"
      >
        Leave challenge
      </button>
    </div>
  );
};
