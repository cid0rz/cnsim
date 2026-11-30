import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SIGNAL_CATALOG, SignalCatalogEntry, signalDisplay } from '../../core/types/signal-catalog.js';
import { SignalID, SignalType, signalKey, isSpecialSignal } from '../../core/types/signal.js';
import { NetworkSelection } from '../../core/entities/base-entity.js';
import { iconCss, signalIconUrl, qualityIconUrl, QUALITY_COLORS } from '../../assets/factorio-icons.js';
import { QUALITIES } from '../../core/entities/selector-combinator.js';

/** Corner marker for signals above normal quality. */
const QualityBadge: React.FC<{ quality: string; size: number }> = ({ quality, size }) => {
  const url = qualityIconUrl(quality);
  const q = Math.max(6, Math.round(size * 0.45));
  return (
    <span
      className="absolute left-0 bottom-0 rounded-sm"
      style={url ? iconCss(url, q) : { width: q * 0.6, height: q * 0.6, background: QUALITY_COLORS[quality] ?? '#a1a1aa' }}
    />
  );
};

/** Small coloured badge representing a signal. */
export const SignalIcon: React.FC<{ signal?: SignalID; size?: number }> = ({ signal, size = 20 }) => {
  const d = signalDisplay(signal);
  const url = signalIconUrl(signal);
  const quality = signal?.quality;
  return (
    <span title={d.label} className="relative inline-flex shrink-0">
      {url ? (
        <span className="inline-block rounded-sm" style={{ ...iconCss(url, size), imageRendering: 'auto' }} />
      ) : (
        <span
          className="inline-flex items-center justify-center rounded font-mono font-bold border border-black/40"
          style={{
            width: size,
            height: size,
            fontSize: Math.max(8, size * (d.icon.length > 2 ? 0.36 : 0.5)),
            background: signal ? `${d.color}33` : 'transparent',
            color: d.color,
            borderColor: signal ? `${d.color}88` : '#3f3f46',
            borderStyle: signal ? 'solid' : 'dashed'
          }}
        >
          {signal ? d.icon : ''}
        </span>
      )}
      {quality && <QualityBadge quality={quality} size={size} />}
    </span>
  );
};

export type WildcardMode = 'none' | 'each' | 'all' | 'condition' | 'output' | 'schedule';

/** In a train interrupt these stand for "whichever one matched". */
const PARAMETERS: SignalCatalogEntry[] = [
  ['signal', 'Signal parameter', '?'],
  ['item', 'Item parameter', '?i'],
  ['fuel', 'Fuel parameter', '?f'],
  ['fluid', 'Fluid parameter', '?l']
].map(([kind, label, iconText]) => ({ id: { type: 'virtual', name: `signal-${kind}-parameter` }, label, category: 'wildcard', colorHex: '#a78bfa', iconText }));

/** Which wildcards are allowed in a given slot. */
function allowedWildcards(mode: WildcardMode): string[] {
  switch (mode) {
    case 'each':
      return ['signal-each'];
    case 'condition':
      return ['signal-each', 'signal-anything', 'signal-everything'];
    case 'output':
      return ['signal-each', 'signal-anything', 'signal-everything'];
    case 'all':
      return ['signal-each', 'signal-anything', 'signal-everything'];
    case 'schedule':
      return ['signal-anything', 'signal-everything', ...PARAMETERS.map((p) => p.id.name)];
    default:
      return [];
  }
}

const GROUPS: { id: SignalCatalogEntry['category']; label: string }[] = [
  { id: 'wildcard', label: 'Wildcards' },
  { id: 'virtual', label: 'Virtual' },
  { id: 'item', label: 'Items' },
  { id: 'fluid', label: 'Fluids' },
  { id: 'space-location', label: 'Space locations' },
  { id: 'quality', label: 'Qualities' },
  { id: 'asteroid-chunk', label: 'Asteroid chunks' }
];

interface SignalPickerProps {
  value?: SignalID;
  onChange: (sig?: SignalID) => void;
  wildcards?: WildcardMode;
  allowEmpty?: boolean;
  size?: number;
  disabled?: boolean;
}

