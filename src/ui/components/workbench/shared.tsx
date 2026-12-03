import React from 'react';
import { SignalIcon } from '../SignalPicker.js';
import { signalDisplay } from '../../../core/types/signal-catalog.js';

export const itemLabel = (name: string) => signalDisplay({ type: 'item', name }).label;

/** An item with its icon, name and quality. */
export const Item: React.FC<{ name: string; quality?: string }> = ({ name, quality = 'normal' }) => (
  <span className="inline-flex items-center gap-2 min-w-0">
    <SignalIcon signal={{ type: 'item', name, ...(quality === 'normal' ? {} : { quality }) }} />
    <span className="truncate">{itemLabel(name)}</span>
    {quality !== 'normal' && <span className="text-[10px] text-sky-300">{quality}</span>}
  </span>
);

export const Button: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }> = ({ primary, className = '', ...props }) => (
  <button
    type="button"
    {...props}
    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs shrink-0 disabled:opacity-40 disabled:cursor-default ${
      primary ? 'bg-amber-600 hover:bg-amber-500 text-zinc-950 font-semibold' : 'bg-zinc-800 hover:bg-zinc-700 border border-zinc-700'
    } ${className}`}
  />
);

export const field = 'bg-zinc-800 border border-zinc-600 rounded px-2 py-1 text-xs text-zinc-100 outline-none focus:border-amber-500';
export const th = 'text-left font-normal text-zinc-500 px-2 py-1 sticky top-0 bg-zinc-900';
export const td = 'px-2 py-1 border-t border-zinc-800';
