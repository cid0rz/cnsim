import React, { useMemo, useState } from 'react';
import { compareBlueprints } from '../../../core/blueprint/workbench/compare.js';
import { DocumentNode, listNodes, openDocument } from '../../../core/blueprint/workbench/document.js';
import { layoutOf } from '../../../core/blueprint/workbench/layout.js';
import { LayoutPreview } from './LayoutPreview.js';
import { Button, field, Item, td, th } from './shared.js';

const ADDED = '#4ade80';
const CHANGED = '#fbbf24';
const REMOVED = '#f87171';

interface Props {
  node: DocumentNode;
  /** The other blueprints of the book, to compare with without pasting. */
  others: DocumentNode[];
}

export const CompareTab: React.FC<Props> = ({ node, others }) => {
  const [text, setText] = useState('');
  const [second, setSecond] = useState<{ label: string; data: any } | null>(null);
  const [error, setError] = useState<string>();
  const [side, setSide] = useState<'second' | 'first'>('second');

  const use = (source: string) => {
    try {
      const found = listNodes(openDocument(source)).find((n) => n.kind === 'blueprint');
      if (!found) throw new Error('There is no blueprint in that.');
      setSecond({ label: found.label, data: found.data });
      setError(undefined);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const result = useMemo(() => (second ? compareBlueprints(node.data, second.data) : null), [node.data, second]);
  const layout = useMemo(() => (second ? layoutOf(side === 'second' ? second.data : node.data) : null), [node.data, second, side]);
  const tint = useMemo(() => {
    if (!result) return new Map<number, string>();
    const of = (numbers: number[], colour: string) => numbers.map((n) => [n, colour] as const);
    return new Map(side === 'second' ? [...of(result.added, ADDED), ...of(result.changed, CHANGED)] : of(result.removed, REMOVED));
  }, [result, side]);

  if (!second || !result || !layout) {
    return (
      <div className="space-y-2 max-w-3xl">
        <p className="text-zinc-400">Compare “{node.label}” with another blueprint: it is what the other one adds, removes and sets up differently.</p>
        {others.length > 0 && (
          <select
            aria-label="Compare with a blueprint of the book"
            value=""
            onChange={(e) => {
              const other = others[Number(e.target.value)];
              if (other) setSecond({ label: other.label, data: other.data });
            }}
            className={field}
          >
            <option value="">From this book…</option>
            {others.map((o, i) => (
              <option key={o.path.join('.')} value={i}>
                {o.label}
              </option>
            ))}
          </select>
        )}
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the other blueprint string" aria-label="Other blueprint string" spellCheck={false} className={`${field} w-full h-32 font-mono text-[11px]`} />
        <Button primary disabled={!text.trim()} onClick={() => use(text)}>
          Compare
        </Button>
        {error && <p className="text-red-400">{error}</p>}
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2">
      <div className="flex items-center gap-3 flex-wrap shrink-0">
        <span data-comparison>
          “{second.label}”: <span style={{ color: ADDED }}>{result.added.length} added</span>, <span style={{ color: REMOVED }}>{result.removed.length} removed</span>,{' '}
          <span style={{ color: CHANGED }}>{result.changed.length} changed</span>, {result.same} the same
        </span>
        <Button onClick={() => setSide(side === 'second' ? 'first' : 'second')}>{side === 'second' ? 'Show what was removed' : 'Show what was added'}</Button>
        <Button onClick={() => setSecond(null)}>Compare with another</Button>
      </div>
      <div className="flex-1 min-h-0 flex gap-3">
        <div className="w-80 shrink-0 overflow-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={th}>Item</th>
                <th className={`${th} text-right`}>Here</th>
                <th className={`${th} text-right`}>Other</th>
              </tr>
            </thead>
            <tbody>
              {result.items.map((i) => (
                <tr key={i.key}>
                  <td className={td}>
                    <Item name={i.item} quality={i.quality} />
                  </td>
                  <td className={`${td} text-right font-mono`}>{i.before}</td>
                  <td className={`${td} text-right font-mono`} style={{ color: i.after > i.before ? ADDED : REMOVED }}>
                    {i.after}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!result.items.length && <p className="text-zinc-500 px-2">Both take the same items.</p>}
        </div>
        <LayoutPreview layout={layout} tint={tint} fitKey={`${side}:${second.label}`} />
      </div>
    </div>
  );
};
