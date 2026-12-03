import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { boxAt, Box, Layout } from '../../../core/blueprint/workbench/layout.js';
import { drawIcon, entityIconUrl } from '../../../assets/factorio-icons.js';
import { catalogEntry } from '../../../core/entity-catalog.js';
import { signalDisplay } from '../../../core/types/signal-catalog.js';
import { Button } from './shared.js';

const COLORS: Record<string, string> = { logic: '#b45309', logistics: '#0e7490', production: '#6d28d9', power: '#a16207', defense: '#9f1239', trains: '#4d7c0f' };
const colorOf = (name: string) => (name.includes('rail') && !name.includes('signal') ? '#57534e' : (COLORS[catalogEntry(name)?.category ?? ''] ?? '#3f3f46'));
const tileColor = (name: string) =>
  name.includes('hazard') ? '#6b5a1e' : name.includes('concrete') ? '#45454d' : name.includes('stone') ? '#4a4038' : name.includes('landfill') ? '#33402a' : '#34383f';

export const labelOf = (name: string) => catalogEntry(name)?.label ?? signalDisplay({ type: 'entity', name }).label;

interface View {
  /** World point at the top left corner, and pixels per tile. */
  x: number;
  y: number;
  zoom: number;
}

export interface PreviewProps {
  layout: Layout;
  wires?: number[][];
  /** Entities to point out, and tile names. */
  highlight?: Set<number>;
  highlightTiles?: Set<string>;
  /** Changing it fits the whole blueprint in view again. */
  fitKey?: string;
  onHover?: (box: Box | undefined) => void;
}

