/** Small form pieces shared by the settings windows. */
import React from 'react';
import { COMPARATORS, Comparator } from '../../core/math/conditions.js';
import { NumberInput, SignalPicker, WildcardMode } from './SignalPicker.js';

export const Select = <T extends string>({ value, options, onChange, className, label }: { value: T; options: { v: T; l: string }[]; onChange: (v: T) => void; className?: string; label?: string }) => (
  <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)} className={`bg-zinc-800 border border-zinc-600 rounded px-2 py-1 text-xs ${className ?? ''}`}>
    {options.map((o) => (
      <option key={o.v} value={o.v}>
        {o.l}
      </option>
    ))}
  </select>
);

export const CompSelect: React.FC<{ value: Comparator; onChange: (c: Comparator) => void }> = ({ value, onChange }) => (
  <Select value={value} options={COMPARATORS.map((c) => ({ v: c, l: c }))} onChange={onChange} className="font-mono w-14 text-center" />
);

/** Right-hand operand: signal or constant. */
export const Operand: React.FC<{
  signal?: any;
  constant?: number;
  onSignal: (s: any) => void;
  onConstant: (n: number) => void;
  wildcards?: WildcardMode;
}> = ({ signal, constant, onSignal, onConstant, wildcards = 'none' }) => {
  const isConst = !signal;
  return (
    <div className="flex items-center gap-1">
      <div className="flex flex-col text-[9px]">
        <button onClick={() => onConstant(constant ?? 0)} className={`px-1 rounded-t ${isConst ? 'bg-amber-600 text-zinc-950' : 'bg-zinc-800 text-zinc-400'}`}>
          123
        </button>
        <button onClick={() => !signal && onSignal({ type: 'virtual', name: 'signal-A' })} className={`px-1 rounded-b ${!isConst ? 'bg-amber-600 text-zinc-950' : 'bg-zinc-800 text-zinc-400'}`}>
          sig
        </button>
      </div>
      {isConst ? <NumberInput value={constant ?? 0} onChange={onConstant} /> : <SignalPicker value={signal} onChange={(s) => onSignal(s)} wildcards={wildcards} />}
    </div>
  );
};
