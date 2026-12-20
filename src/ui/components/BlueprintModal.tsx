import React, { useMemo, useState } from 'react';
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { decodeBlueprintString, extractBlueprints } from '../../core/blueprint/decoder.js';
import { EXAMPLES, loadExample } from '../../minigame/examples.js';
import { SHOWCASES } from '../../minigame/showcase/showcases.js';
import type { Probe } from '../../core/probes.js';
import { longWires, longWireWarning } from '../../core/wire-reach.js';
import { X, Copy, Check, Upload, Download, BookOpen } from 'lucide-react';

interface Props {
  world: SimulationWorld;
  isOpen: boolean;
  initialTab?: Tab;
  onClose: () => void;
  onBeforeChange: () => void;
  onLoaded: (warnings: string[], probes?: Probe[]) => void;
}

type Tab = 'import' | 'export' | 'examples';

export const BlueprintModal: React.FC<Props> = ({ world, isOpen, initialTab = 'import', onClose, onBeforeChange, onLoaded }) => {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [text, setText] = useState('');
  const [label, setLabel] = useState('CNSim circuit');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bookIndex, setBookIndex] = useState(0);

  React.useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setError(null);
    }
  }, [isOpen, initialTab]);

  const choices = useMemo(() => {
    if (!text.trim()) return [];
    try {
      return extractBlueprints(decodeBlueprintString(text));
    } catch {
      return [];
    }
  }, [text]);

  const exportString = useMemo(() => (isOpen && tab === 'export' ? world.exportBlueprint(label) : ''), [isOpen, tab, label, world.revision]);

  if (!isOpen) return null;
  const long = tab === 'export' ? longWires(world).length : 0;

  const doImport = () => {
    try {
      if (!text.trim()) throw new Error('Paste a blueprint string first.');
      decodeBlueprintString(text); // validate before touching the board
      onBeforeChange();
      const warnings = world.loadBlueprint(text, bookIndex);
      setError(null);
      onLoaded(warnings);
      onClose();
    } catch (e: any) {
      setError(e?.message ?? 'Invalid blueprint string');
    }
  };

  const tabBtn = (t: Tab, icon: React.ReactNode, l: string) => (
    <button
      onClick={() => setTab(t)}
      className={`flex items-center gap-1.5 px-3 py-2 text-xs border-b-2 ${tab === t ? 'border-amber-500 text-amber-300' : 'border-transparent text-zinc-400 hover:text-zinc-200'}`}
    >
      {icon} {l}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="bg-zinc-900 border border-zinc-600 rounded-lg shadow-2xl w-full max-w-2xl flex flex-col text-zinc-100 max-h-[88vh]">
        <div className="flex items-center border-b border-zinc-700 px-2">
          {tabBtn('import', <Upload className="w-3.5 h-3.5" />, 'Import')}
          {tabBtn('export', <Download className="w-3.5 h-3.5" />, 'Export')}
          {tabBtn('examples', <BookOpen className="w-3.5 h-3.5" />, 'Examples')}
          <div className="flex-1" />
          <button onClick={onClose} className="p-1 rounded hover:bg-zinc-700 text-zinc-400">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 overflow-y-auto text-xs space-y-3">
          {tab === 'import' && (
            <>
              <p className="text-zinc-400">
                Paste a blueprint string from Factorio (2.0 or 1.1) or raw blueprint JSON. Combinators, constant combinators, lamps, display panels, chests,
                poles and radars are simulated; other entities (inserters, belts, trains, machines…) are placed as wireable placeholders and re-exported unchanged.
              </p>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="0eNq..."
                spellCheck={false}
                className="w-full h-40 bg-zinc-950 border border-zinc-700 rounded p-2 font-mono text-[11px] outline-none focus:border-amber-500"
              />
              {choices.length > 1 && (
                <label className="flex items-center gap-2 text-zinc-300">
                  Blueprint book entry:
                  <select value={bookIndex} onChange={(e) => setBookIndex(Number(e.target.value))} className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1">
                    {choices.map((c, i) => (
                      <option key={i} value={i}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {choices.length === 1 && <p className="text-emerald-400">Found: {choices[0].label} ({choices[0].data.entities?.length ?? 0} entities)</p>}
              {error && <p className="text-red-400">{error}</p>}
              <div className="flex justify-end">
                <button onClick={doImport} className="px-4 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-zinc-950 font-semibold">
                  Import (replaces board)
                </button>
              </div>
            </>
          )}
          {tab === 'export' && (
            <>
              <label className="flex items-center gap-2 text-zinc-300">
                Label
                <input value={label} onChange={(e) => setLabel(e.target.value)} className="flex-1 bg-zinc-800 border border-zinc-700 rounded px-2 py-1" />
              </label>
              <textarea readOnly value={exportString} onFocus={(e) => e.target.select()} className="w-full h-40 bg-zinc-950 border border-zinc-700 rounded p-2 font-mono text-[11px]" />
              {long > 0 && <p className="text-amber-400">Warning: {longWireWarning(long)}. Move the entities closer or add electric poles.</p>}
              <p className="text-zinc-500">Factorio 2.0 blueprint string. Paste it in game with Ctrl+V or the blueprint library “Import string” button. Chest contents are not part of blueprints.</p>
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => {
                    navigator.clipboard?.writeText(exportString);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-zinc-950 font-semibold"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </>
          )}
          {tab === 'examples' && (
            <div className="space-y-2">
              <div className="font-semibold text-zinc-300">Basic circuits</div>
              {EXAMPLES.map((ex) => (
                <button
                  key={ex.id}
                  onClick={() => {
                    onBeforeChange();
                    loadExample(world, ex);
                    onLoaded([]);
                    onClose();
                  }}
                  className="w-full text-left p-3 rounded border border-zinc-700 bg-zinc-800/50 hover:bg-zinc-800 hover:border-amber-600/60"
                >
                  <div className="font-semibold text-sm">{ex.title}</div>
                  <div className="text-zinc-400 mt-0.5">{ex.description}</div>
                </button>
              ))}
              {SHOWCASES.map((s, i) => (
                <React.Fragment key={s.id}>
                  {(i === 0 || s.archive !== SHOWCASES[i - 1].archive) && <div className="pt-2 font-semibold text-zinc-300">{s.archive ? 'Archive: earlier versions' : 'Train systems'}</div>}
                <button
                  onClick={() => {
                    onBeforeChange();
                    if (s.build) {
                      world.clear();
                      onLoaded([], s.build(world));
                    } else {
                      world.loadBlueprint(s.blueprint ?? '');
                      onLoaded([], s.setUp?.(world));
                    }
                    onClose();
                  }}
                  className="w-full text-left p-3 rounded border border-zinc-700 bg-zinc-800/50 hover:bg-zinc-800 hover:border-amber-600/60"
                >
                  <div className="font-semibold text-sm">{s.title}</div>
                  <div className="text-zinc-400 mt-0.5">{s.description}</div>
                </button>
                </React.Fragment>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
