import type React from 'react';
import type { SignalID } from '../core/types/signal.js';

/**
 * Optional Factorio icons, served by the app's server under factorio/ from the user's own game or
 * the folder set in cnsim.config.json (tools/factorio/assets.ts). Everything degrades to text badges
 * when there are none.
 */
interface Manifest {
  signal: Record<string, string>;
  item: Record<string, string>;
  fluid: Record<string, string>;
}

let manifest: Manifest | null = null;
const BASE = `${import.meta.env.BASE_URL}factorio/`;

/** Entities whose icon file is named after something else. */
const ENTITY_ICON_ALIAS: Record<string, string> = {
  'stone-wall': 'wall',
  'straight-rail': 'rail',
  'curved-rail-a': 'curved-rail',
  'legacy-straight-rail': 'legacy-rail',
  'curved-rail-b': 'curved-rail-b',
  'heat-exchanger': 'heat-boiler',
  'raw-fish': 'fish',
  'crash-site-chest-1': 'crash-site-chest'
};

export async function loadAssetManifest(): Promise<void> {
  try {
    const r = await fetch(`${BASE}manifest.json`, { cache: 'no-cache' });
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return;
    manifest = (await r.json()) as Manifest;
  } catch {
    manifest = null;
  }
}

export function hasIcons(): boolean {
  return manifest !== null;
}

export function signalIconUrl(id?: SignalID): string | undefined {
  if (!manifest || !id) return undefined;
  const group = id.type === 'fluid' ? manifest.fluid : id.type === 'virtual' ? manifest.signal : manifest.item;
  const name = id.type === 'quality' ? `quality-${id.name}` : id.name;
  const p = group[name] ?? (id.type === 'virtual' || id.type === 'fluid' ? undefined : manifest.item[ENTITY_ICON_ALIAS[name]]);
  return p ? BASE + p : undefined;
}

/** The little marker the game puts on signals above normal quality. */
export const QUALITY_COLORS: Record<string, string> = { uncommon: '#3ecf5c', rare: '#2f8bff', epic: '#b24bf3', legendary: '#ff9b21' };

export function qualityIconUrl(quality: string): string | undefined {
  return signalIconUrl({ type: 'quality', name: quality });
}

export function entityIconUrl(name: string): string | undefined {
  if (!manifest) return undefined;
  const p = manifest.item[name] ?? manifest.item[ENTITY_ICON_ALIAS[name]];
  return p ? BASE + p : undefined;
}

// ---- canvas helpers ---------------------------------------------------------------------------

const images = new Map<string, HTMLImageElement>();
let onAnyLoad: (() => void) | null = null;

/** Registers a callback fired whenever a not-yet-loaded icon finishes loading (to repaint the board). */
export function setIconLoadListener(cb: (() => void) | null) {
  onAnyLoad = cb;
}

function image(url: string): HTMLImageElement | undefined {
  let img = images.get(url);
  if (!img) {
    img = new Image();
    img.onload = () => onAnyLoad?.();
    img.src = url;
    images.set(url, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : undefined;
}

/** Draws the full-size (64px) mip level of a Factorio icon into the square (x, y, s, s). */
export function drawIcon(ctx: CanvasRenderingContext2D, url: string | undefined, x: number, y: number, s: number): boolean {
  if (!url) return false;
  const img = image(url);
  if (!img) return false;
  const prev = ctx.imageSmoothingQuality;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, 64, 64, x, y, s, s);
  ctx.imageSmoothingQuality = prev;
  return true;
}

/** CSS for showing an icon (first 64x64 of the sprite sheet) at the given pixel size. */
export function iconCss(url: string, size: number): React.CSSProperties {
  return {
    width: size,
    height: size,
    backgroundImage: `url(${url})`,
    backgroundRepeat: 'no-repeat',
    backgroundSize: `${(120 / 64) * size}px ${size}px`,
    backgroundPosition: '0 0'
  };
}
