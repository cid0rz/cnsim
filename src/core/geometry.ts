import { BaseEntity, Direction } from './entities/base-entity.js';
import { TerminalKind, WireColor, connectorFor } from './graph/connector.js';
import { catalogEntry, isWireable } from './entity-catalog.js';

export interface Footprint {
  w: number;
  h: number;
}

const COMBINATORS = new Set(['arithmetic-combinator', 'decider-combinator', 'selector-combinator']);

export function isCombinatorName(name: string): boolean {
  return COMBINATORS.has(name);
}

/** Snaps an arbitrary direction to the nearest cardinal (0/4/8/12). */
export function cardinal(dir: Direction): Direction {
  return ((Math.round((dir % 16) / 4) * 4) % 16 + 16) % 16;
}

/**
 * Where an inserter facing `dir` picks up and drops, one tile away (times its reach). As measured in
 * the game, an inserter's direction points at its pickup side: one facing north takes from the north
 * and drops to the south, in a blueprint as when built.
 */
export function inserterEnds(dir: Direction): { pickup: { x: number; y: number }; drop: { x: number; y: number } } {
  const v = dirVector(dir);
  return { pickup: v, drop: { x: -v.x, y: -v.y } };
}

export function dirVector(dir: Direction): { x: number; y: number } {
  switch (cardinal(dir)) {
    case 4:
      return { x: 1, y: 0 };
    case 8:
      return { x: 0, y: 1 };
    case 12:
      return { x: -1, y: 0 };
    default:
      return { x: 0, y: -1 };
  }
}

export function footprintFor(name: string, dir: Direction): Footprint {
  if (COMBINATORS.has(name)) {
    const c = cardinal(dir);
    return c === 4 || c === 12 ? { w: 2, h: 1 } : { w: 1, h: 2 };
  }
  const c = catalogEntry(name);
  if (!c) return { w: 1, h: 1 };
  const turned = cardinal(dir) === 4 || cardinal(dir) === 12;
  return turned ? { w: c.h, h: c.w } : { w: c.w, h: c.h };
}

export function footprint(e: BaseEntity): Footprint {
  return footprintFor(e.name, e.direction);
}

export function bounds(e: BaseEntity): { x0: number; y0: number; x1: number; y1: number } {
  const f = footprint(e);
  return {
    x0: e.position.x - f.w / 2,
    y0: e.position.y - f.h / 2,
    x1: e.position.x + f.w / 2,
    y1: e.position.y + f.h / 2
  };
}

/** Snaps a world point to a valid entity centre so that the footprint is tile-aligned. */
export function snapCenter(x: number, y: number, f: Footprint): { x: number; y: number } {
  return {
    x: Math.floor(x - f.w / 2 + 0.5) + f.w / 2,
    y: Math.floor(y - f.h / 2 + 0.5) + f.h / 2
  };
}

const ON_RAIL_GRID = /(^|-)rail($|-)|train-stop|locomotive|wagon/;

/** Rails and what stands on or beside them move in steps of 2 tiles, everything else of 1. */
export const gridOf = (names: Iterable<string>): number => ([...names].some((n) => ON_RAIL_GRID.test(n)) ? 2 : 1);

/**
 * Where each point of a group goes when the group turns a quarter about its middle, `b` being its
 * bounds. The middle stays put. Where the grid does not allow that (a 2x1 combinator), the group
 * shifts by half a tile, and the next turn shifts it back, so four turns return it.
 */
export function quarterTurn(b: { x0: number; y0: number; x1: number; y1: number }, grid: number, ccw = false): (p: { x: number; y: number }) => { x: number; y: number } {
  const w = b.x1 - b.x0, h = b.y1 - b.y0;
  let cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  let sx = 0, sy = 0;
  if (grid > 1) {
    // rails keep their grid when they turn about a whole tile whose coordinates are both odd or both even
    const near = (v: number) => [Math.floor(v), Math.ceil(v)];
    const found = near(cx)
      .flatMap((x) => near(cy).flatMap((y) => ((x - y) % 2 === 0 ? [{ x, y }] : [{ x, y: y - 1 }, { x, y: y + 1 }])))
      .sort((a, c) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(c.x - cx, c.y - cy))[0];
    cx = found.x;
    cy = found.y;
  } else if (Math.abs(Math.round(w - h)) % 2 === 1) {
    sx = w < h ? 0.5 : -0.5;
    sy = -sx;
  }
  return (p) => {
    const rx = p.x - cx, ry = p.y - cy;
    return { x: cx + (ccw ? ry : -ry) + sx || 0, y: cy + (ccw ? -rx : rx) + sy || 0 };
  };
}

export interface Terminal {
  kind: TerminalKind;
  x: number;
  y: number;
}

/** Wire attachment points. Combinators face their output direction (input at the back). */
export function terminals(e: BaseEntity): Terminal[] {
  if (e.isCombinator) {
    const d = dirVector(e.direction);
    // 0.62 from the middle for the usual body, two tiles long; a longer or shorter one has them at its ends
    const f = footprint(e);
    const reach = (Math.abs(d.x) ? f.w : f.h) / 2 - 0.38;
    return [
      { kind: 'input', x: e.position.x - d.x * reach, y: e.position.y - d.y * reach },
      { kind: 'output', x: e.position.x + d.x * reach, y: e.position.y + d.y * reach }
    ];
  }
  if (!isWireable(e.name)) return [];
  return [{ kind: 'io', x: e.position.x, y: e.position.y - footprint(e).h * 0.18 }];
}

export function terminalPosition(e: BaseEntity, connectorId: number): Terminal | undefined {
  const kind: TerminalKind = e.isCombinator ? (connectorId >= 3 ? 'output' : 'input') : 'io';
  return terminals(e).find((t) => t.kind === kind);
}

export interface Pin {
  connectorId: number;
  color: WireColor;
  kind: TerminalKind;
  x: number;
  y: number;
}

/**
 * Individual wire pins: every terminal has a separate red and a green pin, placed side by side
 * (across the combinator axis for combinators, along the top edge for other entities).
 */
export function pins(e: BaseEntity): Pin[] {
  const out: Pin[] = [];
  if (e.isCombinator) {
    const d = dirVector(e.direction);
    // perpendicular to the facing direction; red on the left when looking toward the output
    const px = -d.y, py = d.x;
    for (const t of terminals(e)) {
      out.push({ connectorId: connectorFor(t.kind, 'red'), color: 'red', kind: t.kind, x: t.x - px * 0.22, y: t.y - py * 0.22 });
      out.push({ connectorId: connectorFor(t.kind, 'green'), color: 'green', kind: t.kind, x: t.x + px * 0.22, y: t.y + py * 0.22 });
    }
    return out;
  }
  if (!isWireable(e.name)) return out;
  const f = footprint(e);
  const y = e.position.y - f.h / 2 + Math.min(0.3, f.h * 0.3);
  const dx = Math.min(0.22, f.w * 0.22);
  out.push({ connectorId: connectorFor('io', 'red'), color: 'red', kind: 'io', x: e.position.x - dx, y });
  out.push({ connectorId: connectorFor('io', 'green'), color: 'green', kind: 'io', x: e.position.x + dx, y });
  return out;
}

export function pinPosition(e: BaseEntity, connectorId: number): Pin | undefined {
  return pins(e).find((p) => p.connectorId === connectorId);
}

export function connectorAt(kind: TerminalKind, color: WireColor): number {
  return connectorFor(kind, color);
}
