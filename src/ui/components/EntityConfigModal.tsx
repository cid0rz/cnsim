import React, { useState } from 'react';
import { BaseEntity } from '../../core/entities/base-entity.js';
import { ConstantCombinator } from '../../core/entities/constant-combinator.js';
import { ArithmeticCombinator } from '../../core/entities/arithmetic-combinator.js';
import { DeciderCombinator } from '../../core/entities/decider-combinator.js';
import { SelectorCombinator, SelectorMode } from '../../core/entities/selector-combinator.js';
import { SmallLamp } from '../../core/entities/small-lamp.js';
import { SIGNAL_CATALOG, findSignalCatalogEntry } from '../../core/types/signal-catalog.js';
import { SignalID } from '../../core/types/signal.js';
import { ArithmeticOp } from '../../core/math/int32.js';
import { Comparator } from '../../core/math/conditions.js';
import { X, Plus, Trash2, Check } from 'lucide-react';

interface EntityConfigModalProps {
  entity: BaseEntity | null;
  onClose: () => void;
  onUpdate: () => void;
}

export const EntityConfigModal: React.FC<EntityConfigModalProps> = ({
  entity,
  onClose,
  onUpdate
}) => {
  if (!entity) return null;

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-zinc-900 border-2 border-zinc-700 rounded-lg shadow-2xl max-w-xl w-full max-h-[85vh] flex flex-col text-zinc-100 overflow-hidden font-sans">
        {/* Header */}
        <div className="bg-zinc-800/90 px-4 py-3 border-b border-zinc-700 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-amber-500 inline-block"></span>
            <h3 className="font-bold uppercase tracking-wider text-sm text-zinc-200">
              {entity.name.replace('-', ' ')} #{entity.id}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="text-zinc-400 hover:text-zinc-100 p-1 rounded hover:bg-zinc-700 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body Content */}
        <div className="p-4 overflow-y-auto flex-1 space-y-4 text-sm">
          {entity instanceof ConstantCombinator && (
            <ConstantConfig combinator={entity} onUpdate={onUpdate} />
          )}
          {entity instanceof ArithmeticCombinator && (
            <ArithmeticConfig combinator={entity} onUpdate={onUpdate} />
          )}
          {entity instanceof DeciderCombinator && (
            <DeciderConfig combinator={entity} onUpdate={onUpdate} />
          )}
          {entity instanceof SelectorCombinator && (
            <SelectorConfig combinator={entity} onUpdate={onUpdate} />
          )}
          {entity instanceof SmallLamp && (
            <LampConfig lamp={entity} onUpdate={onUpdate} />
          )}
        </div>

        {/* Footer */}
        <div className="bg-zinc-800/80 px-4 py-3 border-t border-zinc-700 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-amber-600 hover:bg-amber-500 text-zinc-900 font-bold rounded shadow transition flex items-center gap-1.5"
          >
            <Check className="w-4 h-4" /> Done
          </button>
        </div>
      </div>
    </div>
  );
};

// Signal picker dropdown helper
const SignalPicker: React.FC<{
  value?: SignalID;
  onChange: (sig?: SignalID) => void;
  allowEmpty?: boolean;
}> = ({ value, onChange, allowEmpty = true }) => {
  const currentKey = value ? `${value.type}:${value.name}` : '';

  return (
    <select
      value={currentKey}
      onChange={(e) => {
        const val = e.target.value;
        if (!val) {
          onChange(undefined);
          return;
        }
        const [type, name] = val.split(':');
        onChange({ type: type as any, name });
      }}
      className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-zinc-200 focus:outline-none focus:border-amber-500 text-xs"
    >
      {allowEmpty && <option value="">(None)</option>}
      <optgroup label="Wildcard & Virtual Signals">
        {SIGNAL_CATALOG.filter((s) => s.category === 'virtual').map((s) => (
          <option key={`${s.id.type}:${s.id.name}`} value={`${s.id.type}:${s.id.name}`}>
            {s.label}
          </option>
        ))}
      </optgroup>
      <optgroup label="Items">
        {SIGNAL_CATALOG.filter((s) => s.category === 'item').map((s) => (
          <option key={`${s.id.type}:${s.id.name}`} value={`${s.id.type}:${s.id.name}`}>
            {s.label}
          </option>
        ))}
      </optgroup>
      <optgroup label="Fluids">
        {SIGNAL_CATALOG.filter((s) => s.category === 'fluid').map((s) => (
          <option key={`${s.id.type}:${s.id.name}`} value={`${s.id.type}:${s.id.name}`}>
            {s.label}
          </option>
        ))}
      </optgroup>
    </select>
  );
};

