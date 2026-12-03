import React, { useMemo, useState } from 'react';
import { Contents } from '../../../core/blueprint/workbench/contents.js';
import { breakdown, ORE_LEVEL, PLATE_LEVEL } from '../../../core/blueprint/workbench/ingredients.js';
import { orderString } from '../../../core/blueprint/workbench/order.js';
import { SignalID } from '../../../core/types/signal.js';
import { signalDisplay } from '../../../core/types/signal-catalog.js';
import { SignalIcon } from '../SignalPicker.js';
import { Button, td, th } from './shared.js';

const Part: React.FC<{ name: string; fluid?: boolean }> = ({ name, fluid }) => {
  const signal: SignalID = { type: fluid ? 'fluid' : 'item', name };
  return (
    <span className="inline-flex items-center gap-2">
      <SignalIcon signal={signal} />
      {signalDisplay(signal).label}
    </span>
  );
};

interface Props {
  contents: Contents;
  copies: number;
  label: string;
  onCopy: (text: string, what: string) => void;
}

export const IngredientsTab: React.FC<Props> = ({ contents, copies, label, onCopy }) => {
  const [level, setLevel] = useState<'plates' | 'ores'>('plates');
  /** Items switched by hand: true to bring in, false to craft. */
  const [changed, setChanged] = useState<Record<string, boolean>>({});
  const bought = useMemo(() => {
    const set = new Set(level === 'plates' ? PLATE_LEVEL : ORE_LEVEL);
    for (const [item, bring] of Object.entries(changed)) bring ? set.add(item) : set.delete(item);
    return set;
  }, [level, changed]);
  // qualities are added together: a recipe makes any of them from parts of the same
  const wanted = useMemo(() => contents.rows.map((r) => ({ item: r.item, amount: r.count * copies })), [contents, copies]);
  const result = useMemo(() => breakdown(wanted, bought), [wanted, bought]);
  const toggle = (item: string, bring: boolean) => setChanged((c) => ({ ...c, [item]: bring }));
  const round = (n: number) => Math.ceil(n - 1e-9);
  const inputsOrder = () =>
    orderString(
      result.inputs.filter((i) => !i.fluid).map((i) => ({ key: i.item, item: i.item, quality: 'normal', needed: round(i.amount), count: round(i.amount), excluded: false })),
      `Inputs: ${label}`
    );

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 flex-wrap">
        <span className="text-zinc-400">
          What {copies === 1 ? 'the blueprint is' : `${copies} copies are`} made from, starting at
        </span>
        {(['plates', 'ores'] as const).map((id) => (
          <label key={id} className="flex items-center gap-1">
            <input
              type="radio"
              checked={level === id}
              onChange={() => {
                setLevel(id);
                setChanged({});
              }}
            />
            {id === 'plates' ? 'plates and plastic' : 'ores'}
          </label>
        ))}
        <div className="flex-1" />
        <Button disabled={!result.inputs.some((i) => !i.fluid)} onClick={() => onCopy(inputsOrder(), 'The order of inputs')}>
          Copy inputs as order combinator
        </Button>
      </div>
      <p className="text-zinc-500">The game’s recipes, without productivity or quality. Fluids are always brought in. The number of copies is the one on the Order tab.</p>
      <div className="grid gap-4 lg:grid-cols-2 items-start">
        <table className="w-full border-collapse" aria-label="Brought in">
          <thead>
            <tr>
              <th className={th}>Bring in</th>
              <th className={`${th} text-right`}>Amount</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody>
            {result.inputs.map((i) => (
              <tr key={i.item} data-input={i.item}>
                <td className={td}>
                  <Part name={i.item} fluid={i.fluid} />
                </td>
                <td className={`${td} text-right font-mono text-amber-300`}>{round(i.amount)}</td>
                <td className={`${td} text-right`}>
                  {bought.has(i.item) && (
                    <button type="button" className="text-sky-300 hover:underline" onClick={() => toggle(i.item, false)}>
                      Craft it
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <table className="w-full border-collapse" aria-label="Crafted">
          <thead>
            <tr>
              <th className={th}>Craft</th>
              <th className={`${th} text-right`}>Needed</th>
              <th className={`${th} text-right`}>Crafts</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody>
            {result.steps.map((s) => (
              <tr key={s.item} data-step={s.item}>
                <td className={td}>
                  <Part name={s.item} />
                </td>
                <td className={`${td} text-right font-mono`}>{round(s.needed)}</td>
                <td className={`${td} text-right font-mono text-amber-300`}>{s.crafts}</td>
                <td className={`${td} text-right`}>
                  <button type="button" className="text-sky-300 hover:underline" onClick={() => toggle(s.item, true)}>
                    Bring in
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
