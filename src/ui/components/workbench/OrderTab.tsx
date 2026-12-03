import React, { useState } from 'react';
import { Contents, partKey, stacksFor, trainPlan } from '../../../core/blueprint/workbench/contents.js';
import { OrderOptions, orderLines, orderString } from '../../../core/blueprint/workbench/order.js';
import { CARGO_WAGON_SLOTS } from '../../../core/types/build-data.js';
import { SignalID } from '../../../core/types/signal.js';
import { NumberInput, SignalPicker } from '../SignalPicker.js';
import { X } from 'lucide-react';
import { Button, field, Item, td, th } from './shared.js';

export interface OrderActions {
  onCopy: (text: string, what: string) => void;
  onPlace: (blueprint: string) => void;
  /** Absent while the game is not reachable. */
  onSendToGame?: (blueprint: string) => void;
}

interface Props extends OrderActions {
  contents: Contents;
  label: string;
  options: OrderOptions;
  onOptions: (options: OrderOptions) => void;
  train: { quality: string; wagons: number };
  onTrain: (train: { quality: string; wagons: number }) => void;
}

export const OrderTab: React.FC<Props> = ({ contents, label, options, onOptions, train, onTrain, onCopy, onPlace, onSendToGame }) => {
  const [extra, setExtra] = useState<SignalID>();
  const [amount, setAmount] = useState(1);
  const lines = orderLines(contents, options);
  const wanted = lines.filter((l) => l.count > 0);
  const plan = trainPlan(wanted, train.quality, train.wagons);
  const set = (change: Partial<OrderOptions>) => onOptions({ ...options, ...change });
  const blueprint = () => orderString(lines, `Order: ${label}`);
  const addExtra = () => {
    if (!extra || extra.type !== 'item' || amount <= 0) return;
    const quality = extra.quality ?? 'normal';
    const rest = options.extras.filter((x) => partKey(x.item, x.quality) !== partKey(extra.name, quality));
    const old = options.extras.find((x) => partKey(x.item, x.quality) === partKey(extra.name, quality));
    set({ extras: [...rest, { item: extra.name, quality, count: amount + (old?.count ?? 0) }] });
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4 flex-wrap">
        <label className="flex items-center gap-2">
          Copies <NumberInput value={options.copies} onChange={(n) => set({ copies: Math.max(0, n) })} className="w-20" />
        </label>
        <label className="flex items-center gap-2">
          Cargo wagons per train <NumberInput value={train.wagons} onChange={(n) => onTrain({ ...train, wagons: Math.max(1, n) })} className="w-16" />
        </label>
        <label className="flex items-center gap-2">
          Wagon quality
          <select value={train.quality} onChange={(e) => onTrain({ ...train, quality: e.target.value })} className={field}>
            {Object.entries(CARGO_WAGON_SLOTS).map(([q, slots]) => (
              <option key={q} value={q}>
                {q} ({slots} slots)
              </option>
            ))}
          </select>
        </label>
        {contents.rows.some((r) => r.from.stored) && (
          <label className="flex items-center gap-2" title="Contents of chests and wagons, ammunition, robots… other than modules and fuel. The game's own build cost leaves these out.">
            <input type="checkbox" checked={options.stored} onChange={(e) => set({ stored: e.target.checked })} /> Include requested contents
          </label>
        )}
      </div>

      <div className="flex items-center gap-3 flex-wrap rounded border border-zinc-700 bg-zinc-800/40 p-3">
        <span data-order-summary>
          <b className="text-amber-300">{wanted.length}</b> signals · <b className="text-amber-300">{plan.stacks}</b> wagon slots · <b className="text-amber-300">{plan.wagons}</b> wagon
          {plan.wagons === 1 ? '' : 's'} · <b className="text-amber-300">{plan.trains}</b> train{plan.trains === 1 ? '' : 's'}
        </span>
        <div className="flex-1" />
        <Button primary disabled={!wanted.length} onClick={() => onCopy(blueprint(), 'The order combinator')}>
          Copy order combinator
        </Button>
        <Button disabled={!wanted.length} onClick={() => onPlace(blueprint())}>
          Place on board
        </Button>
        <Button disabled={!wanted.length || !onSendToGame} onClick={() => onSendToGame?.(blueprint())} title={onSendToGame ? 'Put it in your cursor in Factorio' : 'Connect to the game in the Game tab first'}>
          Send to game cursor
        </Button>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-zinc-400">Add by hand</span>
        <SignalPicker value={extra} onChange={setExtra} />
        <NumberInput value={amount} onChange={setAmount} className="w-24" />
        <Button onClick={addExtra} disabled={!extra || extra.type !== 'item' || amount <= 0}>
          Add
        </Button>
        {extra && extra.type !== 'item' && <span className="text-amber-400">Only items can be ordered.</span>}
        {options.extras.map((x) => (
          <span key={partKey(x.item, x.quality)} className="inline-flex items-center gap-1 rounded bg-zinc-800 border border-zinc-700 px-2 py-1">
            <Item name={x.item} quality={x.quality} /> +{x.count}
            <button type="button" aria-label="Remove this addition" onClick={() => set({ extras: options.extras.filter((o) => o !== x) })}>
              <X className="w-3 h-3 text-zinc-400" />
            </button>
          </span>
        ))}
      </div>

      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={th}>Order</th>
            <th className={th}>Item</th>
            <th className={`${th} text-right`}>Needed</th>
            <th className={`${th} text-right`}>Already have</th>
            <th className={`${th} text-right`}>To send</th>
            <th className={`${th} text-right`}>Stacks</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.key} data-order={l.key} className={l.excluded ? 'opacity-50' : ''}>
              <td className={td}>
                <input
                  type="checkbox"
                  aria-label={`Order ${l.item}`}
                  checked={!l.excluded}
                  onChange={(e) => set({ excluded: e.target.checked ? options.excluded.filter((k) => k !== l.key) : [...options.excluded, l.key] })}
                />
              </td>
              <td className={td}>
                <Item name={l.item} quality={l.quality} />
              </td>
              <td className={`${td} text-right font-mono`}>{l.needed}</td>
              <td className={`${td} text-right`}>
                <NumberInput value={options.have[l.key] ?? 0} onChange={(n) => set({ have: { ...options.have, [l.key]: Math.max(0, n) } })} className="w-24 text-right" />
              </td>
              <td className={`${td} text-right font-mono text-amber-300`}>{l.count}</td>
              <td className={`${td} text-right font-mono`}>{stacksFor(l.item, l.count)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-zinc-500">The order is one constant combinator with a signal per item. Fluids are not part of it, and each item takes whole stacks of its own in a wagon.</p>
    </div>
  );
};