const ConstantConfig: React.FC<{
  combinator: ConstantCombinator;
  onUpdate: () => void;
}> = ({ combinator, onUpdate }) => {
  const [enabled, setEnabled] = useState(combinator.enabled);
  const [filters, setFilters] = useState(combinator.sections[0]?.filters ?? []);

  const handleToggle = () => {
    combinator.enabled = !enabled;
    setEnabled(combinator.enabled);
    combinator.commitOutputs();
    onUpdate();
  };

  const addFilter = () => {
    const updated = [
      ...filters,
      { signal: { type: 'item' as const, name: 'iron-plate' }, count: 10 }
    ];
    combinator.sections[0].filters = updated;
    setFilters(updated);
    combinator.commitOutputs();
    onUpdate();
  };

  const removeFilter = (idx: number) => {
    const updated = filters.filter((_, i) => i !== idx);
    combinator.sections[0].filters = updated;
    setFilters(updated);
    combinator.commitOutputs();
    onUpdate();
  };

  const updateFilter = (idx: number, signal: SignalID, count: number) => {
    const updated = [...filters];
    updated[idx] = { signal, count };
    combinator.sections[0].filters = updated;
    setFilters(updated);
    combinator.commitOutputs();
    onUpdate();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between bg-zinc-800 p-2.5 rounded border border-zinc-700">
        <span className="font-semibold text-zinc-300">Combinator State:</span>
        <button
          onClick={handleToggle}
          className={`px-3 py-1 rounded font-bold text-xs ${
            enabled ? 'bg-emerald-600 text-white' : 'bg-red-800 text-zinc-300'
          }`}
        >
          {enabled ? 'ON (Active)' : 'OFF (Disabled)'}
        </button>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-zinc-400 font-medium">Constant Signals to Emit:</span>
          <button
            onClick={addFilter}
            className="flex items-center gap-1 text-xs bg-zinc-700 hover:bg-zinc-600 px-2 py-1 rounded text-zinc-200"
          >
            <Plus className="w-3.5 h-3.5" /> Add Signal
          </button>
        </div>

        {filters.length === 0 ? (
          <p className="text-xs text-zinc-500 italic p-3 bg-zinc-950/40 rounded border border-zinc-800 text-center">
            No signals configured. Click "Add Signal" above to broadcast values.
          </p>
        ) : (
          <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
            {filters.map((f, idx) => (
              <div
                key={idx}
                className="flex items-center gap-2 bg-zinc-950/60 p-2 rounded border border-zinc-800"
              >
                <SignalPicker
                  value={f.signal}
                  onChange={(sig) => sig && updateFilter(idx, sig, f.count)}
                  allowEmpty={false}
                />
                <input
                  type="number"
                  value={f.count}
                  onChange={(e) =>
                    updateFilter(idx, f.signal, parseInt(e.target.value, 10) || 0)
                  }
                  className="w-24 bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-zinc-200 text-xs focus:outline-none focus:border-amber-500 font-mono"
                  placeholder="Count"
                />
                <button
                  onClick={() => removeFilter(idx)}
                  className="text-zinc-500 hover:text-red-400 p-1"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

const ArithmeticConfig: React.FC<{
  combinator: ArithmeticCombinator;
  onUpdate: () => void;
}> = ({ combinator, onUpdate }) => {
  const [params, setParams] = useState({ ...combinator.params });
  const [useLeftConstant, setUseLeftConstant] = useState(params.first_constant !== undefined);
  const [useRightConstant, setUseRightConstant] = useState(params.second_constant !== undefined);

  const sync = (newParams: typeof params) => {
    setParams(newParams);
    combinator.params = newParams;
    onUpdate();
  };

  const ops: ArithmeticOp[] = ['+', '-', '*', '/', '%', '^', '<<', '>>', 'AND', 'OR', 'XOR'];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center bg-zinc-950/50 p-3 rounded border border-zinc-800">
        {/* Left Operand */}
        <div className="space-y-1">
          <label className="text-xs text-zinc-400">Left Operand</label>
          <div className="flex gap-1">
            <button
              onClick={() => {
                setUseLeftConstant(false);
                sync({ ...params, first_constant: undefined });
              }}
              className={`text-[10px] px-1.5 py-0.5 rounded ${
                !useLeftConstant ? 'bg-amber-600 text-zinc-900 font-bold' : 'bg-zinc-800'
              }`}
            >
              Signal
            </button>
            <button
              onClick={() => {
                setUseLeftConstant(true);
                sync({ ...params, first_signal: undefined, first_constant: params.first_constant ?? 0 });
              }}
              className={`text-[10px] px-1.5 py-0.5 rounded ${
                useLeftConstant ? 'bg-amber-600 text-zinc-900 font-bold' : 'bg-zinc-800'
              }`}
            >
              Constant
            </button>
          </div>
          {useLeftConstant ? (
            <input
              type="number"
              value={params.first_constant ?? 0}
              onChange={(e) =>
                sync({ ...params, first_constant: parseInt(e.target.value, 10) || 0 })
              }
              className="w-full bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs font-mono"
            />
          ) : (
            <SignalPicker
              value={params.first_signal}
              onChange={(sig) => sync({ ...params, first_signal: sig })}
            />
          )}
        </div>

        {/* Operator */}
        <div className="space-y-1">
          <label className="text-xs text-zinc-400">Operation</label>
          <select
            value={params.operation}
            onChange={(e) => sync({ ...params, operation: e.target.value as ArithmeticOp })}
            className="w-full bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs font-mono text-center"
          >
            {ops.map((op) => (
              <option key={op} value={op}>
                {op}
              </option>
            ))}
          </select>
        </div>

        {/* Right Operand */}
        <div className="space-y-1">
          <label className="text-xs text-zinc-400">Right Operand</label>
          <div className="flex gap-1">
            <button
              onClick={() => {
                setUseRightConstant(false);
                sync({ ...params, second_constant: undefined });
              }}
              className={`text-[10px] px-1.5 py-0.5 rounded ${
                !useRightConstant ? 'bg-amber-600 text-zinc-900 font-bold' : 'bg-zinc-800'
              }`}
            >
              Signal
            </button>
            <button
              onClick={() => {
                setUseRightConstant(true);
                sync({ ...params, second_signal: undefined, second_constant: params.second_constant ?? 1 });
              }}
              className={`text-[10px] px-1.5 py-0.5 rounded ${
                useRightConstant ? 'bg-amber-600 text-zinc-900 font-bold' : 'bg-zinc-800'
              }`}
            >
              Constant
            </button>
          </div>
          {useRightConstant ? (
            <input
              type="number"
              value={params.second_constant ?? 0}
              onChange={(e) =>
                sync({ ...params, second_constant: parseInt(e.target.value, 10) || 0 })
              }
              className="w-full bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs font-mono"
            />
          ) : (
            <SignalPicker
              value={params.second_signal}
              onChange={(sig) => sync({ ...params, second_signal: sig })}
            />
          )}
        </div>
      </div>

      {/* Output Signal */}
      <div className="bg-zinc-950/50 p-3 rounded border border-zinc-800 space-y-2">
        <label className="text-xs text-zinc-400">Output Signal Target</label>
        <div className="flex items-center gap-3">
          <SignalPicker
            value={params.output_signal}
            onChange={(sig) => sync({ ...params, output_signal: sig })}
          />
          <span className="text-xs text-zinc-400">
            (Computes result $\to$ outputs onto connected wire)
          </span>
        </div>
      </div>
    </div>
  );
};

const DeciderConfig: React.FC<{
  combinator: DeciderCombinator;
  onUpdate: () => void;
}> = ({ combinator, onUpdate }) => {
  const [params, setParams] = useState({ ...combinator.params });

  const sync = (newParams: typeof params) => {
    setParams(newParams);
    combinator.params = newParams;
    onUpdate();
  };

  const comps: Comparator[] = ['>', '<', '=', '>=', '<=', '!='];

  const addCondition = () => {
    const updated = [
      ...params.conditions,
      {
        first_signal: { type: 'item' as const, name: 'iron-plate' },
        comparator: '>' as Comparator,
        second_constant: 0,
        compare_type: 'and' as const
      }
    ];
    sync({ ...params, conditions: updated });
  };

  const removeCondition = (idx: number) => {
    if (params.conditions.length <= 1) return;
    const updated = params.conditions.filter((_, i) => i !== idx);
    sync({ ...params, conditions: updated });
  };

  return (
    <div className="space-y-4">
      {/* Conditions Section */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-zinc-300">
            Factorio 2.0 Conditions (Chained):
          </span>
          <button
            onClick={addCondition}
            className="flex items-center gap-1 text-xs bg-zinc-700 hover:bg-zinc-600 px-2 py-1 rounded text-zinc-200"
          >
            <Plus className="w-3.5 h-3.5" /> Add Condition
          </button>
        </div>

        {params.conditions.map((cond, idx) => (
          <div
            key={idx}
            className="p-2.5 bg-zinc-950/60 rounded border border-zinc-800 space-y-2 text-xs"
          >
            <div className="flex items-center gap-2">
              <SignalPicker
                value={cond.first_signal}
                onChange={(sig) => {
                  const updated = [...params.conditions];
                  updated[idx].first_signal = sig;
                  sync({ ...params, conditions: updated });
                }}
              />
              <select
                value={cond.comparator}
                onChange={(e) => {
                  const updated = [...params.conditions];
                  updated[idx].comparator = e.target.value as Comparator;
                  sync({ ...params, conditions: updated });
                }}
                className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs font-mono"
              >
                {comps.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                type="number"
                value={cond.second_constant ?? 0}
                onChange={(e) => {
                  const updated = [...params.conditions];
                  updated[idx].second_constant = parseInt(e.target.value, 10) || 0;
                  sync({ ...params, conditions: updated });
                }}
                className="w-24 bg-zinc-800 border border-zinc-700 rounded px-2 py-1 font-mono text-xs"
              />
              {params.conditions.length > 1 && (
                <button
                  onClick={() => removeCondition(idx)}
                  className="text-zinc-500 hover:text-red-400 p-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {idx < params.conditions.length - 1 && (
              <div className="flex items-center gap-2 pt-1 border-t border-zinc-800/80">
                <span className="text-[10px] text-zinc-500">Chain Logic:</span>
                <select
                  value={cond.compare_type ?? 'and'}
                  onChange={(e) => {
                    const updated = [...params.conditions];
                    updated[idx].compare_type = e.target.value as 'and' | 'or';
                    sync({ ...params, conditions: updated });
                  }}
                  className="bg-zinc-800 border border-zinc-700 rounded px-1.5 py-0.5 text-[10px] font-bold"
                >
                  <option value="and">AND</option>
                  <option value="or">OR</option>
                </select>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Output Section */}
      <div className="bg-zinc-950/50 p-3 rounded border border-zinc-800 space-y-2">
        <span className="text-xs font-semibold text-zinc-300">Output Signal:</span>
        <div className="flex items-center gap-3">
          <SignalPicker
            value={params.outputs[0]?.signal}
            onChange={(sig) => {
              const updated = [...params.outputs];
              if (!updated[0]) updated[0] = { copy_count_from_input: false, constant: 1 };
              updated[0].signal = sig;
              sync({ ...params, outputs: updated });
            }}
          />
          <label className="flex items-center gap-1.5 text-xs text-zinc-400">
            <input
              type="checkbox"
              checked={params.outputs[0]?.copy_count_from_input ?? false}
              onChange={(e) => {
                const updated = [...params.outputs];
                if (!updated[0]) updated[0] = { copy_count_from_input: false, constant: 1 };
                updated[0].copy_count_from_input = e.target.checked;
                sync({ ...params, outputs: updated });
              }}
              className="rounded bg-zinc-800 border-zinc-700"
            />
            Copy Count from Input (Otherwise outputs 1)
          </label>
        </div>
      </div>
    </div>
  );
};

const SelectorConfig: React.FC<{
  combinator: SelectorCombinator;
  onUpdate: () => void;
}> = ({ combinator, onUpdate }) => {
  const [params, setParams] = useState({ ...combinator.params });

  const sync = (newParams: typeof params) => {
    setParams(newParams);
    combinator.params = newParams;
    onUpdate();
  };

  const modes: { id: SelectorMode; label: string }[] = [
    { id: 'select', label: 'Select Index (Min/Max / N-th)' },
    { id: 'count', label: 'Count Inputs' },
    { id: 'random', label: 'Random Input' },
    { id: 'stack_size', label: 'Stack Size Lookup' }
  ];

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <label className="text-xs text-zinc-400">Selector Mode</label>
        <select
          value={params.mode}
          onChange={(e) => sync({ ...params, mode: e.target.value as SelectorMode })}
          className="w-full bg-zinc-800 border border-zinc-700 rounded px-2 py-1.5 text-xs text-zinc-200"
        >
          {modes.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </div>

      {params.mode === 'select' && (
        <div className="p-3 bg-zinc-950/60 rounded border border-zinc-800 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-400">Sorting Direction:</span>
            <button
              onClick={() => sync({ ...params, sort_ascending: !params.sort_ascending })}
              className="px-2 py-1 bg-zinc-800 border border-zinc-700 rounded text-xs"
            >
              {params.sort_ascending ? 'Ascending (Min First)' : 'Descending (Max First)'}
            </button>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-400">Target Index:</span>
            <input
              type="number"
              value={params.index_constant ?? 1}
              onChange={(e) =>
                sync({ ...params, index_constant: parseInt(e.target.value, 10) || 1 })
              }
              className="w-20 bg-zinc-800 border border-zinc-700 rounded px-2 py-1 font-mono text-xs"
            />
            <span className="text-[10px] text-zinc-500">(1 = Topmost / Highest)</span>
          </div>
        </div>
      )}

      {/* Output target signal */}
      <div className="bg-zinc-950/50 p-3 rounded border border-zinc-800 space-y-2">
        <label className="text-xs text-zinc-400">Output Signal Destination</label>
        <SignalPicker
          value={params.output_signal}
          onChange={(sig) => sync({ ...params, output_signal: sig })}
        />
      </div>
    </div>
  );
};

const LampConfig: React.FC<{
  lamp: SmallLamp;
  onUpdate: () => void;
}> = ({ lamp, onUpdate }) => {
  const [cond, setCond] = useState({ ...lamp.condition });
  const [useColors, setUseColors] = useState(lamp.useColors);

  const sync = (newCond: typeof cond, colors: boolean) => {
    setCond(newCond);
    setUseColors(colors);
    lamp.condition = newCond;
    lamp.useColors = colors;
    onUpdate();
  };

  const comps: Comparator[] = ['>', '<', '=', '>=', '<=', '!='];

  return (
    <div className="space-y-4">
      <div className="bg-zinc-950/50 p-3 rounded border border-zinc-800 space-y-3">
        <span className="text-xs font-semibold text-zinc-300">Activation Circuit Condition:</span>
        <div className="flex items-center gap-2">
          <SignalPicker
            value={cond.first_signal}
            onChange={(sig) => sync({ ...cond, first_signal: sig }, useColors)}
          />
          <select
            value={cond.comparator}
            onChange={(e) =>
              sync({ ...cond, comparator: e.target.value as Comparator }, useColors)
            }
            className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs font-mono"
          >
            {comps.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            type="number"
            value={cond.second_constant ?? 0}
            onChange={(e) =>
              sync(
                { ...cond, second_constant: parseInt(e.target.value, 10) || 0 },
                useColors
              )
            }
            className="w-24 bg-zinc-800 border border-zinc-700 rounded px-2 py-1 font-mono text-xs"
          />
        </div>
      </div>

      <div className="bg-zinc-950/50 p-3 rounded border border-zinc-800 flex items-center justify-between">
        <span className="text-xs text-zinc-300">Use Colors from Signals:</span>
        <input
          type="checkbox"
          checked={useColors}
          onChange={(e) => sync(cond, e.target.checked)}
          className="w-4 h-4 rounded bg-zinc-800 border-zinc-700"
        />
      </div>
    </div>
  );
};