/** Factorio-style signal slot: click to open a searchable signal grid. */
export const SignalPicker: React.FC<SignalPickerProps> = ({ value, onChange, wildcards = 'none', allowEmpty = true, size = 32, disabled }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  /** Quality given to the chosen signal. */
  const [quality, setQuality] = useState('normal');
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const allowed = allowedWildcards(wildcards);
  const entries = useMemo(() => {
    const q = query.trim().toLowerCase();
    const listed = wildcards === 'schedule' ? [...PARAMETERS, ...SIGNAL_CATALOG] : SIGNAL_CATALOG;
    return listed.filter((e) => {
      if (e.category === 'wildcard' && !allowed.includes(e.id.name)) return false;
      if (!q) return true;
      return e.label.toLowerCase().includes(q) || e.id.name.includes(q);
    });
  }, [query, wildcards]);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const w = 360;
    const h = 420;
    let x = r.left;
    let y = r.bottom + 4;
    if (x + w > window.innerWidth - 8) x = window.innerWidth - w - 8;
    if (y + h > window.innerHeight - 8) y = Math.max(8, r.top - h - 4);
    setPos({ x, y });
    setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (popRef.current?.contains(e.target as Node) || btnRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  useEffect(() => {
    if (open) setQuality(value?.quality ?? 'normal');
  }, [open]);

  // wildcards and quality signals have no quality of their own
  const withQuality = (s: SignalID, q: string): SignalID => {
    const { quality: _, ...plain } = s;
    return q === 'normal' || isSpecialSignal(s) || s.type === 'quality' ? plain : { ...plain, quality: q };
  };
  const pickQuality = (q: string) => {
    setQuality(q);
    if (value) onChange(withQuality(value, q));
  };

  const choose = (s?: SignalID) => {
    onChange(s && withQuality(s, quality));
    setOpen(false);
    setQuery('');
  };

  // Allow typing an arbitrary item/fluid/virtual name (signals from imported blueprints / mods).
  const customName = query.trim().toLowerCase().replace(/\s+/g, '-');
  const customType: SignalType = customName.startsWith('signal-') ? 'virtual' : 'item';

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        title={signalDisplay(value).label}
        className="rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 flex items-center justify-center disabled:opacity-40"
        style={{ width: size, height: size }}
      >
        <SignalIcon signal={value} size={size - 8} />
      </button>
      {open &&
        createPortal(
          <div
            ref={popRef}
            className="fixed z-[100] w-[360px] bg-zinc-900 border border-zinc-600 rounded-lg shadow-2xl p-2 flex flex-col gap-2"
            style={{ left: pos.x, top: pos.y, maxHeight: 420 }}
          >
            <div className="flex gap-2">
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && entries.length > 0) choose(entries[0].id);
                }}
                placeholder="Search signals…"
                className="flex-1 bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-100 outline-none focus:border-amber-500"
              />
              {allowEmpty && (
                <button onClick={() => choose(undefined)} className="text-xs px-2 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300">
                  Clear
                </button>
              )}
            </div>
            <div className="flex items-center gap-1">
              <span className="text-[10px] uppercase tracking-wider text-zinc-500 mr-1">Quality</span>
              {QUALITIES.map((q) => (
                <button
                  key={q}
                  title={q}
                  onClick={() => pickQuality(q)}
                  className={`px-1.5 py-0.5 rounded text-[10px] border ${quality === q ? 'border-amber-500 bg-amber-600/30' : 'border-zinc-700 bg-zinc-800 hover:bg-zinc-700'}`}
                  style={{ color: QUALITY_COLORS[q] ?? '#d4d4d8' }}
                >
                  {q}
                </button>
              ))}
            </div>
            <div className="overflow-y-auto pr-1 space-y-2">
              {GROUPS.map((g) => {
                const list = entries.filter((e) => e.category === g.id);
                if (!list.length) return null;
                return (
                  <div key={g.id}>
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">{g.label}</div>
                    <div className="grid grid-cols-10 gap-1">
                      {list.map((e) => (
                        <button
                          key={signalKey(e.id)}
                          title={e.label}
                          onClick={() => choose(e.id)}
                          className={`w-8 h-8 rounded flex items-center justify-center hover:bg-zinc-700 ${
                            value && signalKey(value) === signalKey(e.id) ? 'bg-amber-600/40 ring-1 ring-amber-500' : 'bg-zinc-800'
                          }`}
                        >
                          <SignalIcon signal={e.id} size={24} />
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
              {customName && entries.length === 0 && (
                <button
                  onClick={() => choose({ type: customType, name: customName })}
                  className="w-full text-left text-xs px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
                >
                  Use custom {customType} signal “{customName}”
                </button>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

/** Red/green input network selector (Factorio 2.0 per-operand wire selection). */
export const NetworkToggle: React.FC<{ value?: NetworkSelection; onChange: (n: NetworkSelection) => void; title?: string }> = ({ value, onChange, title }) => {
  const v = value ?? { red: true, green: true };
  const btn = (color: 'red' | 'green') => {
    const on = v[color];
    return (
      <button
        type="button"
        onClick={() => {
          const next = { ...v, [color]: !on };
          if (!next.red && !next.green) next[color === 'red' ? 'green' : 'red'] = true;
          onChange(next);
        }}
        className={`w-4 h-4 rounded-sm border ${
          color === 'red'
            ? on
              ? 'bg-red-500 border-red-300'
              : 'bg-red-950 border-red-900'
            : on
              ? 'bg-emerald-500 border-emerald-300'
              : 'bg-emerald-950 border-emerald-900'
        }`}
        title={`${color} wire ${on ? 'read' : 'ignored'}`}
      />
    );
  };
  return (
    <span className="inline-flex flex-col gap-0.5" title={title ?? 'Input networks read'}>
      {btn('red')}
      {btn('green')}
    </span>
  );
};

export const NumberInput: React.FC<{ value: number; onChange: (n: number) => void; className?: string; disabled?: boolean }> = ({ value, onChange, className, disabled }) => {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <input
      type="text"
      inputMode="numeric"
      disabled={disabled}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value.trim() !== '' && Number.isFinite(n)) onChange(Math.trunc(n) | 0);
      }}
      onBlur={() => setText(String(value))}
      className={`bg-zinc-800 border border-zinc-600 rounded px-2 py-1 text-xs font-mono text-zinc-100 outline-none focus:border-amber-500 ${className ?? 'w-24'}`}
    />
  );
};

export { isSpecialSignal };
