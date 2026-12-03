import React, { useEffect, useMemo, useState } from 'react';
import { parseEdit } from '../../../core/blueprint/workbench/edit.js';
import { Button, field } from './shared.js';

/** Beyond this a text box gets too slow to type in. */
const MOST_TEXT = 3_000_000;

interface Props {
  data: any;
  /** Books are edited entry by entry. */
  isBook: boolean;
  onApply: (data: any) => void;
}

export const TextTab: React.FC<Props> = ({ data, isBook, onApply }) => {
  const original = useMemo(() => (isBook ? '' : JSON.stringify(data, null, 1)), [data, isBook]);
  const [text, setText] = useState(original);
  const [error, setError] = useState<string>();
  useEffect(() => {
    setText(original);
    setError(undefined);
  }, [original]);

  if (isBook) return <p className="text-zinc-500">Pick a blueprint or planner in the book to edit its text.</p>;
  if (original.length > MOST_TEXT) {
    return <p className="text-zinc-500">This blueprint is {(original.length / 1e6).toFixed(1)} MB of text, too much to edit here. “Copy string” gives you all of it.</p>;
  }

  const apply = () => {
    const result = parseEdit(text);
    if ('error' in result) return setError(result.error);
    setError(undefined);
    onApply(result.data);
  };

  return (
    <div className="flex flex-col gap-2 h-full">
      <div className="flex items-center gap-2">
        <Button primary disabled={text === original} onClick={apply}>
          Apply
        </Button>
        <Button
          disabled={text === original}
          onClick={() => {
            setText(original);
            setError(undefined);
          }}
        >
          Revert
        </Button>
        <span className="text-zinc-500">The JSON of this entry. Nothing is dropped: what CNSim does not know is kept as you wrote it.</span>
      </div>
      {error && (
        <p role="alert" className="text-red-400">
          {error}
        </p>
      )}
      <textarea value={text} onChange={(e) => setText(e.target.value)} aria-label="Blueprint JSON" spellCheck={false} className={`${field} flex-1 min-h-64 font-mono text-[11px] resize-none`} />
    </div>
  );
};
