import React, { useMemo, useState } from 'react';
import { keepEntities, namesIn, ReplaceKind, replaceName, replaceWarning, signalName, strip, Strip } from '../../../core/blueprint/workbench/edit.js';
import { ENTITY_ITEMS, MODULES_AND_FUELS, TILE_ITEMS, CARGO_WAGON_SLOTS } from '../../../core/types/build-data.js';
import { SignalID } from '../../../core/types/signal.js';
import { SignalPicker } from '../SignalPicker.js';
import { signalDisplay } from '../../../core/types/signal-catalog.js';
import { Button, field } from './shared.js';

const KINDS: [ReplaceKind, string][] = [
  ['entity', 'Entities'],
  ['tile', 'Tiles'],
  ['module', 'Modules and contents'],
  ['recipe', 'Recipes'],
  ['signal', 'Signals'],
  ['quality', 'Quality']
];

const pretty = (kind: ReplaceKind, name: string) => {
  if (kind === 'quality') return name;
  const [type, signal] = kind === 'signal' ? name.split(':') : [kind === 'module' ? 'item' : kind === 'recipe' ? 'recipe' : 'entity', name];
  return signalDisplay({ type: type as SignalID['type'], name: signal }).label;
};

function targets(kind: ReplaceKind): string[] {
  if (kind === 'entity') return Object.keys(ENTITY_ITEMS);
  if (kind === 'tile') return Object.keys(TILE_ITEMS);
  if (kind === 'module') return [...MODULES_AND_FUELS];
  if (kind === 'quality') return Object.keys(CARGO_WAGON_SLOTS);
  return [];
}

interface Props {
  bp: any;
  onChange: (bp: any, what: string) => void;
}

export const ReplaceTab: React.FC<Props> = ({ bp, onChange }) => {
  const [kind, setKind] = useState<ReplaceKind>('entity');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [signal, setSignal] = useState<SignalID>();
  const used = useMemo(() => namesIn(bp, kind), [bp, kind]);
  const [dropped, setDropped] = useState('');
  const present = useMemo(() => namesIn(bp, 'entity'), [bp]);
  const source = used.some((u) => u.name === from) ? from : '';
  const target = kind === 'signal' ? (signal ? signalName(signal) : '') : to.trim();
  const choices = useMemo(() => targets(kind), [kind]);
  const known = kind === 'signal' || kind === 'recipe' || choices.includes(target);
  const warning = source && target ? replaceWarning(kind, source, target) : undefined;

  const apply = () => {
    const result = replaceName(bp, kind, source, target);
    onChange(result.bp, `Replaced ${result.changed} × ${pretty(kind, source)} by ${pretty(kind, target)}.`);
    setFrom('');
  };
  const remove = (what: Strip, done: string) => () => onChange(strip(bp, what), done);

  return (
    <div className="space-y-4 max-w-3xl">
      <div className="space-y-2">
        <h3 className="font-semibold text-sm">Replace everywhere</h3>
        <div className="flex items-center gap-2 flex-wrap">
          <select
            aria-label="What to replace"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as ReplaceKind);
              setFrom('');
              setTo('');
              setSignal(undefined);
            }}
            className={field}
          >
            {KINDS.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
          <select aria-label="Replace this" value={source} onChange={(e) => setFrom(e.target.value)} className={`${field} w-64`}>
            <option value="">{used.length ? 'Choose what is in the blueprint…' : 'None in this blueprint'}</option>
            {used.map((u) => (
              <option key={u.name} value={u.name}>
                {pretty(kind, u.name)} ×{u.count}
              </option>
            ))}
          </select>
          <span className="text-zinc-500">by</span>
          {kind === 'signal' ? (
            <SignalPicker value={signal} onChange={setSignal} />
          ) : (
            <>
              <input aria-label="Replace by" list="wb-targets" value={to} onChange={(e) => setTo(e.target.value)} placeholder="name, e.g. fast-inserter" className={`${field} w-64`} />
              <datalist id="wb-targets">
                {choices.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </>
          )}
          <Button primary disabled={!source || !target || !known || source === target} onClick={apply}>
            Replace
          </Button>
        </div>
        {target && !known && <p className="text-amber-400">Pick one of the suggested names.</p>}
        {warning && <p className="text-amber-400">{warning}</p>}
      </div>
      <div className="space-y-2">
        <h3 className="font-semibold text-sm">Remove</h3>
        <div className="flex gap-2 flex-wrap">
          <Button disabled={!bp.entities?.some((e: any) => e.items)} onClick={remove('modules', 'Removed modules and requested contents.')}>
            Modules and contents
          </Button>
          <Button disabled={!bp.tiles?.length} onClick={remove('tiles', 'Removed the tiles.')}>
            Tiles
          </Button>
          <Button disabled={!bp.entities?.some((e: any) => e.player_description)} onClick={remove('descriptions', 'Removed the entity descriptions.')}>
            Entity descriptions
          </Button>
          <Button disabled={!bp.wires?.length} onClick={remove('wires', 'Removed the wires.')}>
            Wires
          </Button>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <select aria-label="Entity to remove" value={present.some((u) => u.name === dropped) ? dropped : ''} onChange={(e) => setDropped(e.target.value)} className={`${field} w-64`}>
            <option value="">All entities of a kind…</option>
            {present.map((u) => (
              <option key={u.name} value={u.name}>
                {pretty('entity', u.name)} ×{u.count}
              </option>
            ))}
          </select>
          <Button
            disabled={!present.some((u) => u.name === dropped)}
            onClick={() => {
              onChange(keepEntities(bp, (e) => e.name !== dropped), `Removed every ${pretty('entity', dropped)}, with its wires.`);
              setDropped('');
            }}
          >
            Remove them
          </Button>
        </div>
      </div>
    </div>
  );
};
