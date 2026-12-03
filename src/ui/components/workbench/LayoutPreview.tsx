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
  /** Outline colours per entity number, for telling blueprints apart. */
  tint?: Map<number, string>;
  /** With these the entities can be selected and dragged. */
  selected?: Set<number>;
  onSelect?: (selected: Set<number>) => void;
  onMove?: (dx: number, dy: number) => void;
  /** Tiles a move steps by. */
  grid?: number;
}

type Drag =
  | { kind: 'pan'; x: number; y: number; view: View; moved: boolean }
  | { kind: 'box'; from: { x: number; y: number }; to: { x: number; y: number }; add: boolean }
  | { kind: 'move'; from: { x: number; y: number }; dx: number; dy: number };

export const LayoutPreview: React.FC<PreviewProps> = ({ layout, wires, highlight, highlightTiles, fitKey, tint, selected, onSelect, onMove, grid = 1 }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 16 });
  const [hover, setHover] = useState<Box>();
  const [loaded, setLoaded] = useState(0);
  const drag = useRef<Drag | null>(null);
  /** The drag as drawn: a selection rectangle or how far the selection is being moved. */
  const [dragging, setDragging] = useState<Drag | null>(null);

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
      const colour = tint?.get(b.n);
      if (colour) {
        ctx.strokeStyle = colour;
        ctx.lineWidth = 2;
        ctx.strokeRect(sx(b.x0), sy(b.y0), Math.max(2, w), Math.max(2, h));
      }
    }
    if (selected?.size) {
      const dx = dragging?.kind === 'move' ? dragging.dx : 0;
      const dy = dragging?.kind === 'move' ? dragging.dy : 0;
      ctx.strokeStyle = '#38bdf8';
      ctx.fillStyle = '#38bdf833';
      ctx.lineWidth = 1.5;
      for (const b of layout.boxes) {
        if (!selected.has(b.n)) continue;
        const rect = [sx(b.x0 + dx), sy(b.y0 + dy), Math.max(2, (b.x1 - b.x0) * zoom), Math.max(2, (b.y1 - b.y0) * zoom)] as const;
        ctx.fillRect(...rect);
        ctx.strokeRect(...rect);
      }
    }
    if (dragging?.kind === 'box') {
      ctx.strokeStyle = '#38bdf8';
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(sx(dragging.from.x), sy(dragging.from.y), (dragging.to.x - dragging.from.x) * zoom, (dragging.to.y - dragging.from.y) * zoom);
      ctx.setLineDash([]);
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
  }, [layout, wires, highlight, highlightTiles, view, size, hover, loaded, byNumber, tint, selected, dragging]);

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
    if (box !== hover) setHover(box);
  };
  const begin = (e: React.PointerEvent) => {
    const p = world(e);
    const box = boxAt(layout, p.x, p.y);
    const pan: Drag = { kind: 'pan', x: e.clientX, y: e.clientY, view, moved: false };
    if (!onSelect || e.button !== 0) return pan;
    if (e.shiftKey) return { kind: 'box', from: p, to: p, add: e.ctrlKey || e.metaKey } as Drag;
    if (!box) return pan;
    if (e.ctrlKey || e.metaKey) {
      const next = new Set(selected);
      if (!next.delete(box.n)) next.add(box.n);
      onSelect(next);
      return null;
    }
    if (!selected?.has(box.n)) onSelect(new Set([box.n]));
    return onMove ? ({ kind: 'move', from: p, dx: 0, dy: 0 } as Drag) : null;
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    const p = world(e);
    if (!d) return hovered(boxAt(layout, p.x, p.y));
    if (d.kind === 'pan') {
      d.moved ||= Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 3;
      return setView({ ...d.view, x: d.view.x - (e.clientX - d.x) / d.view.zoom, y: d.view.y - (e.clientY - d.y) / d.view.zoom });
    }
    const step = (v: number) => Math.round(v / grid) * grid || 0;
    drag.current = d.kind === 'box' ? { ...d, to: p } : { ...d, dx: step(p.x - d.from.x), dy: step(p.y - d.from.y) };
    setDragging(drag.current);
  };
  const end = () => {
    const d = drag.current;
    drag.current = null;
    setDragging(null);
    if (!d) return;
    if (d.kind === 'pan' && !d.moved && selected?.size) onSelect?.(new Set());
    if (d.kind === 'move') onMove?.(d.dx, d.dy);
    if (d.kind === 'box') {
      const [x0, x1] = [d.from.x, d.to.x].sort((a, b) => a - b);
      const [y0, y1] = [d.from.y, d.to.y].sort((a, b) => a - b);
      const inside = layout.boxes.filter((b) => b.x0 < x1 && b.x1 > x0 && b.y0 < y1 && b.y1 > y0).map((b) => b.n);
      onSelect?.(new Set([...(d.add ? (selected ?? []) : []), ...inside]));
    }
  };

  return (
    <div className="relative flex-1 min-h-0">
      <canvas
        ref={canvas}
        aria-label="Blueprint layout"
        className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing touch-none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = begin(e);
        }}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onPointerLeave={() => hovered(undefined)}
      />
      <div className="absolute top-2 right-2">
        <Button onClick={fit}>Fit</Button>
      </div>
      <div className="absolute bottom-2 left-2 rounded bg-zinc-950/80 px-2 py-1 text-zinc-300 pointer-events-none">
        {hover ? `${labelOf(hover.name)} at ${(hover.x0 + hover.x1) / 2}, ${(hover.y0 + hover.y1) / 2}` : onSelect ? 'Click or Shift+drag to select · drag a selection to move it · drag elsewhere to pan · scroll to zoom' : 'Drag to move, scroll to zoom'}
      </div>
    </div>
  );
};
