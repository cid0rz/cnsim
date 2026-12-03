import React, { useEffect, useState } from 'react';
import { signalName } from '../../../core/blueprint/workbench/edit.js';
import { SignalID } from '../../../core/types/signal.js';
import { SignalPicker } from '../SignalPicker.js';
import { Button, field } from './shared.js';

interface Props {
  data: any;
  /** Saves label, description and icons. */
  onDetails: (details: { label?: string; description?: string; icons?: (string | undefined)[] }) => void;
  /** Present for something inside a book. */
  book?: { first: boolean; last: boolean; onMove: (delta: -1 | 1) => void; onRemove: () => void; onExtract: () => void };
}

const iconSlots = (data: any): (SignalID | undefined)[] =>
  [1, 2, 3, 4].map((index) => {
    const s = data.icons?.find((i: any) => i.index === index)?.signal;
    return s ? { ...s, type: s.type ?? 'item' } : undefined;
  });

export const DetailsTab: React.FC<Props> = ({ data, onDetails, book }) => {
  const [label, setLabel] = useState('');
  const [description, setDescription] = useState('');
  useEffect(() => {
    setLabel(data.label ?? '');
    setDescription(data.description ?? '');
  }, [data]);
  const icons = iconSlots(data);

  return (
    <div className="space-y-4 max-w-2xl">
      <div className="space-y-2">
        <label className="block space-y-1">
          <span className="text-zinc-400">Name</span>
          <input value={label} onChange={(e) => setLabel(e.target.value)} onBlur={() => label !== (data.label ?? '') && onDetails({ label })} className={`${field} w-full`} />
        </label>
        <label className="block space-y-1">
          <span className="text-zinc-400">Description</span>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onBlur={() => description !== (data.description ?? '') && onDetails({ description })}
            className={`${field} w-full h-24`}
          />
        </label>
        <div className="flex items-center gap-2">
          <span className="text-zinc-400">Icons</span>
          {icons.map((icon, i) => (
            <SignalPicker key={i} value={icon} onChange={(next) => onDetails({ icons: icons.map((old, j) => (i === j ? next : old)).map((s) => s && signalName(s)) })} />
          ))}
        </div>
      </div>
      {book && (
        <div className="space-y-2">
          <h3 className="font-semibold text-sm">In its book</h3>
          <div className="flex gap-2 flex-wrap">
            <Button disabled={book.first} onClick={() => book.onMove(-1)}>
              Move up
            </Button>
            <Button disabled={book.last} onClick={() => book.onMove(1)}>
              Move down
            </Button>
            <Button onClick={book.onExtract}>Open on its own</Button>
            <Button onClick={book.onRemove}>Remove from the book</Button>
          </div>
        </div>
      )}
    </div>
  );
};
