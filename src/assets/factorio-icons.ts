import type React from 'react';
import type { SignalID } from '../core/types/signal.js';
import { BARREL_COLORS } from '../core/types/game-data.js';

/**
 * Optional Factorio icons, served by the app's server under factorio/ from the user's own game or
 * the folder set in cnsim.config.json (tools/factorio/assets.ts). Everything degrades to text badges
 * when there are none.
 */
interface Manifest {
  signal: Record<string, string>;
  item: Record<string, string>;
  fluid: Record<string, string>;
  /** Pictures that icons are made of: the masks of the filled barrels. */
  layer?: Record<string, string>;
}

let manifest: Manifest | null = null;
/** Icons of imported mods, by owner, then "item:name", "virtual:name", "fluid:name" or "entity:name". */
const modIcons = new Map<string, Map<string, string>>();
const modIconUrl = (key: string): string | undefined => {
  for (const icons of modIcons.values()) {
    const url = icons.get(key);
    if (url) return url;
  }
  return undefined;
};

/** Sets the pictures of one mod: where the app's server gives each of them. */
export function setModIcons(owner: string, icons: Record<string, string> | null): void {
  if (!icons) modIcons.delete(owner);
  else modIcons.set(owner, new Map(Object.entries(icons)));
}
/** Icons drawn here from layers, as picture data, by item name: the filled barrels. */
const composed = new Map<string, string>();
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
  if (manifest) await composeBarrels(manifest).catch(() => undefined);
}

const loaded = (url: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });

/**
 * The game makes a filled barrel's icon from the empty barrel, a side mask tinted with its fluid's
 * base colour and a hoop mask tinted with its flow colour, both at 75% (base/data-updates.lua).
 * Drawn once, as a 120x64 sheet like the game's own icons (the 64px picture on the left).
 */
async function composeBarrels(m: Manifest): Promise<void> {
  const side = m.layer?.['barrel-side-mask'];
  const hoop = m.layer?.['barrel-hoop-top-mask'];
  const barrel = m.item.barrel;
  if (!side || !hoop || !barrel || typeof document === 'undefined') return;
  const [base, sideMask, hoopMask] = await Promise.all([barrel, side, hoop].map((p) => loaded(BASE + p)));
  const tinted = (mask: HTMLImageElement, r: number, g: number, b: number) => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(mask, 0, 0, 64, 64, 0, 0, 64, 64);
    // the game multiplies the mask by the tint; keep the mask's own shape
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgb(${r * 255}, ${g * 255}, ${b * 255})`;
    ctx.fillRect(0, 0, 64, 64);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(mask, 0, 0, 64, 64, 0, 0, 64, 64);
    return c;
  };
  for (const [name, [br, bg, bb, fr, fg, fb]] of Object.entries(BARREL_COLORS)) {
    if (m.item[name]) continue;
    const c = document.createElement('canvas');
    c.width = 120;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(base, 0, 0, 64, 64, 0, 0, 64, 64);
    ctx.globalAlpha = 0.75;
    ctx.drawImage(tinted(sideMask, br, bg, bb), 0, 0);
    ctx.drawImage(tinted(hoopMask, fr, fg, fb), 0, 0);
    composed.set(name, c.toDataURL('image/png'));
  }
}

export function hasIcons(): boolean {
  return manifest !== null;
}

export function signalIconUrl(id?: SignalID): string | undefined {
  if (id && modIcons.size) {
    const own = modIconUrl(`${id.type}:${id.name}`);
    if (own) return own;
  }
  if (!manifest || !id) return undefined;
  const group = id.type === 'fluid' ? manifest.fluid : id.type === 'virtual' ? manifest.signal : manifest.item;
  const name = id.type === 'quality' ? `quality-${id.name}` : id.name;
  if (id.type !== 'virtual' && id.type !== 'fluid' && composed.has(name)) return composed.get(name);
  const p = group[name] ?? (id.type === 'virtual' || id.type === 'fluid' ? undefined : manifest.item[ENTITY_ICON_ALIAS[name]]);
  return p ? BASE + p : undefined;
}

/** The little marker the game puts on signals above normal quality. */
export const QUALITY_COLORS: Record<string, string> = { uncommon: '#3ecf5c', rare: '#2f8bff', epic: '#b24bf3', legendary: '#ff9b21' };

export function qualityIconUrl(quality: string): string | undefined {
  return signalIconUrl({ type: 'quality', name: quality });
}

export function entityIconUrl(name: string): string | undefined {
  if (modIcons.size) {
    const own = modIconUrl(`entity:${name}`);
    if (own) return own;
  }
  if (!manifest) return undefined;
  if (composed.has(name)) return composed.get(name);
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
