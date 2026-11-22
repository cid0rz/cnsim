import React, { useState } from 'react';
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { PUZZLE_LEVELS, PuzzleLevel } from '../../minigame/puzzle-definitions.js';
import { Trophy, CheckCircle, AlertTriangle, Lightbulb, Play, RotateCcw, ChevronRight } from 'lucide-react';

interface MinigamePanelProps {
  world: SimulationWorld;
  onLevelLoaded: () => void;
}

export const MinigamePanel: React.FC<MinigamePanelProps> = ({ world, onLevelLoaded }) => {
  const [currentLevelIdx, setCurrentLevelIdx] = useState(0);
  const [showHint, setShowHint] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ passed: boolean; message: string } | null>(null);

  const level = PUZZLE_LEVELS[currentLevelIdx];

  const handleLoadLevel = (idx: number) => {
    setCurrentLevelIdx(idx);
    setShowHint(false);
    setTestResult(null);
    const targetLevel = PUZZLE_LEVELS[idx];
    targetLevel.setupWorld(world);
    world.aggregateWireNetworks();
    onLevelLoaded();
  };

  const handleVerify = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await level.runValidation(world);
      if (res.passed) {
        setTestResult({
          passed: true,
          message: 'Success! Your circuit passed all validation test vectors!'
        });
      } else {
        setTestResult({
          passed: false,
          message: res.error || 'Verification failed. Review the objective.'
        });
      }
    } catch (err: any) {
      setTestResult({
        passed: false,
        message: err.message || 'An error occurred during verification.'
      });
    } finally {
      setTesting(false);
      onLevelLoaded();
    }
  };

  const handleNextLevel = () => {
    if (currentLevelIdx < PUZZLE_LEVELS.length - 1) {
      handleLoadLevel(currentLevelIdx + 1);
    }
  };

  return (
    <div className="w-80 bg-zinc-900 border-l border-zinc-800 p-4 flex flex-col font-sans text-zinc-100 overflow-y-auto">
      {/* Header */}
      <div className="flex items-center gap-2 pb-3 border-b border-zinc-800">
        <Trophy className="w-5 h-5 text-amber-500" />
        <div>
          <h2 className="text-sm font-bold uppercase tracking-wider text-amber-400">
            Factorio Logic Lab
          </h2>
          <p className="text-[11px] text-zinc-400">Circuit Engineering Challenges</p>
        </div>
      </div>

      {/* Level Selector */}
      <div className="py-3">
        <label className="text-xs text-zinc-400 block mb-1">Select Challenge:</label>
        <div className="space-y-1">
          {PUZZLE_LEVELS.map((lvl, idx) => (
            <button
              key={lvl.id}
              onClick={() => handleLoadLevel(idx)}
              className={`w-full text-left px-2.5 py-1.5 rounded text-xs transition flex items-center justify-between ${
                idx === currentLevelIdx
                  ? 'bg-amber-600 text-zinc-900 font-bold'
                  : 'bg-zinc-800/80 hover:bg-zinc-750 text-zinc-300'
              }`}
            >
              <span className="truncate">{lvl.title}</span>
              <span className="text-[10px] uppercase font-mono opacity-80">{lvl.difficulty}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Active Level Card */}
      <div className="bg-zinc-950/70 p-3 rounded-lg border border-zinc-800 space-y-3 flex-1">
        <div>
          <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-400 font-bold uppercase">
            {level.difficulty}
          </span>
          <h3 className="font-bold text-sm text-zinc-100 mt-1">{level.title}</h3>
        </div>

        <p className="text-xs text-zinc-400 leading-relaxed">{level.description}</p>

        {/* Objective Box */}
        <div className="p-2.5 bg-zinc-900 rounded border border-zinc-700/80 space-y-1">
          <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wide block">
            Objective:
          </span>
          <p className="text-xs text-zinc-200 font-medium">{level.objective}</p>
        </div>

        {/* Hint Dropdown */}
        <div>
          <button
            onClick={() => setShowHint(!showHint)}
            className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-amber-400 transition"
          >
            <Lightbulb className="w-3.5 h-3.5 text-amber-500" />
            <span>{showHint ? 'Hide Engineering Hint' : 'Show Engineering Hint'}</span>
          </button>
          {showHint && (
            <p className="mt-1.5 text-xs text-amber-200/90 bg-amber-950/30 p-2 rounded border border-amber-900/50">
              {level.hint}
            </p>
          )}
        </div>

        {/* Validation Result Banner */}
        {testResult && (
          <div
            className={`p-3 rounded border text-xs ${
              testResult.passed
                ? 'bg-emerald-950/80 border-emerald-700 text-emerald-200'
                : 'bg-red-950/80 border-red-800 text-red-200'
            }`}
          >
            <div className="flex items-center gap-2 font-bold mb-1">
              {testResult.passed ? (
                <CheckCircle className="w-4 h-4 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-red-400" />
              )}
              <span>{testResult.passed ? 'Objective Achieved!' : 'Validation Error'}</span>
            </div>
            <p className="text-[11px] leading-relaxed">{testResult.message}</p>
          </div>
        )}
      </div>

      {/* Action Buttons */}
      <div className="pt-3 space-y-2">
        <button
          onClick={handleVerify}
          disabled={testing}
          className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold rounded text-xs shadow transition flex items-center justify-center gap-1.5"
        >
          <Play className="w-4 h-4" /> {testing ? 'Simulating Test Vectors...' : 'Verify Circuit'}
        </button>

        {testResult?.passed && currentLevelIdx < PUZZLE_LEVELS.length - 1 && (
          <button
            onClick={handleNextLevel}
            className="w-full py-2 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold rounded text-xs shadow transition flex items-center justify-center gap-1.5"
          >
            Next Level <ChevronRight className="w-4 h-4" />
          </button>
        )}

        <button
          onClick={() => handleLoadLevel(currentLevelIdx)}
          className="w-full py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded text-xs transition flex items-center justify-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Reset Challenge Level
        </button>
      </div>
    </div>
  );
};
