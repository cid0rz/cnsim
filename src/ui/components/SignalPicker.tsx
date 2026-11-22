import React from 'react';
import { SignalID } from '../../core/types/signal.js';
import { SIGNAL_CATALOG } from '../../core/types/signal-catalog.js';

interface SignalPickerProps {
  value?: SignalID;
  onChange: (sig?: SignalID) => void;
  allowEmpty?: boolean;
}

export const SignalPicker: React.FC<SignalPickerProps> = ({
  value,
  onChange,
  allowEmpty = true
}) => {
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
      className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-zinc-200 focus:outline-none focus:border-amber-500 text-xs w-full"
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
