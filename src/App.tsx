import React, { useState, useEffect, useRef } from 'react';
import { SimulationWorld } from './core/engine/simulation-world.js';
import { BaseEntity } from './core/entities/base-entity.js';
import { CircuitCanvas, ToolMode } from './renderer/circuit-canvas.js';
import { WaveformOscilloscope } from './debugger/waveform-oscilloscope.js';
import { EntityConfigModal } from './ui/components/EntityConfigModal.js';
import { BlueprintModal } from './ui/components/BlueprintModal.js';
import { MinigamePanel } from './ui/components/MinigamePanel.js';
import {
  Play,
  Pause,
  SkipForward,
  SkipBack,
  RotateCcw,
  Sliders,
  FileCode,
  Trophy,
  MousePointer,
  Scissors,
  Layers,
  Sparkles
} from 'lucide-react';

export const App: React.FC = () => {
  // Master Simulation World instance
  const worldRef = useRef<SimulationWorld>(new SimulationWorld());
  const world = worldRef.current;

  // React state for triggers and UI updates
  const [, setTickCounter] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [tps, setTps] = useState<number>(60);
  const [toolMode, setToolMode] = useState<ToolMode>('select');
  const [selectedEntity, setSelectedEntity] = useState<BaseEntity | null>(null);
  const [editingEntity, setEditingEntity] = useState<BaseEntity | null>(null);
  const [blueprintModalOpen, setBlueprintModalOpen] = useState(false);
  const [isMinigameOpen, setIsMinigameOpen] = useState(false);
  const [isScopeExpanded, setIsScopeExpanded] = useState(true);

  // Simulation tick loop
  useEffect(() => {
    if (!isPlaying) return;

    const intervalMs = 1000 / tps;
    const interval = setInterval(() => {
      const running = world.step();
      setTickCounter((t) => t + 1);
      if (!running) {
        setIsPlaying(false);
      }
    }, intervalMs);

    return () => clearInterval(interval);
  }, [isPlaying, tps, world]);

  // Force re-render helper
  const refreshUI = () => {
    setTickCounter((t) => t + 1);
  };

  const handleStepForward = () => {
    setIsPlaying(false);
    world.step();
    refreshUI();
  };

  const handleStepBackward = () => {
    setIsPlaying(false);
    world.stepBackward();
    refreshUI();
  };

  const handleReset = () => {
    setIsPlaying(false);
    world.reset();
    setSelectedEntity(null);
    setEditingEntity(null);
    refreshUI();
  };

  return (
    <div className="flex flex-col h-screen w-screen bg-zinc-950 text-zinc-100 overflow-hidden font-sans select-none">
      {/* Top Navigation & Controls Bar */}
      <header className="h-14 bg-zinc-900 border-b border-zinc-800 px-4 flex items-center justify-between z-20 shadow-md">
        {/* Brand / Logo */}
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-amber-500 to-orange-700 flex items-center justify-center shadow-lg border border-amber-400/40">
            <span className="font-mono font-black text-xs text-zinc-950">CN</span>
          </div>
          <div>
            <h1 className="font-bold text-sm text-zinc-100 flex items-center gap-2">
              Factorio Circuit Simulator
              <span className="text-[10px] px-1.5 py-0.2 bg-amber-500/20 text-amber-400 border border-amber-500/30 rounded font-mono">
                2.0 Space Age
              </span>
            </h1>
            <p className="text-[10px] text-zinc-400">Deterministic Logic & Debugger Lab</p>
          </div>
        </div>

        {/* Simulation Playback Toolbar */}
        <div className="flex items-center gap-1.5 bg-zinc-950/80 px-2.5 py-1 rounded-lg border border-zinc-800 shadow-inner">
          <button
            onClick={() => setIsPlaying(!isPlaying)}
            title={isPlaying ? 'Pause (Space)' : 'Simulate Continuously'}
            className={`px-3 py-1.5 rounded font-bold text-xs flex items-center gap-1.5 transition ${
              isPlaying
                ? 'bg-amber-600 hover:bg-amber-500 text-zinc-950 shadow-amber-500/20'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-500/20'
            }`}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isPlaying ? 'Pause' : 'Play'}
          </button>

          <button
            onClick={handleStepForward}
            title="Step Forward 1 Tick"
            className="p-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded text-xs transition"
          >
            <SkipForward className="w-4 h-4" />
          </button>

          <button
            onClick={handleStepBackward}
            title="Step Backward 1 Tick (Time Travel)"
            className="p-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded text-xs transition"
          >
            <SkipBack className="w-4 h-4" />
          </button>

          <button
            onClick={handleReset}
            title="Reset Simulation"
            className="p-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-red-400 rounded text-xs transition"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <div className="h-4 w-px bg-zinc-800 mx-1"></div>

          {/* Speed Selector */}
          <div className="flex items-center gap-1 text-xs">
            <span className="text-[11px] text-zinc-500">Speed:</span>
            {[1, 10, 60, 240].map((speed) => (
              <button
                key={speed}
                onClick={() => setTps(speed)}
                className={`px-1.5 py-0.5 rounded text-[11px] font-mono ${
                  tps === speed
                    ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40 font-bold'
                    : 'text-zinc-400 hover:bg-zinc-800'
                }`}
              >
                {speed === 60 ? '1x' : speed === 1 ? 'Slow' : `${speed / 60}x`}
              </button>
            ))}
          </div>

          <div className="h-4 w-px bg-zinc-800 mx-1"></div>

          {/* Tick Badge */}
          <div className="px-2 py-0.5 bg-zinc-900 rounded font-mono text-[11px] text-zinc-300 border border-zinc-800">
            Tick: <span className="text-amber-400 font-bold">{world.currentTick}</span>
          </div>
        </div>

        {/* Right Tools (Blueprint modal & Minigame toggle) */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setBlueprintModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-zinc-800 hover:bg-zinc-750 text-zinc-200 rounded text-xs border border-zinc-700 font-medium transition"
          >
            <FileCode className="w-3.5 h-3.5 text-amber-400" /> Blueprints
          </button>

          <button
            onClick={() => setIsMinigameOpen(!isMinigameOpen)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-bold border transition ${
              isMinigameOpen
                ? 'bg-amber-500 text-zinc-950 border-amber-400'
                : 'bg-zinc-800 hover:bg-zinc-750 text-zinc-300 border-zinc-700'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" /> Challenges
          </button>
        </div>
      </header>

      {/* Main Work Area */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Left Vertical Tool Palette */}
        <aside className="w-14 bg-zinc-900 border-r border-zinc-800 flex flex-col items-center py-3 gap-2 z-10 shadow-lg">
          <ToolButton
            active={toolMode === 'select'}
            onClick={() => setToolMode('select')}
            title="Select & Move (V)"
            icon={<MousePointer className="w-4 h-4" />}
          />

          <div className="w-8 h-px bg-zinc-800 my-1"></div>

          {/* Wiring Tools */}
          <ToolButton
            active={toolMode === 'wire-red'}
            onClick={() => setToolMode('wire-red')}
            title="Red Wire Cable (1)"
            icon={<span className="w-3.5 h-3.5 rounded-full bg-red-600 border border-red-400"></span>}
          />
          <ToolButton
            active={toolMode === 'wire-green'}
            onClick={() => setToolMode('wire-green')}
            title="Green Wire Cable (2)"
            icon={<span className="w-3.5 h-3.5 rounded-full bg-emerald-600 border border-emerald-400"></span>}
          />
          <ToolButton
            active={toolMode === 'wire-cutter'}
            onClick={() => setToolMode('wire-cutter')}
            title="Wire Cutter (X)"
            icon={<Scissors className="w-4 h-4 text-zinc-400" />}
          />

          <div className="w-8 h-px bg-zinc-800 my-1"></div>

          {/* Entities Placement Palette */}
          <ToolButton
            active={toolMode === 'place-constant'}
            onClick={() => setToolMode('place-constant')}
            title="Constant Combinator"
            badge="CC"
          />
          <ToolButton
            active={toolMode === 'place-arithmetic'}
            onClick={() => setToolMode('place-arithmetic')}
            title="Arithmetic Combinator"
            badge="AC"
          />
          <ToolButton
            active={toolMode === 'place-decider'}
            onClick={() => setToolMode('place-decider')}
            title="Decider Combinator"
            badge="DC"
          />
          <ToolButton
            active={toolMode === 'place-selector'}
            onClick={() => setToolMode('place-selector')}
            title="Selector Combinator (2.0)"
            badge="SC"
          />
          <ToolButton
            active={toolMode === 'place-lamp'}
            onClick={() => setToolMode('place-lamp')}
            title="Small Lamp"
            badge="💡"
          />
          <ToolButton
            active={toolMode === 'place-chest'}
            onClick={() => setToolMode('place-chest')}
            title="Storage Chest"
            badge="📦"
          />
          <ToolButton
            active={toolMode === 'place-pole'}
            onClick={() => setToolMode('place-pole')}
            title="Electric Pole (Wire Relay)"
            badge="⚡"
          />
        </aside>

        {/* Center Canvas */}
        <main className="flex-1 flex flex-col h-full relative">
          <CircuitCanvas
            world={world}
            toolMode={toolMode}
            onSelectEntity={setSelectedEntity}
            onEditEntity={(ent) => setEditingEntity(ent)}
            onWorldChange={refreshUI}
          />

          {/* Bottom Waveform Oscilloscope */}
          <WaveformOscilloscope
            world={world}
            isExpanded={isScopeExpanded}
            onToggleExpand={() => setIsScopeExpanded(!isScopeExpanded)}
          />
        </main>

        {/* Right Minigame Challenges Drawer */}
        {isMinigameOpen && (
          <MinigamePanel world={world} onLevelLoaded={refreshUI} />
        )}
      </div>

      {/* Entity Configuration Modal */}
      <EntityConfigModal
        entity={editingEntity}
        onClose={() => setEditingEntity(null)}
        onUpdate={refreshUI}
      />

      {/* Blueprint Import / Export Modal */}
      <BlueprintModal
        world={world}
        isOpen={blueprintModalOpen}
        onClose={() => setBlueprintModalOpen(false)}
        onLoaded={refreshUI}
      />
    </div>
  );
};

// Tool Button Helper
const ToolButton: React.FC<{
  active: boolean;
  onClick: () => void;
  title: string;
  icon?: React.ReactNode;
  badge?: string;
}> = ({ active, onClick, title, icon, badge }) => (
  <button
    onClick={onClick}
    title={title}
    className={`w-10 h-10 rounded-lg flex items-center justify-center transition border ${
      active
        ? 'bg-amber-600/30 text-amber-400 border-amber-500 shadow-md font-bold'
        : 'bg-zinc-800/80 hover:bg-zinc-750 text-zinc-300 border-zinc-700/60'
    }`}
  >
    {icon}
    {badge && <span className="font-mono text-xs">{badge}</span>}
  </button>
);
