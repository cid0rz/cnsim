import React, { useEffect, useRef, useState } from 'react';

export interface MenuItem {
  label: string;
  /** The key or click that does the same. */
  hint?: string;
  run: () => void;
}

/** A context menu at a point of the window; a click elsewhere or Esc closes it. */
export const PinMenu: React.FC<{ x: number; y: number; title: string; items: MenuItem[]; onClose: () => void }> = ({ x, y, title, items, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ x, y });
  useEffect(() => {
    const box = ref.current!.getBoundingClientRect();
    setAt({ x: Math.max(4, Math.min(x, window.innerWidth - box.width - 4)), y: Math.max(4, Math.min(y, window.innerHeight - box.height - 4)) });
  }, [x, y]);
  useEffect(() => {
    const outside = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation(); // Esc only closes the menu
      onClose();
    };
    window.addEventListener('mousedown', outside, true);
    window.addEventListener('wheel', outside, true);
    window.addEventListener('keydown', esc, true);
    return () => {
      window.removeEventListener('mousedown', outside, true);
      window.removeEventListener('wheel', outside, true);
      window.removeEventListener('keydown', esc, true);
    };
  }, [onClose]);
  return (
    <div ref={ref} role="menu" style={{ left: at.x, top: at.y }} onContextMenu={(e) => e.preventDefault()} className="fixed z-50 min-w-52 rounded border border-zinc-600 bg-zinc-900 shadow-2xl py-1 text-xs text-zinc-100">
      <div className="px-3 py-1 text-[10px] text-zinc-500 border-b border-zinc-800">{title}</div>
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            item.run();
          }}
          className="flex w-full items-center gap-4 text-left px-3 py-1.5 hover:bg-zinc-700"
        >
          <span className="flex-1">{item.label}</span>
          {item.hint && <span className="text-[10px] text-zinc-500">{item.hint}</span>}
        </button>
      ))}
    </div>
  );
};