export const LayoutPreview: React.FC<PreviewProps> = ({ layout, wires, highlight, highlightTiles, fitKey, onHover }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 16 });
  const [hover, setHover] = useState<Box>();
  const [loaded, setLoaded] = useState(0);
  const drag = useRef<{ x: number; y: number; view: View } | null>(null);

  const byNumber = useMemo(() => new Map(layout.boxes.map((b) => [b.n, b])), [layout]);

  const fit = useCallback(() => {
    if (!size.w || !size.h) return;
    const { x0, y0, x1, y1 } = layout.bounds;
    const zoom = Math.max(0.2, Math.min(32, (size.w - 32) / Math.max(1, x1 - x0), (size.h - 32) / Math.max(1, y1 - y0)));
    setView({ zoom, x: (x0 + x1) / 2 - size.w / 2 / zoom, y: (y0 + y1) / 2 - size.h / 2 / zoom });
  }, [layout, size]);
  const fitted = useRef<string>('');
  useEffect(() => {
    const key = `${fitKey}:${size.w > 0}`;
    if (size.w && fitted.current !== key) {
      fitted.current = key;
      fit();
    }
  }, [fitKey, size, fit]);

  useEffect(() => {
    const el = canvas.current!;
    const observer = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    observer.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const el = canvas.current!;
    const ratio = window.devicePixelRatio || 1;
    el.width = size.w * ratio;
    el.height = size.h * ratio;
    const ctx = el.getContext('2d')!;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = '#18181b';
    ctx.fillRect(0, 0, size.w, size.h);
    const { zoom } = view;
    const sx = (x: number) => (x - view.x) * zoom;
    const sy = (y: number) => (y - view.y) * zoom;
    const seen = (x0: number, y0: number, x1: number, y1: number) => sx(x1) >= 0 && sy(y1) >= 0 && sx(x0) <= size.w && sy(y0) <= size.h;
    const marking = !!(highlight?.size || highlightTiles?.size);

    for (const t of layout.tiles) {
      if (!seen(t.x, t.y, t.x + 1, t.y + 1)) continue;
      ctx.fillStyle = highlightTiles?.has(t.name) ? '#fbbf24' : tileColor(t.name);
      ctx.fillRect(sx(t.x), sy(t.y), zoom + 0.5, zoom + 0.5);
    }
    let pending = false;
    for (const b of layout.boxes) {
      if (!seen(b.x0, b.y0, b.x1, b.y1)) continue;
      const w = (b.x1 - b.x0) * zoom;
      const h = (b.y1 - b.y0) * zoom;
      const marked = highlight?.has(b.n);
      ctx.globalAlpha = marking && !marked ? 0.3 : 1;
      ctx.fillStyle = colorOf(b.name);
      ctx.fillRect(sx(b.x0) + 0.5, sy(b.y0) + 0.5, Math.max(1, w - 1), Math.max(1, h - 1));
      const side = Math.min(w, h) * 0.85;
      const url = side >= 9 ? entityIconUrl(b.name) : undefined;
      if (url && !drawIcon(ctx, url, sx(b.x0) + (w - side) / 2, sy(b.y0) + (h - side) / 2, side)) pending = true;
      ctx.globalAlpha = 1;
      if (marked) {
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2;
        ctx.strokeRect(sx(b.x0), sy(b.y0), Math.max(2, w), Math.max(2, h));
      }
    }
    if (zoom >= 6) {
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.7;
      for (const [a, connector, b] of wires ?? []) {
        const from = byNumber.get(a);
        const to = byNumber.get(b);
        // connectors 5 and 6 are copper wires between poles
        if (!from || !to) continue;
        ctx.strokeStyle = connector >= 5 ? '#d97706' : connector % 2 ? '#ef4444' : '#22c55e';
        ctx.beginPath();
        ctx.moveTo(sx((from.x0 + from.x1) / 2), sy((from.y0 + from.y1) / 2));
        ctx.lineTo(sx((to.x0 + to.x1) / 2), sy((to.y0 + to.y1) / 2));
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    if (hover) {
      ctx.strokeStyle = '#fafafa';
      ctx.lineWidth = 1;
      ctx.strokeRect(sx(hover.x0), sy(hover.y0), (hover.x1 - hover.x0) * zoom, (hover.y1 - hover.y0) * zoom);
    }
    // icons not loaded yet: draw again shortly
    if (pending && loaded < 40) {
      const timer = setTimeout(() => setLoaded((n) => n + 1), 150);
      return () => clearTimeout(timer);
    }
  }, [layout, wires, highlight, highlightTiles, view, size, hover, loaded, byNumber]);

  const point = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect();
    return { px: e.clientX - r.left, py: e.clientY - r.top };
  };
  const world = (e: { clientX: number; clientY: number }) => {
    const { px, py } = point(e);
    return { x: view.x + px / view.zoom, y: view.y + py / view.zoom };
  };

  useEffect(() => {
    const el = canvas.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const { px, py } = point(e);
      setView((v) => {
        const zoom = Math.max(0.2, Math.min(64, v.zoom * Math.exp(-e.deltaY * 0.0015)));
        return { zoom, x: v.x + px / v.zoom - px / zoom, y: v.y + py / v.zoom - py / zoom };
      });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  const hovered = (box: Box | undefined) => {
    if (box === hover) return;
    setHover(box);
    onHover?.(box);
  };

  return (
    <div className="relative flex-1 min-h-0">
      <canvas
        ref={canvas}
        aria-label="Blueprint layout"
        className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing touch-none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, view };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (d) return setView({ ...d.view, x: d.view.x - (e.clientX - d.x) / d.view.zoom, y: d.view.y - (e.clientY - d.y) / d.view.zoom });
          const p = world(e);
          hovered(boxAt(layout, p.x, p.y));
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerLeave={() => hovered(undefined)}
      />
      <div className="absolute top-2 right-2">
        <Button onClick={fit}>Fit</Button>
      </div>
      <div className="absolute bottom-2 left-2 rounded bg-zinc-950/80 px-2 py-1 text-zinc-300 pointer-events-none">
        {hover ? `${labelOf(hover.name)} at ${(hover.x0 + hover.x1) / 2}, ${(hover.y0 + hover.y1) / 2}` : 'Drag to move, scroll to zoom'}
      </div>
    </div>
  );
};
