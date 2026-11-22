import React, { useState } from 'react';
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { ConstantCombinator } from '../../core/entities/constant-combinator.js';
import { DeciderCombinator } from '../../core/entities/decider-combinator.js';
import { SmallLamp } from '../../core/entities/small-lamp.js';
import { X, Copy, Check, Upload, Download, Sparkles } from 'lucide-react';

interface BlueprintModalProps {
  world: SimulationWorld;
  isOpen: boolean;
  onClose: () => void;
  onLoaded: () => void;
}

export const BlueprintModal: React.FC<BlueprintModalProps> = ({
  world,
  isOpen,
  onClose,
  onLoaded
}) => {
  const [tab, setTab] = useState<'import' | 'export' | 'presets'>('import');
  const [importString, setImportString] = useState('');
  const [exportString, setExportString] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleOpenExport = () => {
    setTab('export');
    try {
      const bp = world.exportBlueprint('CNSim Circuit');
      setExportString(bp);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to export blueprint');
    }
  };

  const handleImport = () => {
    try {
      if (!importString.trim()) {
        setError('Please paste a blueprint string first.');
        return;
      }
      world.loadBlueprint(importString);
      setError(null);
      onLoaded();
      onClose();
    } catch (err: any) {
      setError(`Import failed: ${err.message || 'Invalid blueprint string'}`);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(exportString);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const loadPreset = (presetKey: string) => {
    if (presetKey === 'clock') {
      world.reset();
      const c1 = world.getNextEntityId();
      const c2 = world.getNextEntityId();
      const pole = world.getNextEntityId();

      const pulse = new ConstantCombinator(
        c1,
        { x: 3, y: 5 },
        0,
        [{ enabled: true, filters: [{ signal: { type: 'virtual', name: 'signal-dot' }, count: 1 }] }]
      );
      const decider = new DeciderCombinator(
        c2,
        { x: 6, y: 5 },
        0,
        {
          conditions: [
            {
              first_signal: { type: 'virtual', name: 'signal-T' },
              comparator: '<',
              second_constant: 60
            }
          ],
          outputs: [
            {
              signal: { type: 'virtual', name: 'signal-T' },
              copy_count_from_input: true
            }
          ]
        }
      );
      const lamp = new SmallLamp(
        pole,
        { x: 9, y: 5 },
        0,
        {
          first_signal: { type: 'virtual', name: 'signal-T' },
          comparator: '>',
          second_constant: 0
        }
      );

      world.addEntity(pulse);
      world.addEntity(decider);
      world.addEntity(lamp);

      world.addWire(c1, 1, c2, 1, 'green');
      world.addWire(c2, 3, c2, 1, 'red');
      world.addWire(c2, 3, pole, 1, 'red');
    } else if (presetKey === 'latch') {
      world.reset();
      const d1 = world.getNextEntityId();
      const setInput = world.getNextEntityId();
      const rstInput = world.getNextEntityId();
      const outLamp = world.getNextEntityId();

      const setCC = new ConstantCombinator(setInput, { x: 2, y: 3 }, 0, [
        { enabled: true, filters: [] }
      ]);
      setCC.customName = 'Set Input (Pulse S=1)';

      const rstCC = new ConstantCombinator(rstInput, { x: 2, y: 7 }, 0, [
        { enabled: true, filters: [] }
      ]);
      rstCC.customName = 'Reset Input (Pulse R=1)';

      const latchDecider = new DeciderCombinator(d1, { x: 6, y: 5 }, 0, {
        conditions: [
          {
            first_signal: { type: 'virtual', name: 'signal-S' },
            comparator: '>',
            second_signal: { type: 'virtual', name: 'signal-R' }
          }
        ],
        outputs: [
          {
            signal: { type: 'virtual', name: 'signal-S' },
            copy_count_from_input: false,
            constant: 1
          }
        ]
      });

      const lamp = new SmallLamp(outLamp, { x: 9, y: 5 }, 0, {
        first_signal: { type: 'virtual', name: 'signal-S' },
        comparator: '>',
        second_constant: 0
      });

      world.addEntity(setCC);
      world.addEntity(rstCC);
      world.addEntity(latchDecider);
      world.addEntity(lamp);

      world.addWire(setInput, 1, d1, 1, 'green');
      world.addWire(rstInput, 1, d1, 1, 'green');
      world.addWire(d1, 3, d1, 1, 'red');
      world.addWire(d1, 3, outLamp, 1, 'red');
    }

    world.aggregateWireNetworks();
    onLoaded();
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4 font-sans text-zinc-100">
      <div className="bg-zinc-900 border-2 border-zinc-700 rounded-lg shadow-2xl max-w-xl w-full flex flex-col overflow-hidden">
        {/* Header Tabs */}
        <div className="bg-zinc-800 border-b border-zinc-700 px-4 py-2 flex items-center justify-between">
          <div className="flex gap-2">
            <button
              onClick={() => {
                setTab('import');
                setError(null);
              }}
              className={`px-3 py-1.5 rounded text-xs font-bold transition flex items-center gap-1.5 ${
                tab === 'import' ? 'bg-amber-600 text-zinc-900' : 'text-zinc-400 hover:bg-zinc-700'
              }`}
            >
              <Upload className="w-3.5 h-3.5" /> Import
            </button>
            <button
              onClick={handleOpenExport}
              className={`px-3 py-1.5 rounded text-xs font-bold transition flex items-center gap-1.5 ${
                tab === 'export' ? 'bg-amber-600 text-zinc-900' : 'text-zinc-400 hover:bg-zinc-700'
              }`}
            >
              <Download className="w-3.5 h-3.5" /> Export
            </button>
            <button
              onClick={() => {
                setTab('presets');
                setError(null);
              }}
              className={`px-3 py-1.5 rounded text-xs font-bold transition flex items-center gap-1.5 ${
                tab === 'presets' ? 'bg-amber-600 text-zinc-900' : 'text-zinc-400 hover:bg-zinc-700'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" /> Presets
            </button>
          </div>
          <button onClick={onClose} className="p-1 rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-700">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 space-y-3">
          {error && (
            <div className="p-2.5 bg-red-950/60 border border-red-800 rounded text-red-300 text-xs">
              {error}
            </div>
          )}

          {tab === 'import' && (
            <div className="space-y-3">
              <label className="text-xs text-zinc-300 block">
                Paste Factorio Blueprint String (starts with <code className="text-amber-400">0e...</code> or raw JSON):
              </label>
              <textarea
                value={importString}
                onChange={(e) => setImportString(e.target.value)}
                rows={8}
                placeholder="0eNq1WduOozgQ/Jc8hwW4eW75j0ajvQCk6m1N2mO4e7R4899HwtjTnbYQ..."
                className="w-full bg-zinc-950 border border-zinc-700 rounded p-2 text-xs font-mono text-zinc-200 focus:outline-none focus:border-amber-500 break-all resize-none"
              />
              <button
                onClick={handleImport}
                className="w-full py-2 bg-amber-600 hover:bg-amber-500 text-zinc-900 font-bold rounded text-xs shadow transition flex items-center justify-center gap-1.5"
              >
                <Upload className="w-4 h-4" /> Load Circuit into Simulator
              </button>
            </div>
          )}

          {tab === 'export' && (
            <div className="space-y-3">
              <label className="text-xs text-zinc-300 block">
                Factorio 2.0 Blueprint String (Ready to paste into real Factorio with Ctrl+V):
              </label>
              <textarea
                readOnly
                value={exportString}
                rows={8}
                className="w-full bg-zinc-950 border border-zinc-700 rounded p-2 text-xs font-mono text-zinc-300 focus:outline-none break-all resize-none select-all"
              />
              <button
                onClick={handleCopy}
                className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded text-xs shadow transition flex items-center justify-center gap-1.5"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Copied to Clipboard!' : 'Copy Blueprint to Clipboard'}
              </button>
            </div>
          )}

          {tab === 'presets' && (
            <div className="space-y-2">
              <p className="text-xs text-zinc-400 mb-2">
                Click a verified circuit archetype to immediately load and simulate it:
              </p>
              <div
                onClick={() => loadPreset('clock')}
                className="p-3 bg-zinc-800/80 hover:bg-zinc-750 border border-zinc-700 rounded cursor-pointer transition hover:border-amber-500"
              >
                <div className="font-bold text-xs text-amber-400">60-Tick Clock (1 Hz Oscillator)</div>
                <div className="text-[11px] text-zinc-400">
                  Loops T = T + 1 using a Decider condition T &lt; 60 to create a continuous 1-second pulse generator.
                </div>
              </div>
              <div
                onClick={() => loadPreset('latch')}
                className="p-3 bg-zinc-800/80 hover:bg-zinc-750 border border-zinc-700 rounded cursor-pointer transition hover:border-amber-500"
              >
                <div className="font-bold text-xs text-amber-400">RS-Latch (Bistable Memory Cell)</div>
                <div className="text-[11px] text-zinc-400">
                  Maintains its state (S=1) when pulsed by Set until Reset (R=1) arrives. Essential for accumulator backup power.
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
