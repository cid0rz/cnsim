import React, { useEffect, useRef, useState } from 'react';
import { SimulationWorld } from '../core/engine/simulation-world.js';
import { BaseEntity, CombinatorBase, Direction } from '../core/entities/base-entity.js';
import { ConstantCombinator } from '../core/entities/constant-combinator.js';
import { SmallLamp } from '../core/entities/small-lamp.js';
import { DisplayPanel } from '../core/entities/display-panel.js';
import { StorageChest } from '../core/entities/storage-chest.js';
import { createEntity } from '../core/entities/factory.js';
import { WireColor } from '../core/graph/connector.js';
import { WireConnection } from '../core/graph/wire-network.js';
import { bounds, footprintFor, snapCenter, pins, pinPosition, dirVector, inserterEnds, terminals, gridOf, Pin } from '../core/geometry.js';
import { isActiveAt, checkValue } from '../core/engine/test-bench.js';
import { canReach, wireSpan } from '../core/wire-reach.js';
import { Probe, BenchFocus, FOCUS_COLORS } from '../core/probes.js';
import { SignalID, SignalMap, sortedKeys, parseSignalKey, signalMapEntries } from '../core/types/signal.js';
import { Comparator, evaluateComparator } from '../core/math/conditions.js';
import { signalDisplay } from '../core/types/signal-catalog.js';
import { Clip, ClipContent, instantiate, groupBounds, collides, pasteClip } from '../core/engine/clipboard.js';
import { GenericEntity } from '../core/entities/passive.js';
import { catalogEntry, isWireable, enableBehavior, EntityCategory } from '../core/entity-catalog.js';
import { drawIcon, entityIconUrl, signalIconUrl, qualityIconUrl, QUALITY_COLORS } from '../assets/factorio-icons.js';
import { stationLabel } from '../core/trains/schedule.js';
import type { TrainMark } from '../core/trains/train-system.js';

const CATEGORY_TONE: Record<EntityCategory, { body: string; edge: string; accent: string }> = {
  logic: { body: '#2f3640', edge: '#5f6b7a', accent: '#cbd5e1' },
  logistics: { body: '#4a4226', edge: '#9a8742', accent: '#fde68a' },
  production: { body: '#2c3b4a', edge: '#5b7f9f', accent: '#bae6fd' },
  power: { body: '#3b3127', edge: '#8a6d4c', accent: '#fdba74' },
  trains: { body: '#3a2f33', edge: '#8a6068', accent: '#fca5a5' },
  fluids: { body: '#243a44', edge: '#4f8a9a', accent: '#a5f3fc' },
  defense: { body: '#3b2a2a', edge: '#9a5b5b', accent: '#fecaca' },
  decor: { body: '#2a2b2f', edge: '#4a4b50', accent: '#a1a1aa' }
};

/** Lightens (+) or darkens (-) a #rrggbb colour. */
function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, v + amt));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

/** What a pin picked on the board is for: a new stimulus or check, or another pin for one that exists. */
export interface PickRequest {
  kind: 'stimulus' | 'check';
  /** The fixture that gets another pin; without it, a new one is made. */
  id?: string;
  /** Only the pins of lamps can be picked. */
  lampOnly?: boolean;
}

export type Tool =
  | { mode: 'select' }
  | { mode: 'pick'; request: PickRequest }
  | { mode: 'wire'; color: WireColor }
  | { mode: 'cutter' }
  | { mode: 'place'; name: string }
  | { mode: 'paste' }
  /** Drag a rectangle, or click an entity, to measure what is in it. */
  | { mode: 'measure' }
  /** Click an input pin, then an output pin, to time how long one takes to change the other. */
  | { mode: 'stopwatch'; from?: { entityId: number; connectorId: number } };

/** normal: all wires; dim: faded unless highlighted; focus: only wires of the selected/hovered entity. */
export type WireView = 'normal' | 'dim' | 'focus';

interface CircuitCanvasProps {
  world: SimulationWorld;
  tool: Tool;
  placeDirection: Direction;
  selectedId: number | null;
  /** All selected entity ids (includes selectedId when set). */
  selection: number[];
  onSelectMany: (ids: number[]) => void;
  /** Clipboard content shown as a ghost in paste mode. */
  clip: Clip | null;
  altMode: boolean;
  wireView: WireView;
  probes: Probe[];
  onSelect: (id: number | null) => void;
  /** The game's train picked in the live view. */
  liveTrain: number | null;
  onSelectLiveTrain: (id: number) => void;
  onEdit: (id: number) => void;
  /** Called before a user mutation (for undo). */
  onBeforeChange: () => void;
  onChange: () => void;
  /** The user tried to move or remove a locked fixture. */
  onLocked?: () => void;
  /** The user tried to wire two entities farther apart than a wire reaches. */
  onTooFar?: (reach: number) => void;
  onToolDone?: () => void;
  focusRequest?: number;
  /** Bring a point of the board to the middle of the view (a new object each time), zoomed in to at least `zoom` pixels per tile. */
  centerOn?: { x: number; y: number; zoom?: number };
  /** The colours of each probe's traces in the logic analyzer, by probe id: its circle is drawn in them. */
  traceColors?: React.MutableRefObject<Map<string, string[]>>;
  /** A pin was clicked while a test item waits for one (tool mode 'pick'). */
  onPickPin?: (entityId: number, connectorId: number) => void;
  /** The test item under the pointer: its entity, pin and wires are marked. */
  pointed?: BenchFocus | null;
  /** A pin was right-clicked with the select tool, at this point of the window. */
  onPinMenu?: (entityId: number, connectorId: number, x: number, y: number) => void;
  /** A pin was clicked with the select tool: the wire of its colour is to be taken in hand, from there. */
  onStartWire?: (color: WireColor) => void;
  /** An entity was right-clicked with the select tool, at this point of the window. */
  onEntityMenu?: (entityId: number, x: number, y: number) => void;
  /** The entities in a rectangle dragged, or under a click, with the measure tool. */
  onMeasure?: (ids: number[]) => void;
  /** A pin clicked with the stopwatch. */
  onStopwatchPin?: (entityId: number, connectorId: number) => void;
  /** Set to a function drawing the whole board, fitted, on a picture of its own (the view does not move). */
  snapshot?: React.MutableRefObject<(() => Promise<Blob | null>) | null>;
  /** Pins ringed in a colour, with a word over them (the stopwatch's input and output). */
  markedPins?: { entityId: number; connectorId: number; color: string; label: string }[];
  /** Shift+right click and Shift+left click on an entity, as in the game. */
  onCopySettings?: (entityId: number) => void;
  onPasteSettings?: (entityId: number) => void;
  /** Kept telling which entity is under the pointer, for keys that act on it. */
  hovered?: React.MutableRefObject<number | null>;
  /** A wire was clicked: without this, clicking one does what clicking beside it does. */
  onSelectWire?: (wireId: string) => void;
  /** The wire picked: its whole network is highlighted. */
  selectedWireId?: string | null;
  /** Look and select, nothing can be changed. */
  readOnly?: boolean;
  /** W, A, S and D move the view while held, as they move the player in the game. */
  keyPan?: boolean;
  /** A camera shared with other boards, so that they pan and zoom together. */
  view?: React.MutableRefObject<{ x: number; y: number; zoom: number }>;
  /** What a fit shows, in tiles, instead of the entities. */
  fitBounds?: { x0: number; y0: number; x1: number; y1: number };
  /** Floor tiles drawn under the entities, by their top left corner. */
  tiles?: { name: string; x: number; y: number }[];
  /** Tiles to bring out, by name. */
  markedTiles?: Set<string>;
  /** A colour framed around entities, by id. */
  tint?: Map<number, string>;
  /** A colour behind a wire, if it gets one. */
  wireTint?: (wire: WireConnection) => string | undefined;
}

interface PinHit {
  entity: BaseEntity;
  pin: Pin;
}

type Hover =
  | { type: 'pin'; hit: PinHit }
  | { type: 'wire'; wire: WireConnection }
  | { type: 'entity'; entity: BaseEntity }
  | { type: 'train'; mark: TrainMark }
  | null;

const WIRE_COLORS = { red: '#e5484d', green: '#30a46c' };
const WIRE_DIM = { red: '#7a2a2d', green: '#1f5a3f' };

/** Length and width in tiles a train's car is drawn with. */
const CAR_DRAWN = { along: 6.3, across: 1.8 };

/** Pixels per tile: the furthest the view zooms out, and the closest it zooms in. */
export const MIN_ZOOM = 0.6;
const MAX_ZOOM = 160;
/** Further out than this, entities are flat blocks and terminals show only where they can be used. */
const DETAIL_ZOOM = 10;

/** The one colour that stands for an entity where there is no room to draw it. */
function flatTone(e: BaseEntity): string {
  if (e.kind === 'lamp') return (e as SmallLamp).isActive ? '#fde68a' : '#52525b';
  if (e.isCombinator) return '#7aa2d6';
  if (e.kind === 'constant') return '#7dd3fc';
  return CATEGORY_TONE[catalogEntry(e.name)?.category ?? 'decor'].edge;
}

export function fitCamera(world: SimulationWorld, w: number, h: number, area?: { x0: number; y0: number; x1: number; y1: number }) {
  const ents = Array.from(world.entities.values());
  if (!ents.length && !area) return { x: w / 2, y: h / 2, zoom: 48 };
  let { x0, y0, x1, y1 } = area ?? { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const e of area ? [] : ents) {
    const b = bounds(e);
    x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0); x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1);
  }
  const pad = 2;
  const zoom = Math.max(MIN_ZOOM, Math.min(72, Math.min(w / (x1 - x0 + pad * 2), h / (y1 - y0 + pad * 2))));
  return { zoom, x: w / 2 - ((x0 + x1) / 2) * zoom, y: h / 2 - ((y0 + y1) / 2) * zoom };
}

export const CircuitCanvas: React.FC<CircuitCanvasProps> = (props) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  const ownCam = useRef({ x: 200, y: 200, zoom: 48 });
  const cam = props.view ?? ownCam;
  const size = useRef({ w: 800, h: 600 });
  const mouse = useRef({ x: -1000, y: -1000, inside: false });
  /** A picture of the board is being drawn: no minimap, pointer or ghosts. */
  const capturing = useRef(false);
  const hoverRef = useRef<Hover>(null);
  const wireStart = useRef<PinHit | null>(null);
  const drag = useRef<
    | { type: 'pan'; sx: number; sy: number; cx: number; cy: number; button: number; moved: boolean; wire?: string }
    | { type: 'move'; entity: BaseEntity; ox: number; oy: number; moved: boolean; started: boolean; sx: number; sy: number; wire?: string }
    | { type: 'group'; ids: number[]; start: { x: number; y: number }; orig: Map<number, { x: number; y: number }>; dx: number; dy: number; started: boolean; moved: boolean }
    | { type: 'box'; x0: number; y0: number; x1: number; y1: number; additive: boolean; measure?: boolean }
    | { type: 'mini' }
    | { type: 'settings'; done: Set<number> }
    | { type: 'locked'; sx: number; sy: number }
    | null
  >(null);
  /** The pin a wire starts from, while the wire tool is being taken in hand. */
  const startWith = useRef<PinHit | null>(null);
  const pasteGhost = useRef<{ clip: Clip; content: ClipContent } | null>(null);
  const [hover, setHover] = useState<Hover>(null);
  /** The pointer is on a wire that crosses an entity: dragging there moves the entity. */
  const [overEntity, setOverEntity] = useState(false);
  const [tipPos, setTipPos] = useState({ x: 0, y: 0 });
  const [zoomPct, setZoomPct] = useState(100);

  // ---------------------------------------------------------------- coordinate helpers
  const toWorld = (sx: number, sy: number) => ({ x: (sx - cam.current.x) / cam.current.zoom, y: (sy - cam.current.y) / cam.current.zoom });
  const toScreen = (wx: number, wy: number) => ({ x: wx * cam.current.zoom + cam.current.x, y: wy * cam.current.zoom + cam.current.y });

  // Fit to content when requested (initial load, blueprint import...)
  useEffect(() => {
    cam.current = fitCamera(props.world, size.current.w, size.current.h, props.fitBounds);
    setZoomPct(Math.round((cam.current.zoom / 48) * 100));
  }, [props.focusRequest]);

  useEffect(() => {
    const at = props.centerOn;
    if (!at) return;
    if (at.zoom && cam.current.zoom < at.zoom) {
      cam.current.zoom = Math.min(MAX_ZOOM, at.zoom);
      setZoomPct(Math.round((cam.current.zoom / 48) * 100));
    }
    cam.current.x = size.current.w / 2 - at.x * cam.current.zoom;
    cam.current.y = size.current.h / 2 - at.y * cam.current.zoom;
  }, [props.centerOn]);

  // ---------------------------------------------------------------- resize
  useEffect(() => {
    const el = containerRef.current!;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      const first = size.current.w === 800 && size.current.h === 600;
      size.current = { w: r.width, h: r.height };
      const c = canvasRef.current!;
      const dpr = window.devicePixelRatio || 1;
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
      c.style.width = `${r.width}px`;
      c.style.height = `${r.height}px`;
      if (first) cam.current = fitCamera(propsRef.current.world, r.width, r.height, propsRef.current.fitBounds);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ---------------------------------------------------------------- geometry helpers
  const wireEndpoints = (w: WireConnection) => {
    const world = propsRef.current.world;
    const a = world.getEntity(w.fromEntityId);
    const b = world.getEntity(w.toEntityId);
    if (!a || !b) return null;
    const ta = pinPosition(a, w.fromConnectorId);
    const tb = pinPosition(b, w.toConnectorId);
    if (!ta || !tb) return null;
    return { x1: ta.x, y1: ta.y, x2: tb.x, y2: tb.y };
  };

  const curve = (x1: number, y1: number, x2: number, y2: number) => {
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const sag = Math.min(0.7, dist * 0.07) + 0.05;
    return { cx: (x1 + x2) / 2, cy: (y1 + y2) / 2 + sag };
  };

  const hitTest = (sx: number, sy: number): Hover => {
    const world = propsRef.current.world;
    const p = toWorld(sx, sy);
    const z = cam.current.zoom;
    // pins (with a wire tool only pins of that colour are targets)
    const tool = propsRef.current.tool;
    const tr = Math.max(0.16, 8 / z);
    let best: PinHit | null = null;
    let bestD = Infinity;
    const picking = tool.mode === 'pick' ? tool.request : undefined;
    const pinTargets = z >= DETAIL_ZOOM || tool.mode === 'wire' || tool.mode === 'stopwatch' || picking ? world.entities.values() : [];
    const away = world.trains.carIds();
    for (const e of pinTargets) {
      if (away.has(e.id)) continue;
      if (picking?.lampOnly && e.kind !== 'lamp') continue;
      for (const pin of pins(e)) {
        if (tool.mode === 'wire' && pin.color !== tool.color) continue;
        const d = Math.hypot(p.x - pin.x, p.y - pin.y);
        if (d < tr && d < bestD) {
          best = { entity: e, pin };
          bestD = d;
        }
      }
    }
    if (best) return { type: 'pin', hit: best };
    // trains lie over the wires for picking them
    if (tool.mode === 'select') {
      const mark = trainAt(sx, sy);
      if (mark) return { type: 'train', mark };
    }
    // wires
    const wr = Math.max(0.1, (z < DETAIL_ZOOM ? 3 : 6) / z);
    for (const w of world.getAllWires()) {
      const ep = wireEndpoints(w);
      if (!ep) continue;
      const c = curve(ep.x1, ep.y1, ep.x2, ep.y2);
      for (let i = 0; i <= 24; i++) {
        const t = i / 24;
        const x = (1 - t) * (1 - t) * ep.x1 + 2 * (1 - t) * t * c.cx + t * t * ep.x2;
        const y = (1 - t) * (1 - t) * ep.y1 + 2 * (1 - t) * t * c.cy + t * t * ep.y2;
        if (Math.hypot(p.x - x, p.y - y) < wr) return { type: 'wire', wire: w };
      }
    }
    const entity = entityAt(sx, sy);
    return entity ? { type: 'entity', entity } : null;
  };

  /** The train whose car or round tag is under the screen point. */
  const trainAt = (sx: number, sy: number): TrainMark | null => {
    const p = toWorld(sx, sy);
    const marks = propsRef.current.world.trains.marks();
    for (let i = marks.length - 1; i >= 0; i--) {
      const tag = toScreen(marks[i].at.x, marks[i].at.y);
      if (Math.hypot(sx - tag.x, sy - tag.y) <= 11) return marks[i];
      const hit = marks[i].cars.some((car) => {
        const angle = car.orientation * Math.PI * 2;
        const dx = p.x - car.x, dy = p.y - car.y;
        const along = dx * Math.sin(angle) - dy * Math.cos(angle);
        const across = dx * Math.cos(angle) + dy * Math.sin(angle);
        return Math.abs(along) <= CAR_DRAWN.along / 2 && Math.abs(across) <= CAR_DRAWN.across / 2;
      });
      if (hit) return marks[i];
    }
    return null;
  };

  /** The topmost entity (the last one) whose body is under the screen point, wires aside. */
  const entityAt = (sx: number, sy: number): BaseEntity | null => {
    const p = toWorld(sx, sy);
    const ents = Array.from(propsRef.current.world.entities.values());
    const away = propsRef.current.world.trains.carIds();
    for (let i = ents.length - 1; i >= 0; i--) {
      if (away.has(ents[i].id)) continue;
      const b = bounds(ents[i]);
      if (p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1) return ents[i];
    }
    return null;
  };

  /** What the select tool grabs: a wire lying across an entity does not get in the way. */
  const grabbed = (hit: Hover, sx: number, sy: number): BaseEntity | null =>
    hit?.type === 'entity' ? hit.entity : hit?.type === 'pin' ? hit.hit.entity : entityAt(sx, sy);

  const overlaps = (name: string, dir: Direction, cx: number, cy: number, ignoreId?: number) => {
    const f = footprintFor(name, dir);
    const a = { x0: cx - f.w / 2, y0: cy - f.h / 2, x1: cx + f.w / 2, y1: cy + f.h / 2 };
    for (const e of propsRef.current.world.entities.values()) {
      if (e.id === ignoreId) continue;
      const b = bounds(e);
      if (a.x0 < b.x1 - 0.01 && a.x1 > b.x0 + 0.01 && a.y0 < b.y1 - 0.01 && a.y1 > b.y0 + 0.01) return true;
    }
    return false;
  };

  // ---------------------------------------------------------------- moving with the keys
  /** The movement keys held now (W, A, S, D), and when the view last moved. */
  const held = useRef(new Set<string>());
  const lastMove = useRef(0);
  useEffect(() => {
    const MOVE = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD']);
    const down = (e: KeyboardEvent) => {
      if (!propsRef.current.keyPan || !MOVE.has(e.code) || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (!held.current.size) lastMove.current = performance.now();
      held.current.add(e.code);
    };
    const up = (e: KeyboardEvent) => held.current.delete(e.code);
    const away = () => held.current.clear();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', away);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', away);
    };
  }, []);
  /** Moves the view for the keys held: about 12 tiles a second, never slower than 300 pixels. */
  const moveWithKeys = (now: number) => {
    const keys = held.current;
    if (!keys.size) return;
    if (!propsRef.current.keyPan) return keys.clear();
    const dt = Math.min(0.1, (now - lastMove.current) / 1000);
    lastMove.current = now;
    const dx = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    const dy = (keys.has('KeyS') ? 1 : 0) - (keys.has('KeyW') ? 1 : 0);
    if (!dx && !dy) return;
    const speed = (Math.max(300, cam.current.zoom * 12) * dt) / Math.hypot(dx, dy);
    cam.current = { ...cam.current, x: cam.current.x - dx * speed, y: cam.current.y - dy * speed };
  };

  // ---------------------------------------------------------------- drawing
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      moveWithKeys(performance.now());
      const c = canvasRef.current;
      if (!c) return;
      const ctx = c.getContext('2d')!;
      const dpr = window.devicePixelRatio || 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      render(ctx);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  // ---------------------------------------------------------------- picture of the board
  if (props.snapshot)
    props.snapshot.current = () => {
      const world = propsRef.current.world;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const e of world.entities.values()) {
        const b = bounds(e);
        x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0); x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1);
      }
      if (!Number.isFinite(x0)) return Promise.resolve(null);
      const tw = x1 - x0 + 4, th = y1 - y0 + 4;
      const perTile = Math.max(12, Math.min(64, 2000 / tw, 1400 / th));
      const w = Math.max(480, Math.ceil(tw * perTile)), h = Math.max(320, Math.ceil(th * perTile));
      const picture = document.createElement('canvas');
      picture.width = w;
      picture.height = h;
      const kept = { size: size.current, cam: cam.current, props: propsRef.current, inside: mouse.current.inside };
      size.current = { w, h };
      cam.current = fitCamera(world, w, h);
      propsRef.current = { ...kept.props, selection: [], selectedId: null, markedPins: undefined, pointed: null, tool: { mode: 'select' } };
      mouse.current.inside = false;
      capturing.current = true;
      try {
        render(picture.getContext('2d')!);
      } finally {
        size.current = kept.size;
        cam.current = kept.cam;
        propsRef.current = kept.props;
        mouse.current.inside = kept.inside;
        capturing.current = false;
      }
      return new Promise((done) => picture.toBlob(done, 'image/png'));
    };

  // ---------------------------------------------------------------- minimap
  const MINI = { w: 170, h: 116, margin: 10 };
  const miniLayout = () => {
    const ents = Array.from(propsRef.current.world.entities.values());
    if (ents.length < 2) return null;
    const gb = groupBounds(ents);
    const { w, h } = size.current;
    const tl = toWorld(0, 0), br = toWorld(w, h);
    const fits = gb.x0 >= tl.x && gb.x1 <= br.x && gb.y0 >= tl.y && gb.y1 <= br.y;
    if (fits && ents.length < 60) return null; // everything is visible anyway
    // fixed to the content (not the viewport) so dragging the frame does not rescale the map
    const x0 = gb.x0, y0 = gb.y0, x1 = gb.x1, y1 = gb.y1;
    const pad = 2;
    const scale = Math.min((MINI.w - 8) / (x1 - x0 + pad), (MINI.h - 8) / (y1 - y0 + pad));
    const ox = MINI.margin + 4 + ((MINI.w - 8) - (x1 - x0) * scale) / 2 - x0 * scale;
    const oy = size.current.h - MINI.h - MINI.margin + 4 + ((MINI.h - 8) - (y1 - y0) * scale) / 2 - y0 * scale;
    return { scale, ox, oy, tl, br };
  };
  const inMini = (sx: number, sy: number) =>
    sx >= MINI.margin && sx <= MINI.margin + MINI.w && sy >= size.current.h - MINI.h - MINI.margin && sy <= size.current.h - MINI.margin && miniLayout() !== null;
  const panToMini = (sx: number, sy: number) => {
    const L = miniLayout();
    if (!L) return;
    const wx = (sx - L.ox) / L.scale, wy = (sy - L.oy) / L.scale;
    cam.current.x = size.current.w / 2 - wx * cam.current.zoom;
    cam.current.y = size.current.h / 2 - wy * cam.current.zoom;
  };
  const drawMinimap = (ctx: CanvasRenderingContext2D) => {
    const L = miniLayout();
    if (!L) return;
    const top = size.current.h - MINI.h - MINI.margin;
    ctx.fillStyle = 'rgba(10,10,12,0.82)';
    ctx.strokeStyle = '#3f3f46';
    ctx.lineWidth = 1;
    roundRect(ctx, MINI.margin, top, MINI.w, MINI.h, 4);
    ctx.fill();
    ctx.stroke();
    ctx.save();
    ctx.beginPath();
    ctx.rect(MINI.margin, top, MINI.w, MINI.h);
    ctx.clip();
    const away = propsRef.current.world.trains.carIds();
    for (const e of propsRef.current.world.entities.values()) {
      if (away.has(e.id)) continue;
      const b = bounds(e);
      ctx.fillStyle = flatTone(e);
      ctx.fillRect(b.x0 * L.scale + L.ox, b.y0 * L.scale + L.oy, Math.max(1.5, (b.x1 - b.x0) * L.scale), Math.max(1.5, (b.y1 - b.y0) * L.scale));
    }
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(L.tl.x * L.scale + L.ox, L.tl.y * L.scale + L.oy, (L.br.x - L.tl.x) * L.scale, (L.br.y - L.tl.y) * L.scale);
    ctx.restore();
  };

  const render = (ctx: CanvasRenderingContext2D) => {
    const { world, tool, selectedId, selection, altMode, probes, placeDirection, wireView } = propsRef.current;
    const selSet = new Set(selection);
    const { w, h } = size.current;
    const z = cam.current.zoom;
    ctx.fillStyle = '#16171a';
    ctx.fillRect(0, 0, w, h);

    // grid
    const tl = toWorld(0, 0);
    const br = toWorld(w, h);
    if (z > 10) {
      ctx.lineWidth = 1;
      for (let x = Math.floor(tl.x); x <= br.x; x++) {
        ctx.strokeStyle = x % 8 === 0 ? '#26282d' : '#1d1f23';
        const sx = Math.round(toScreen(x, 0).x) + 0.5;
        ctx.beginPath();
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, h);
        ctx.stroke();
      }
      for (let y = Math.floor(tl.y); y <= br.y; y++) {
        ctx.strokeStyle = y % 8 === 0 ? '#26282d' : '#1d1f23';
        const sy = Math.round(toScreen(0, y).y) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, sy);
        ctx.lineTo(w, sy);
        ctx.stroke();
      }
    }

    // only entities in (or near) the viewport are drawn: large blueprints stay smooth
    const m2 = 3;
    const inView = (e: BaseEntity) => {
      const b = bounds(e);
      return b.x1 >= tl.x - m2 && b.x0 <= br.x + m2 && b.y1 >= tl.y - m2 && b.y0 <= br.y + m2;
    };
    const away = world.trains.carIds();
    const visibleEnts = Array.from(world.entities.values()).filter((e) => !away.has(e.id) && inView(e));
    const visibleIds = new Set(visibleEnts.map((e) => e.id));

    const { tiles, markedTiles, tint } = propsRef.current;
    for (const t of tiles ?? []) {
      if (t.x + 1 < tl.x || t.x > br.x || t.y + 1 < tl.y || t.y > br.y) continue;
      const s = toScreen(t.x, t.y);
      ctx.fillStyle = markedTiles?.has(t.name) ? '#7c5b16' : /concrete|path|brick/.test(t.name) ? '#34363b' : /landfill|soil/.test(t.name) ? '#33291d' : '#263238';
      ctx.fillRect(s.x, s.y, z + 0.5, z + 0.5);
    }

    // 1. entity bodies
    for (const e of visibleEnts) drawEntity(ctx, e, e.id === selectedId || selSet.has(e.id), altMode);
    if (tint?.size) {
      ctx.lineWidth = 2.5;
      for (const e of visibleEnts) {
        const color = tint.get(e.id);
        if (!color) continue;
        const b = bounds(e);
        const from = toScreen(b.x0, b.y0);
        const W = Math.max(4, (b.x1 - b.x0) * z), H = Math.max(4, (b.y1 - b.y0) * z);
        ctx.fillStyle = `${color}40`;
        ctx.strokeStyle = color;
        ctx.fillRect(from.x, from.y, W, H);
        ctx.strokeRect(from.x - 1, from.y - 1, W + 2, H + 2);
      }
    }
    drawTrains(ctx);

    // 2. wires
    const hv = hoverRef.current;
    const hoveredNet =
      hv?.type === 'pin'
        ? world.wireGraph.getNetworkForNode(hv.hit.entity.id, hv.hit.pin.connectorId)
        : hv?.type === 'wire'
          ? world.wireGraph.getNetworkForNode(hv.wire.fromEntityId, hv.wire.fromConnectorId)
          : null;
    const focusId = hv?.type === 'entity' ? hv.entity.id : hv?.type === 'pin' ? hv.hit.entity.id : selectedId;
    const { pointed } = propsRef.current;
    const pointedNet = pointed && pointed.mode !== 'lamp' ? world.wireGraph.getNetworkForNode(pointed.entityId, pointed.connectorId) : undefined;
    const picked = propsRef.current.selectedWireId;
    const pickedWire = picked ? world.getAllWires().find((w) => w.id === picked) : undefined;
    const pickedNet = pickedWire ? world.wireGraph.getNetworkForNode(pickedWire.fromEntityId, pickedWire.fromConnectorId) : undefined;
    const tooLong: { x1: number; y1: number; x2: number; y2: number }[] = [];
    for (const wire of world.getAllWires()) {
      if (!visibleIds.has(wire.fromEntityId) && !visibleIds.has(wire.toEntityId)) continue;
      const ep = wireEndpoints(wire);
      if (!ep) continue;
      const net = world.wireGraph.getNetworkForNode(wire.fromEntityId, wire.fromConnectorId);
      const removed = world.isWireRemoved(wire);
      const active = !removed && !!net && Object.keys(net.signals).length > 0;
      const highlight = (hv?.type === 'wire' && hv.wire.id === wire.id) || (!!hoveredNet && net === hoveredNet) || (!!pointedNet && net === pointedNet) || (!!pickedNet && net === pickedNet);
      const marked = propsRef.current.wireTint?.(wire);
      if (marked) {
        const c = curve(ep.x1, ep.y1, ep.x2, ep.y2);
        const a = toScreen(ep.x1, ep.y1), b = toScreen(ep.x2, ep.y2), m = toScreen(c.cx, c.cy);
        ctx.strokeStyle = `${marked}99`;
        ctx.lineWidth = Math.max(5, z * 0.16);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(m.x, m.y, b.x, b.y);
        ctx.stroke();
      }
      const cut = tool.mode === 'cutter' && hv?.type === 'wire' && hv.wire.id === wire.id;
      const touchesFocus = focusId !== null && (wire.fromEntityId === focusId || wire.toEntityId === focusId);
      let alpha = 1;
      if (wireView === 'dim' && !highlight && !touchesFocus) alpha = 0.3;
      if (wireView === 'focus' && !highlight && !touchesFocus) alpha = 0.07;
      const from = world.getEntity(wire.fromEntityId)!;
      const to = world.getEntity(wire.toEntityId)!;
      const long = !canReach(from, to);
      if (long) tooLong.push(ep);
      // a problem is never faded out
      ctx.globalAlpha = long ? 1 : alpha;
      drawWire(ctx, ep.x1, ep.y1, ep.x2, ep.y2, wire.color, active, highlight || (wireView !== 'normal' && touchesFocus), cut, long, removed);
      if (removed) drawRemovedMark(ctx, ep);
      ctx.globalAlpha = 1;
    }

    // wire being dragged
    let pendingTooFar: { x1: number; y1: number; x2: number; y2: number } | null = null;
    if (wireStart.current && tool.mode === 'wire') {
      const t = wireStart.current.pin;
      const m = toWorld(mouse.current.x, mouse.current.y);
      drawWire(ctx, t.x, t.y, m.x, m.y, tool.color, true, true, false, true);
      if (hv?.type === 'pin' && hv.hit.pin.color === t.color && !canReach(wireStart.current.entity, hv.hit.entity)) {
        pendingTooFar = { x1: t.x, y1: t.y, x2: m.x, y2: m.y };
      }
    }

    // 3. pins
    for (const e of visibleEnts) drawPins(ctx, e, tool, hv);

    // 4. overlays above wires so information is never hidden
    for (const e of visibleEnts) drawOverlay(ctx, e, altMode);

    drawTrainLabels(ctx);

    // 5. test bench markers (active case)
    drawBenchMarkers(ctx);
    for (const w of tooLong) drawWarningTag(ctx, w, 'too long');
    if (pendingTooFar) drawWarningTag(ctx, pendingTooFar, 'too far');

    // probe markers
    probes.forEach((p) => {
      const e = world.getEntity(p.entityId);
      if (!e) return;
      if (p.mode === 'status') {
        // the state of the whole entity: a frame around it
        const b = bounds(e);
        const from = toScreen(b.x0, b.y0);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2;
        roundRect(ctx, from.x - 3, from.y - 3, (b.x1 - b.x0) * z + 6, (b.y1 - b.y0) * z + 6, 6);
        ctx.stroke();
        return;
      }
      const t = pinPosition(e, p.connectorId);
      if (!t) return;
      const s = toScreen(t.x, t.y);
      // the circle has the colour of the probe's line in the logic analyzer; a pin with several traces gets one arc for each
      const colors = (propsRef.current.traceColors?.current.get(p.id) ?? [p.color]).slice(0, 8);
      const radius = Math.max(6, 0.17 * z);
      ctx.lineWidth = 2;
      colors.forEach((color, i) => {
        ctx.strokeStyle = color;
        ctx.beginPath();
        if (colors.length === 1) ctx.arc(s.x, s.y, radius, 0, Math.PI * 2);
        else ctx.arc(s.x, s.y, radius, -Math.PI / 2 + (i / colors.length) * Math.PI * 2, -Math.PI / 2 + ((i + 1) / colors.length) * Math.PI * 2);
        ctx.stroke();
      });
    });

    if (capturing.current) return;
    drawMinimap(ctx);
    drawPointed(ctx);

    // box selection rectangle
    const dg = drag.current;
    if (dg?.type === 'box') {
      const a = toScreen(Math.min(dg.x0, dg.x1), Math.min(dg.y0, dg.y1));
      const b = toScreen(Math.max(dg.x0, dg.x1), Math.max(dg.y0, dg.y1));
      ctx.fillStyle = dg.measure ? 'rgba(245,158,11,0.12)' : 'rgba(56,189,248,0.12)';
      ctx.strokeStyle = dg.measure ? '#f59e0b' : '#38bdf8';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.setLineDash([]);
    }

    // paste ghost
    if (tool.mode === 'paste' && mouse.current.inside && pasteGhost.current) {
      const { content } = pasteGhost.current;
      const gb = groupBounds(content.entities);
      const m = toWorld(mouse.current.x, mouse.current.y);
      const dx = Math.round(m.x - gb.cx), dy = Math.round(m.y - gb.cy);
      const bad = collides(world, content.entities, dx, dy);
      ctx.globalAlpha = 0.55;
      for (const e of content.entities) {
        const ox = e.position.x, oy = e.position.y;
        e.position = { x: ox + dx, y: oy + dy };
        drawEntity(ctx, e, false, false);
        e.position = { x: ox, y: oy };
      }
      ctx.globalAlpha = 1;
      const a = toScreen(gb.x0 + dx, gb.y0 + dy);
      ctx.strokeStyle = bad ? '#ef4444' : '#38bdf8';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(a.x, a.y, (gb.x1 - gb.x0) * z, (gb.y1 - gb.y0) * z);
      ctx.setLineDash([]);
    }

    // placement ghost
    if (tool.mode === 'place' && mouse.current.inside) {
      const m = toWorld(mouse.current.x, mouse.current.y);
      const f = footprintFor(tool.name, placeDirection);
      const p = snapCenter(m.x, m.y, f);
      const bad = overlaps(tool.name, placeDirection, p.x, p.y);
      const ghost = createEntity(tool.name, -1, p, placeDirection);
      ctx.globalAlpha = 0.55;
      drawEntity(ctx, ghost, false, false);
      ctx.globalAlpha = 1;
      const s = toScreen(p.x - f.w / 2, p.y - f.h / 2);
      ctx.strokeStyle = bad ? '#ef4444' : '#38bdf8';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(s.x, s.y, f.w * z, f.h * z);
      ctx.setLineDash([]);
    }
  };

  /** The entity and pin of the test item under the pointer; an arrow at the edge if out of view. */
  const drawPointed = (ctx: CanvasRenderingContext2D) => {
    const { world, pointed } = propsRef.current;
    const e = pointed ? world.getEntity(pointed.entityId) : undefined;
    if (!pointed || !e) return;
    const color = FOCUS_COLORS[pointed.kind];
    const { w, h } = size.current;
    const z = cam.current.zoom;
    const middle = toScreen(e.position.x, e.position.y);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 14;
    const edge = 28;
    if (middle.x < 0 || middle.y < 0 || middle.x > w || middle.y > h) {
      const at = { x: Math.max(edge, Math.min(w - edge, middle.x)), y: Math.max(edge, Math.min(h - edge, middle.y)) };
      ctx.translate(at.x, at.y);
      ctx.rotate(Math.atan2(middle.y - at.y, middle.x - at.x));
      ctx.beginPath();
      ctx.moveTo(18, 0);
      ctx.lineTo(-8, -13);
      ctx.lineTo(-8, 13);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      return;
    }
    const b = bounds(e);
    const from = toScreen(b.x0, b.y0);
    const W = (b.x1 - b.x0) * z, H = (b.y1 - b.y0) * z;
    ctx.lineWidth = 3;
    if (Math.max(W, H) < 28) {
      // too small to see from here: a circle around it
      ctx.beginPath();
      ctx.arc(middle.x, middle.y, 18, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      roundRect(ctx, from.x - 6, from.y - 6, W + 12, H + 12, 9);
      ctx.stroke();
    }
    const pin = pointed.mode === 'network' ? pinPosition(e, pointed.connectorId) : undefined;
    if (pin && z >= DETAIL_ZOOM) {
      const s = toScreen(pin.x, pin.y);
      ctx.beginPath();
      ctx.arc(s.x, s.y, Math.max(9, 0.24 * z), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.45;
      ctx.fill();
    }
    ctx.restore();
  };

  const roundRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  };

  const isPicked = (mark: TrainMark) => {
    const { selectedId, liveTrain, world } = propsRef.current;
    if ('live' in mark.ref) return mark.ref.live === liveTrain;
    const train = world.trains.trains[world.trains.trainOf(mark.ref.car)];
    return selectedId !== null && !!train?.cars.some((c) => c.id === selectedId);
  };

  /** Trains where they are: their cars, and a marker on the way while a simulated one travels. */
  const drawTrains = (ctx: CanvasRenderingContext2D) => {
    const z = cam.current.zoom;
    for (const mark of propsRef.current.world.trains.marks()) {
      const picked = isPicked(mark);
      for (const car of mark.cars) {
        const s = toScreen(car.x, car.y);
        const along = CAR_DRAWN.along * z, across = CAR_DRAWN.across * z;
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(car.orientation * Math.PI * 2);
        ctx.fillStyle = car.name === 'locomotive' ? '#b8433a' : '#6b7280';
        roundRect(ctx, -across / 2, -along / 2, across, along, Math.min(6, z * 0.25));
        ctx.fill();
        ctx.strokeStyle = picked ? '#f59e0b' : '#0d0e10';
        ctx.lineWidth = picked ? 2 : 1;
        ctx.stroke();
        ctx.restore();
        const keys = sortedKeys(car.cargo);
        if (keys.length && z > 12) {
          const size = Math.max(14, z * 0.9);
          drawSignalBadge(ctx, keys[0], keys.reduce((sum, k) => sum + car.cargo[k], 0), s.x - size / 2, s.y - size / 2, size);
        } else if (keys.length) {
          const side = Math.max(1.5, across * 0.55);
          ctx.fillStyle = '#fbbf24';
          ctx.fillRect(s.x - side / 2, s.y - side / 2, side, side);
        }
      }
    }
  };

  /** Train numbers, and the way of those between stops: above the wires, readable at any zoom. */
  const drawTrainLabels = (ctx: CanvasRenderingContext2D) => {
    for (const mark of propsRef.current.world.trains.marks()) {
      if (mark.route) {
        const a = toScreen(mark.route.from.x, mark.route.from.y), b = toScreen(mark.route.to.x, mark.route.to.y);
        ctx.save();
        ctx.strokeStyle = 'rgba(248,113,113,0.45)';
        ctx.setLineDash([5, 5]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.restore();
      }
      const s = toScreen(mark.at.x, mark.at.y);
      const text = String(mark.number);
      const picked = isPicked(mark);
      ctx.save();
      ctx.font = 'bold 11px ui-sans-serif, system-ui, sans-serif';
      const w = Math.max(18, ctx.measureText(text).width + 8);
      ctx.fillStyle = mark.moving ? '#f87171' : '#7f1d1d';
      roundRect(ctx, s.x - w / 2, s.y - 9, w, 18, 9);
      ctx.fill();
      ctx.strokeStyle = picked ? '#f59e0b' : '#fff';
      ctx.lineWidth = picked ? 3 : 1.5;
      ctx.stroke();
      ctx.fillStyle = mark.moving ? '#18181b' : '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, s.x, s.y + 0.5);
      ctx.restore();
    }
  };

  const drawSignalBadge = (ctx: CanvasRenderingContext2D, key: string, value: number, x: number, y: number, s: number) => {
    const id = parseSignalKey(key);
    const d = signalDisplay(id);
    // Factorio-style inset slot
    const g = ctx.createLinearGradient(0, y, 0, y + s);
    g.addColorStop(0, '#2b2d33');
    g.addColorStop(1, '#15161a');
    ctx.fillStyle = g;
    roundRect(ctx, x, y, s, s, 3);
    ctx.fill();
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.stroke();
    if (!drawIcon(ctx, signalIconUrl(id), x + 1, y + 1, s - 2)) {
      ctx.fillStyle = `${d.color}55`;
      roundRect(ctx, x, y, s, s, 3);
      ctx.fill();
      ctx.fillStyle = d.color;
      ctx.font = `bold ${Math.max(7, s * (d.icon.length > 2 ? 0.34 : 0.48))}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(d.icon, x + s / 2, y + s / 2 - s * 0.08);
    }
    if (id.quality) {
      const q = s * 0.42;
      if (!drawIcon(ctx, qualityIconUrl(id.quality), x, y + s - q, q)) {
        ctx.fillStyle = QUALITY_COLORS[id.quality] ?? '#a1a1aa';
        ctx.fillRect(x + 1, y + s - q * 0.6, q * 0.6, q * 0.6 - 1);
      }
    }
    ctx.fillStyle = '#fff';
    ctx.font = `bold ${Math.max(7, s * 0.34)}px ui-monospace, monospace`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#000';
    const txt = compact(value);
    ctx.strokeText(txt, x + s - 1, y + s - 1);
    ctx.fillText(txt, x + s - 1, y + s - 1);
  };

  const drawSignalRow = (ctx: CanvasRenderingContext2D, signals: SignalMap, cx: number, y: number, max = 4) => {
    const keys = sortedKeys(signals);
    if (!keys.length) return;
    const z = cam.current.zoom;
    const s = Math.max(14, z * 0.42);
    const shown = keys.slice(0, max);
    const total = shown.length * (s + 2) - 2;
    let x = cx - total / 2;
    shown.forEach((k) => {
      drawSignalBadge(ctx, k, signals[k], x, y, s);
      x += s + 2;
    });
    if (keys.length > max) {
      ctx.fillStyle = '#a1a1aa';
      ctx.font = `${Math.max(8, s * 0.4)}px sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText(`+${keys.length - max}`, x + 2, y + s * 0.7);
    }
  };

  const drawEntity = (ctx: CanvasRenderingContext2D, e: BaseEntity, selected: boolean, alt: boolean) => {
    const z = cam.current.zoom;
    const b = bounds(e);
    const p = toScreen(b.x0, b.y0);
    const W = (b.x1 - b.x0) * z;
    const H = (b.y1 - b.y0) * z;
    if (z < DETAIL_ZOOM) {
      ctx.fillStyle = e.unbuilt ? (e.unbuilt === 'ghost' ? '#388ad6' : '#d64838') : flatTone(e);
      ctx.fillRect(p.x + 0.25, p.y + 0.25, Math.max(1.5, W - 0.5), Math.max(1.5, H - 0.5));
      if (selected) {
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(p.x - 1.5, p.y - 1.5, W + 3, H + 3);
      }
      return;
    }
    const inset = Math.max(1, z * 0.06);
    const x = p.x + inset, y = p.y + inset, w = W - inset * 2, h = H - inset * 2;

    const cat = catalogEntry(e.name);
    const wireable = isWireable(e.name);
    const style = cat?.style;
    const iconUrl = entityIconUrl(e.name);

    let body = '#3a3d44', edge = '#5b606b', label = '', accent = '#a1a1aa';
    switch (e.kind) {
      case 'constant': body = '#2c3a4a'; edge = '#5b7a99'; accent = '#7dd3fc'; label = 'CONST'; break;
      case 'arithmetic': body = '#4a3424'; edge = '#9a6a42'; accent = '#fdba74'; label = (e as any).params.operation; break;
      case 'decider': body = '#27402f'; edge = '#4f8a5f'; accent = '#86efac'; label = (e as any).params.conditions[0]?.comparator ?? '?'; break;
      case 'selector': body = '#3d2a48'; edge = '#82609a'; accent = '#d8b4fe'; label = 'SEL'; break;
      case 'lamp': body = '#2a2a2a'; edge = '#555'; break;
      case 'chest': body = '#4b3b2a'; edge = '#8a6d4c'; accent = '#e7c79c'; break;
      case 'pole': body = '#3b3127'; edge = '#6b5640'; label = ''; break;
      case 'display': body = '#1b1d22'; edge = '#4a4f5a'; break;
      case 'radar': body = '#34383f'; edge = '#6b7280'; accent = '#cbd5e1'; break;
      default: {
        const tone = CATEGORY_TONE[cat?.category ?? 'decor'];
        body = tone.body; edge = tone.edge; accent = tone.accent;
        if (z > 22 && style !== 'rail' && Math.min(w, h) > z * 1.5) label = cat?.label ?? '';
      }
    }
    if (e.locked) edge = '#d4a017';

    const cx0 = x + w / 2, cy0 = y + h / 2;
    const plate = (r: number, hi = true) => {
      const g = ctx.createLinearGradient(0, y, 0, y + h);
      g.addColorStop(0, shade(body, 18));
      g.addColorStop(1, shade(body, -14));
      ctx.fillStyle = g;
      roundRect(ctx, x, y, w, h, r);
      ctx.fill();
      ctx.strokeStyle = edge;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      if (hi) {
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.lineWidth = 1;
        roundRect(ctx, x + 2, y + 2, w - 4, h - 4, Math.max(1, r - 2));
        ctx.stroke();
      }
    };
    const icon = (scale: number, alpha = 1, dx = 0, dy = 0) => {
      const s2 = Math.min(w, h) * scale;
      ctx.save();
      ctx.globalAlpha = alpha;
      const ok = drawIcon(ctx, iconUrl, cx0 - s2 / 2 + dx, cy0 - s2 / 2 + dy, s2);
      ctx.restore();
      return ok;
    };
    const dv = dirVector(e.direction);
    const ang = (e.direction / 16) * Math.PI * 2;

    // shadow (not for flat things)
    if (style !== 'rail' && style !== 'pipe') {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      roundRect(ctx, x + z * 0.08, y + z * 0.1, w, h, z * 0.1);
      ctx.fill();
    }

    if (style === 'rail') {
      // two steel rails on wooden sleepers, laid along the entity direction
      ctx.save();
      ctx.translate(cx0, cy0);
      ctx.rotate(ang);
      const L = Math.max(w, h) * (Math.abs(Math.sin(ang * 2)) > 0.5 ? 0.62 : 0.5);
      ctx.fillStyle = '#4a3a2c';
      for (let t = -L + z * 0.12; t <= L; t += z * 0.34) ctx.fillRect(-z * 0.34, t, z * 0.68, z * 0.14);
      ctx.fillStyle = '#9ca3af';
      ctx.fillRect(-z * 0.22, -L, z * 0.07, L * 2);
      ctx.fillRect(z * 0.15, -L, z * 0.07, L * 2);
      ctx.restore();
    } else if (style === 'pipe') {
      const r = Math.min(w, h) * (cat?.name === 'pipe' ? 0.22 : 0.3);
      ctx.fillStyle = '#7b8089';
      ctx.strokeStyle = '#3a3d44';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx0, cy0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (cat?.name !== 'pipe') plate(z * 0.12);
      if (cat?.name !== 'pipe') icon(0.8);
    } else if (style === 'belt' || style === 'splitter') {
      plate(z * 0.06, false);
      // chevrons pointing along the belt (local frame: north = up, rotated to the entity direction)
      ctx.save();
      ctx.translate(cx0, cy0);
      ctx.rotate(Math.round(ang / (Math.PI / 2)) * (Math.PI / 2));
      ctx.strokeStyle = 'rgba(234,179,8,0.55)';
      ctx.lineWidth = Math.max(1.5, z * 0.07);
      ctx.lineJoin = 'round';
      const lanes = cat?.w ?? 1;
      const len = (cat?.h ?? 1) * z;
      const hw = z * 0.2;
      for (let l = 0; l < lanes; l++) {
        const lx = (l - (lanes - 1) / 2) * z;
        for (const t of [-0.26, 0.26]) {
          const ay = t * len;
          ctx.beginPath();
          ctx.moveTo(lx - hw, ay + hw * 0.5);
          ctx.lineTo(lx, ay - hw * 0.5);
          ctx.lineTo(lx + hw, ay + hw * 0.5);
          ctx.stroke();
        }
      }
      ctx.restore();
      icon(style === 'splitter' ? 0.62 : 0.5, 0.95);
    } else if (style === 'inserter') {
      plate(z * 0.14);
      icon(0.7);
      // an arrow on the drop side, pointing where items go, as the game shows it
      ctx.fillStyle = 'rgba(251,191,36,0.9)';
      const { drop: dv } = inserterEnds(e.direction);
      const tipx = cx0 + dv.x * w * 0.46, tipy = cy0 + dv.y * h * 0.46;
      const L = z * 0.2;
      ctx.beginPath();
      ctx.moveTo(tipx, tipy);
      ctx.lineTo(tipx - dv.x * L - dv.y * L * 0.6, tipy - dv.y * L + dv.x * L * 0.6);
      ctx.lineTo(tipx - dv.x * L + dv.y * L * 0.6, tipy - dv.y * L - dv.x * L * 0.6);
      ctx.fill();
    } else if (style === 'wall') {
      plate(z * 0.05);
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      for (let i = 0; i < 3; i++) ctx.fillRect(x + 2, y + (h / 3) * i + 2, w - 4, h / 3 - 4);
      icon(0.6, 0.9);
    } else if (style === 'turret') {
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.arc(cx0, cy0, Math.min(w, h) * 0.48, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = edge;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      icon(0.78);
    } else if (style === 'tank') {
      plate(Math.min(w, h) * 0.35);
      icon(0.62);
    } else if (style === 'machine') {
      plate(z * 0.14);
      // corner rivets
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      for (const [rx, ry] of [[0.07, 0.07], [0.93, 0.07], [0.07, 0.93], [0.93, 0.93]]) {
        ctx.beginPath();
        ctx.arc(x + w * rx, y + h * ry, Math.max(1.5, z * 0.05), 0, Math.PI * 2);
        ctx.fill();
      }
      if (!icon(0.62)) {
        /* label fallback below */
      }
    } else if (e.kind === 'pole') {
      const s = Math.min(w, h) * 0.5;
      ctx.fillStyle = body;
      roundRect(ctx, cx0 - s / 2, cy0 - s / 2, s, s, 3);
      ctx.fill();
      ctx.strokeStyle = edge;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      icon(Math.max(0.5, (s / Math.min(w, h)) * 1.15), 0.95);
    } else if (e.kind === 'lamp') {
      const lamp = e as SmallLamp;
      const r = Math.min(w, h) * 0.38;
      plate(z * 0.12);
      if (lamp.isActive) {
        ctx.save();
        ctx.shadowColor = lamp.activeColor;
        ctx.shadowBlur = z * 0.9;
        ctx.fillStyle = lamp.activeColor;
        ctx.beginPath();
        ctx.arc(cx0, cy0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        ctx.fillStyle = '#3f3f46';
        ctx.beginPath();
        ctx.arc(cx0, cy0, r, 0, Math.PI * 2);
        ctx.fill();
        icon(0.6, 0.35);
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx0, cy0, r, Math.PI * 1.1, Math.PI * 1.7);
      ctx.stroke();
    } else if (e.kind === 'radar' || e.kind === 'chest') {
      plate(e.kind === 'chest' ? z * 0.1 : z * 0.2);
      if (!icon(e.kind === 'chest' ? 0.86 : 0.7)) label = e.kind === 'chest' ? 'CHEST' : 'RADAR';
      if (e.kind === 'radar') {
        ctx.strokeStyle = accent;
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = Math.max(1, z * 0.05);
        for (let i = 1; i <= 3; i++) {
          ctx.beginPath();
          ctx.arc(cx0, y + h * 0.62, i * z * 0.3, Math.PI * 1.15, Math.PI * 1.85);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
    } else {
      plate(z * 0.1);
      if (e.isCombinator || e.kind === 'constant') {
        icon(e.isCombinator ? 0.58 : 0.62, 0.22);
      } else if (e.kind !== 'display') {
        if (!icon(0.74)) {
          label = cat?.label.split(' ').map((q) => q[0]).join('').toUpperCase() ?? e.name.split('-').map((q) => q[0]).join('').toUpperCase();
        }
      }
    }

    // rotatable generic entities (rails/pipes excepted): small facing notch
    if (e.kind === 'generic' && e.rotatable && style !== 'rail' && style !== 'belt' && style !== 'splitter' && style !== 'inserter' && style !== 'pipe') {
      ctx.fillStyle = accent;
      const L = z * 0.16;
      const tipx = cx0 + dv.x * (w / 2 - 2), tipy = cy0 + dv.y * (h / 2 - 2);
      ctx.beginPath();
      ctx.moveTo(tipx, tipy);
      ctx.lineTo(tipx - dv.x * L - dv.y * L * 0.7, tipy - dv.y * L + dv.x * L * 0.7);
      ctx.lineTo(tipx - dv.x * L + dv.y * L * 0.7, tipy - dv.y * L - dv.x * L * 0.7);
      ctx.fill();
    }
    if (e instanceof GenericEntity) {
      const eb = enableBehavior(e.name);
      if (eb && e.useCondition && e.id >= 0 && e.power !== 'none') {
        // status LED: green = working / open / on, red = disabled / closed
        const good = eb.kind === 'close' ? !e.conditionMet : e.conditionMet;
        if (!good && eb.kind !== 'close') {
          ctx.fillStyle = 'rgba(0,0,0,0.4)';
          roundRect(ctx, x, y, w, h, z * 0.1);
          ctx.fill();
        }
        const r = Math.max(3, z * 0.1);
        ctx.fillStyle = good ? '#22c55e' : '#ef4444';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x + w - r * 1.6, y + h - r * 1.6, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    if (e.power) {
      // the game's word on it: dark without electricity, tagged when short of it
      ctx.fillStyle = e.power === 'none' ? 'rgba(0,0,0,0.55)' : 'rgba(0,0,0,0.25)';
      roundRect(ctx, x, y, w, h, z * 0.1);
      ctx.fill();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      if (z > 22) {
        // a tag over the top edge, clear of the icons and values inside
        const text = e.power === 'none' ? 'no power' : 'low power';
        ctx.font = `bold ${Math.max(8, z * 0.16)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const size = Math.max(12, z * 0.24);
        const wide = ctx.measureText(text).width + 8;
        ctx.fillStyle = '#f59e0b';
        roundRect(ctx, x + w / 2 - wide / 2, y - size / 2, wide, size, size / 2);
        ctx.fill();
        ctx.fillStyle = '#18181b';
        ctx.fillText(text, x + w / 2, y + 0.5);
      }
    }
    if (e.unbuilt) {
      // like the game's ghosts: washed out in blue
      ctx.fillStyle = e.unbuilt === 'ghost' ? 'rgba(56,138,214,0.45)' : 'rgba(214,72,56,0.45)';
      roundRect(ctx, x, y, w, h, z * 0.1);
      ctx.fill();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = e.unbuilt === 'ghost' ? '#7dd3fc' : '#f87171';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.setLineDash([]);
      if (z > 22) {
        ctx.fillStyle = '#fff';
        ctx.font = `bold ${Math.max(8, z * 0.17)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(e.unbuilt === 'ghost' ? 'ghost' : 'gone', x + w / 2, y + h / 2);
      }
    }
    if (e.locked) {
      ctx.strokeStyle = '#d4a017';
      ctx.lineWidth = 1.5;
      roundRect(ctx, x, y, w, h, z * 0.1);
      ctx.stroke();
    }
    void wireable;

    // label (hidden in alt mode when output badges cover the body)
    const badgesShown = alt && z > 16 && e.id >= 0 && Object.keys(e.ownSignals()).length > 0;

    // which way a combinator faces: a big see-through arrow from its input end to its output end.
    // With alt mode's signals over the middle, only the head is drawn, at the output end, beside them.
    if (e.isCombinator && z > 6) {
      const d = dirVector(e.direction);
      const n = { x: -d.y, y: d.x };
      const cx = x + w / 2, cy = y + h / 2;
      const long = Math.abs(d.x) ? w : h;
      const wide = Math.abs(d.x) ? h : w;
      const at = (along: number, across: number) => ({ x: cx + d.x * along * long + n.x * across * wide, y: cy + d.y * along * long + n.y * across * wide });
      const shape = badgesShown
        ? [at(0.27, 0.36), at(0.46, 0), at(0.27, -0.36), at(0.33, 0)]
        : [at(-0.44, 0.13), at(0.14, 0.13), at(0.14, 0.38), at(0.46, 0), at(0.14, -0.38), at(0.14, -0.13), at(-0.44, -0.13)];
      ctx.beginPath();
      shape.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.closePath();
      ctx.fillStyle = badgesShown ? 'rgba(255,255,255,0.32)' : 'rgba(255,255,255,0.14)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = Math.max(1, z * 0.02);
      ctx.lineJoin = 'round';
      ctx.stroke();
    }

    if (label && z > 18 && !badgesShown) {
      ctx.fillStyle = accent;
      const big = e.isCombinator && label.length <= 3;
      ctx.font = `bold ${Math.max(9, z * (big ? 0.42 : 0.2))}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (e.kind === 'generic') {
        // name tag along the bottom edge so it never covers the icon
        ctx.font = `600 ${Math.max(8, z * 0.17)}px sans-serif`;
        ctx.textBaseline = 'alphabetic';
        ctx.lineWidth = 3;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(0,0,0,0.85)';
        ctx.strokeText(label, x + w / 2, y + h - z * 0.14);
        ctx.fillText(label, x + w / 2, y + h - z * 0.14);
      } else ctx.fillText(label, x + w / 2, y + h / 2);
    }

    if (e instanceof DisplayPanel && z > 14) {
      const icon = e.shownIcon;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (icon) {
        const d = signalDisplay(icon);
        if (!drawIcon(ctx, signalIconUrl(icon), x + w / 2 - z * 0.2, y + h * 0.1, z * 0.4)) {
          ctx.fillStyle = d.color;
          ctx.font = `bold ${z * 0.32}px ui-monospace, monospace`;
          ctx.fillText(d.icon, x + w / 2, y + h * 0.42);
        }
      }
      if (e.shownText || e.shownValue !== undefined) {
        ctx.fillStyle = '#e4e4e7';
        ctx.font = `${Math.max(8, z * 0.2)}px ui-monospace, monospace`;
        ctx.fillText(e.shownText ? e.shownText.slice(0, 8) : compact(e.shownValue ?? 0), x + w / 2, y + h * (icon ? 0.76 : 0.5));
      }
    }

    if (selected) {
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 3]);
      roundRect(ctx, p.x - 2, p.y - 2, W + 4, H + 4, z * 0.12);
      ctx.stroke();
      ctx.setLineDash([]);
    }

  };

  /** Labels, alt-mode summary and output badges: drawn after wires so they stay readable. */
  const drawOverlay = (ctx: CanvasRenderingContext2D, e: BaseEntity, alt: boolean) => {
    const z = cam.current.zoom;
    const b = bounds(e);
    const p = toScreen(b.x0, b.y0);
    const W = (b.x1 - b.x0) * z;
    const H = (b.y1 - b.y0) * z;
    // the name of a train stop, readable even from far out
    const station = e instanceof GenericEntity && e.name === 'train-stop' ? stationLabel(String(e.raw.station ?? '')) : '';
    if (station && z >= 5) {
      ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const tw = ctx.measureText(station).width;
      ctx.fillStyle = 'rgba(10,10,12,0.8)';
      ctx.fillRect(p.x + W / 2 - tw / 2 - 3, p.y - 13, tw + 6, 13);
      ctx.fillStyle = '#fca5a5';
      ctx.fillText(station, p.x + W / 2, p.y - 1);
    }
    // custom name
    if (e.customName && z > 16 && !station) {
      ctx.font = `${Math.max(9, z * 0.22)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const tw = ctx.measureText(e.customName).width;
      const fh = Math.max(9, z * 0.22);
      ctx.fillStyle = 'rgba(10,10,12,0.75)';
      ctx.fillRect(p.x + W / 2 - tw / 2 - 3, p.y - fh - 5, tw + 6, fh + 4);
      ctx.fillStyle = e.locked ? '#fbbf24' : '#e4e4e7';
      ctx.fillText(e.customName, p.x + W / 2, p.y - 2);
    }

    // alt-mode overlays
    if (alt && z > 16 && e.id >= 0) {
      const summary = e.summary();
      if (summary && e.kind !== 'display') {
        ctx.font = `${Math.max(9, z * 0.2)}px ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        const tw = ctx.measureText(summary).width;
        const ty = p.y + H + 2;
        ctx.fillStyle = 'rgba(10,10,12,0.8)';
        ctx.fillRect(p.x + W / 2 - tw / 2 - 3, ty - 1, tw + 6, Math.max(9, z * 0.2) + 4);
        ctx.fillStyle = '#d4d4d8';
        ctx.fillText(summary, p.x + W / 2, ty + 1);
      }
      const sig = e.ownSignals();
      if (Object.keys(sig).length) {
        const s = Math.max(14, z * 0.42);
        drawSignalRow(ctx, sig, p.x + W / 2, p.y + H / 2 - s / 2 + (e.isCombinator ? 0 : 0), e.isCombinator ? 3 : 2);
      }
    }
  };

  const drawPins = (ctx: CanvasRenderingContext2D, e: BaseEntity, tool: Tool, hv: Hover) => {
    const z = cam.current.zoom;
    const world = propsRef.current.world;
    const r = Math.max(3, z * 0.085);
    for (const pin of pins(e)) {
      const s = toScreen(pin.x, pin.y);
      const wired = !!world.wireGraph.getNetworkForNode(e.id, pin.connectorId);
      const hovered = hv?.type === 'pin' && hv.hit.entity.id === e.id && hv.hit.pin.connectorId === pin.connectorId;
      const start =
        (wireStart.current?.entity.id === e.id && wireStart.current.pin.connectorId === pin.connectorId) ||
        (tool.mode === 'stopwatch' && tool.from?.entityId === e.id && tool.from.connectorId === pin.connectorId);
      const marked = propsRef.current.markedPins?.find((m) => m.entityId === e.id && m.connectorId === pin.connectorId);
      const usable = tool.mode === 'pick' ? !tool.request.lampOnly || e.kind === 'lamp' : tool.mode !== 'wire' || tool.color === pin.color;
      if (z < DETAIL_ZOOM && tool.mode !== 'wire' && tool.mode !== 'pick' && tool.mode !== 'stopwatch' && !hovered && !marked) continue;
      const rr = r * (hovered || start ? 1.45 : 1);
      ctx.save();
      ctx.globalAlpha = usable ? 1 : 0.35;
      ctx.beginPath();
      ctx.arc(s.x, s.y, rr + 1.5, 0, Math.PI * 2);
      ctx.fillStyle = '#0d0e10';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(s.x, s.y, rr, 0, Math.PI * 2);
      if (wired) {
        ctx.fillStyle = WIRE_COLORS[pin.color];
        ctx.fill();
      } else {
        ctx.strokeStyle = WIRE_COLORS[pin.color];
        ctx.lineWidth = Math.max(1.2, r * 0.4);
        ctx.stroke();
      }
      if (hovered || start) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, rr + 3, 0, Math.PI * 2);
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      if (marked) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, rr + 5, 0, Math.PI * 2);
        ctx.strokeStyle = marked.color;
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.fillStyle = marked.color;
        ctx.font = `bold ${Math.max(10, rr * 1.6)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(marked.label, s.x, s.y - rr - 6);
      }
      ctx.restore();
    }
    // in/out labels on combinators, placed toward the body centre
    if (e.isCombinator && z > 30) {
      const d = dirVector(e.direction);
      ctx.fillStyle = '#9ca3af';
      ctx.font = `bold ${z * 0.13}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const t of terminals(e)) {
        const sign = t.kind === 'input' ? 1 : -1;
        const s = toScreen(t.x + d.x * sign * 0.27, t.y + d.y * sign * 0.27);
        ctx.fillText(t.kind === 'input' ? 'in' : 'out', s.x, s.y);
      }
    }
  };

  /** ⚡ for stimuli and ✓ for checks of the active test case, next to their pins. */
  const drawBenchMarkers = (ctx: CanvasRenderingContext2D) => {
    const { world } = propsRef.current;
    const tc = world.bench.cases.find((c) => c.id === world.bench.activeCaseId);
    if (!tc) return;
    const z = cam.current.zoom;
    const fs = Math.max(9, z * 0.22);
    const mark = (entityId: number, connectorId: number, text: string, color: string, slot: number) => {
      const e = world.getEntity(entityId);
      const pin = e && pinPosition(e, connectorId);
      if (!pin) return;
      const s = toScreen(pin.x, pin.y);
      ctx.font = `bold ${fs}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const x = s.x + (pin.color === 'red' ? -1 : 1) * (fs * 0.9 + slot * fs);
      const y = s.y - fs * 0.9;
      ctx.fillStyle = 'rgba(10,10,12,0.85)';
      ctx.beginPath();
      ctx.arc(x, y, fs * 0.62, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.fillText(text, x, y + 0.5);
    };
    const seen = new Map<string, number>();
    const slot = (k: string) => {
      const n = seen.get(k) ?? 0;
      seen.set(k, n + 1);
      return n;
    };
    for (const st of tc.stimuli) {
      if (!st.enabled) continue;
      const on = world.bench.live && isActiveAt(st.schedule, world.currentTick);
      const k = `${st.target.entityId}:${st.target.connectorId}`;
      mark(st.target.entityId, st.target.connectorId, '⚡', on ? '#fbbf24' : '#78716c', slot(k));
    }
    for (const c of tc.checks) {
      if (!c.enabled) continue;
      const k = `${c.target.entityId}:${c.target.connectorId}`;
      // while the tick is within its range, the mark says whether the check holds right now
      const due = world.bench.live && world.currentTick >= c.from && world.currentTick <= (c.to ?? c.from);
      const holds = due && evaluateComparator(checkValue(world, c), c.comparator, c.value);
      mark(c.target.entityId, c.mode === 'lamp' ? 1 : c.target.connectorId, due && !holds ? '✗' : '✓', due ? (holds ? '#4ade80' : '#f87171') : '#7dd3fc', slot(k));
    }
    // what is being injected, written beside the pin
    if (world.bench.live && z > 14) {
      ctx.font = `600 ${fs}px ui-monospace, monospace`;
      for (const [node, signals] of world.injections()) {
        const [entityId, connectorId] = node.split(':').map(Number);
        const e = world.getEntity(entityId);
        const pin = e && pinPosition(e, connectorId);
        const text = signalMapEntries(signals).map((s) => `${signalDisplay(s.signal).label}=${s.count}`).join(' ');
        if (!pin || !text) continue;
        const s = toScreen(pin.x, pin.y);
        const w = ctx.measureText(text).width + 8;
        const x = pin.color === 'red' ? s.x - w / 2 - fs : s.x + w / 2 + fs;
        const y = s.y - fs * 2.4;
        ctx.fillStyle = 'rgba(10,10,12,0.9)';
        roundRect(ctx, x - w / 2, y - fs * 0.75, w, fs * 1.5, 3);
        ctx.fill();
        ctx.fillStyle = '#fbbf24';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, x, y + 0.5);
      }
    }
  };

  const drawWire = (
    ctx: CanvasRenderingContext2D,
    x1: number, y1: number, x2: number, y2: number,
    color: WireColor, active: boolean, highlight: boolean, cut: boolean, dashed = false, removed = false
  ) => {
    const z = cam.current.zoom;
    const c = curve(x1, y1, x2, y2);
    const a = toScreen(x1, y1), b = toScreen(x2, y2), m = toScreen(c.cx, c.cy);
    ctx.save();
    ctx.lineCap = 'round';
    const far = z < DETAIL_ZOOM;
    // a removed wire is dots only, with no shadow to fill the gaps
    if (!far && !removed) {
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = Math.max(1.5, z * 0.05) + 2;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y + 2);
      ctx.quadraticCurveTo(m.x, m.y + 2, b.x, b.y + 2);
      ctx.stroke();
    }
    ctx.strokeStyle = cut ? '#fbbf24' : active || highlight || removed ? WIRE_COLORS[color] : WIRE_DIM[color];
    ctx.lineWidth = (far ? 0.8 : Math.max(1.2, z * 0.045)) * (highlight ? 1.7 : 1);
    if (removed) ctx.setLineDash([0.1, Math.max(5, ctx.lineWidth * 3)]);
    else if (dashed) ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(m.x, m.y, b.x, b.y);
    ctx.stroke();
    ctx.restore();
  };

  /** A red cross on the middle of a wire that is no longer in the game. */
  const drawRemovedMark = (ctx: CanvasRenderingContext2D, w: { x1: number; y1: number; x2: number; y2: number }) => {
    if (cam.current.zoom < DETAIL_ZOOM) return;
    const c = curve(w.x1, w.y1, w.x2, w.y2);
    const s = toScreen((w.x1 + 2 * c.cx + w.x2) / 4, (w.y1 + 2 * c.cy + w.y2) / 4);
    ctx.save();
    ctx.lineCap = 'round';
    for (const [style, width] of [['#18181b', 5], ['#f87171', 2.5]] as const) {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(s.x - 4, s.y - 4);
      ctx.lineTo(s.x + 4, s.y + 4);
      ctx.moveTo(s.x + 4, s.y - 4);
      ctx.lineTo(s.x - 4, s.y + 4);
      ctx.stroke();
    }
    ctx.restore();
  };

  /** A label on the middle of a wire. */
  const drawWarningTag = (ctx: CanvasRenderingContext2D, w: { x1: number; y1: number; x2: number; y2: number }, text: string) => {
    const c = curve(w.x1, w.y1, w.x2, w.y2);
    // the middle of the quadratic curve the wire is drawn as
    const s = toScreen((w.x1 + 2 * c.cx + w.x2) / 4, (w.y1 + 2 * c.cy + w.y2) / 4);
    ctx.save();
    ctx.font = 'bold 11px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const width = ctx.measureText(text).width + 12;
    ctx.fillStyle = '#f59e0b';
    roundRect(ctx, s.x - width / 2, s.y - 9, width, 18, 9);
    ctx.fill();
    ctx.fillStyle = '#18181b';
    ctx.fillText(text, s.x, s.y + 0.5);
    ctx.restore();
  };

  // ---------------------------------------------------------------- interaction
  const pointer = (e: React.MouseEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const updateHover = (h: Hover) => {
    const prev = hoverRef.current;
    hoverRef.current = h;
    if (propsRef.current.hovered) propsRef.current.hovered.current = h?.type === 'entity' ? h.entity.id : h?.type === 'pin' ? h.hit.entity.id : null;
    const same =
      prev === h ||
      (prev?.type === 'pin' && h?.type === 'pin' && prev.hit.entity === h.hit.entity && prev.hit.pin.connectorId === h.hit.pin.connectorId) ||
      (prev?.type === 'wire' && h?.type === 'wire' && prev.wire.id === h.wire.id) ||
      (prev?.type === 'entity' && h?.type === 'entity' && prev.entity === h.entity) ||
      (prev?.type === 'train' && h?.type === 'train' && prev.mark.number === h.mark.number);
    if (!same) setHover(h);
  };

  const finishWire = (target: PinHit) => {
    const { world, tool, onBeforeChange, onChange } = propsRef.current;
    const start = wireStart.current;
    if (!start || tool.mode !== 'wire') return false;
    if (start.entity.id === target.entity.id && start.pin.connectorId === target.pin.connectorId) return false;
    if (start.pin.color !== target.pin.color) return false;
    const a = start.pin.connectorId;
    const b = target.pin.connectorId;
    const existing = world.wireGraph.findWire(start.entity.id, a, target.entity.id, b, tool.color);
    // the first terminal stays picked, so that a pole in between is one click away
    if (!existing && !canReach(start.entity, target.entity)) {
      propsRef.current.onTooFar?.(wireSpan(start.entity, target.entity)!.reach);
      return true;
    }
    onBeforeChange();
    if (existing) world.removeWire(existing.id); // Factorio: wiring an existing pair again removes it
    else world.addWire(start.entity.id, a, target.entity.id, b, tool.color);
    onChange();
    // the wire stays in hand and goes on from here
    wireStart.current = target;
    return true;
  };

  const onMouseDown = (ev: React.MouseEvent) => {
    const { world, tool, placeDirection, onSelect, onBeforeChange, onChange } = propsRef.current;
    const p = pointer(ev);
    if (ev.button === 0 && inMini(p.x, p.y)) {
      drag.current = { type: 'mini' };
      panToMini(p.x, p.y);
      return;
    }
    const hit = hitTest(p.x, p.y);

    if (propsRef.current.readOnly) {
      drag.current = { type: 'pan', sx: p.x, sy: p.y, cx: cam.current.x, cy: cam.current.y, button: ev.button, moved: false };
      return;
    }

    if (tool.mode === 'select' && ev.shiftKey && !ev.ctrlKey && !ev.metaKey && hit && hit.type !== 'train') {
      const target = grabbed(hit, p.x, p.y);
      if (target && ev.button === 2 && propsRef.current.onCopySettings) return propsRef.current.onCopySettings(target.id);
      if (target && ev.button === 0 && propsRef.current.onPasteSettings) {
        // dragging on pastes onto each entity passed over
        drag.current = { type: 'settings', done: new Set([target.id]) };
        return propsRef.current.onPasteSettings(target.id);
      }
    }

    if (ev.button === 0 && tool.mode === 'measure') {
      const m0 = toWorld(p.x, p.y);
      drag.current = { type: 'box', x0: m0.x, y0: m0.y, x1: m0.x, y1: m0.y, additive: false, measure: true };
      return;
    }
    if (ev.button === 0 && ev.shiftKey && tool.mode === 'select' && !hit) {
      const m0 = toWorld(p.x, p.y);
      drag.current = { type: 'box', x0: m0.x, y0: m0.y, x1: m0.x, y1: m0.y, additive: ev.ctrlKey || ev.metaKey };
      return;
    }
    if (ev.button === 1 || ev.button === 2) {
      drag.current = { type: 'pan', sx: p.x, sy: p.y, cx: cam.current.x, cy: cam.current.y, button: ev.button, moved: false };
      return;
    }
    if (ev.button !== 0) return;

    if (hit?.type === 'train') {
      // picked, never dragged: the drag moves the view
      if ('car' in hit.mark.ref) onSelect(hit.mark.ref.car);
      else propsRef.current.onSelectLiveTrain(hit.mark.ref.live);
      drag.current = { type: 'pan', sx: p.x, sy: p.y, cx: cam.current.x, cy: cam.current.y, button: 0, moved: false };
      return;
    }

    if (tool.mode === 'place') {
      const m = toWorld(p.x, p.y);
      const pos = snapCenter(m.x, m.y, footprintFor(tool.name, placeDirection));
      if (overlaps(tool.name, placeDirection, pos.x, pos.y)) return;
      onBeforeChange();
      const ent = createEntity(tool.name, world.getNextEntityId(), pos, placeDirection);
      world.addEntity(ent);
      onSelect(ent.id);
      onChange();
      return;
    }

    if (tool.mode === 'paste') {
      const clip = propsRef.current.clip;
      if (!clip || !pasteGhost.current) return;
      const gb = groupBounds(pasteGhost.current.content.entities);
      const m = toWorld(p.x, p.y);
      const dx = Math.round(m.x - gb.cx), dy = Math.round(m.y - gb.cy);
      if (collides(world, pasteGhost.current.content.entities, dx, dy)) return;
      onBeforeChange();
      const ids = pasteClip(world, instantiate(clip), dx, dy);
      propsRef.current.onSelectMany(ids);
      onChange();
      // keep the ghost: pasting can be repeated; Esc / right click ends it
      return;
    }

    if (tool.mode === 'stopwatch') {
      if (hit?.type === 'pin') propsRef.current.onStopwatchPin?.(hit.hit.entity.id, hit.hit.pin.connectorId);
      else drag.current = { type: 'pan', sx: p.x, sy: p.y, cx: cam.current.x, cy: cam.current.y, button: 0, moved: false };
      return;
    }
    if (tool.mode === 'pick') {
      // a pin is the answer; anything else only moves the view
      if (hit?.type === 'pin') propsRef.current.onPickPin?.(hit.hit.entity.id, hit.hit.pin.connectorId);
      else drag.current = { type: 'pan', sx: p.x, sy: p.y, cx: cam.current.x, cy: cam.current.y, button: 0, moved: false };
      return;
    }

    if (tool.mode === 'wire') {
      if (hit?.type === 'pin') {
        if (wireStart.current) {
          if (!finishWire(hit.hit)) wireStart.current = null;
        } else {
          wireStart.current = hit.hit;
        }
      } else {
        // moving the view keeps the wire in hand
        drag.current = { type: 'pan', sx: p.x, sy: p.y, cx: cam.current.x, cy: cam.current.y, button: 0, moved: false };
      }
      return;
    }

    if (tool.mode === 'cutter') {
      if (hit?.type === 'wire') {
        onBeforeChange();
        world.removeWire(hit.wire.id);
        onChange();
      } else if (hit?.type === 'pin') {
        const ids = [hit.hit.pin.connectorId];
        const wires = world.getAllWires().filter(
          (w) => (w.fromEntityId === hit.hit.entity.id && ids.includes(w.fromConnectorId)) || (w.toEntityId === hit.hit.entity.id && ids.includes(w.toConnectorId))
        );
        if (wires.length) {
          onBeforeChange();
          wires.forEach((w) => world.removeWire(w.id));
          onChange();
        }
      } else {
        drag.current = { type: 'pan', sx: p.x, sy: p.y, cx: cam.current.x, cy: cam.current.y, button: 0, moved: false };
      }
      return;
    }

    // select tool: a click on a pin takes the wire of its colour in hand
    if (hit?.type === 'pin' && !ev.shiftKey && !ev.ctrlKey && !ev.metaKey && propsRef.current.onStartWire) {
      startWith.current = hit.hit;
      wireStart.current = hit.hit;
      propsRef.current.onStartWire(hit.hit.pin.color);
      return;
    }
    const ent = grabbed(hit, p.x, p.y);
    const sel = propsRef.current.selection;
    if (ent && (ev.ctrlKey || ev.metaKey)) {
      // toggle membership
      const next = sel.includes(ent.id) ? sel.filter((i) => i !== ent.id) : [...sel, ent.id];
      propsRef.current.onSelectMany(next);
      return;
    }
    if (ent && sel.length > 1 && sel.includes(ent.id)) {
      // drag the whole selection
      const m = toWorld(p.x, p.y);
      const orig = new Map<number, { x: number; y: number }>();
      for (const id of sel) {
        const e = world.getEntity(id);
        if (e && !e.locked) orig.set(id, { ...e.position });
      }
      // locked pieces stay behind; say so when the one being dragged is among them
      drag.current = ent.locked
        ? { type: 'locked', sx: p.x, sy: p.y }
        : { type: 'group', ids: Array.from(orig.keys()), start: m, orig, dx: 0, dy: 0, started: false, moved: false };
      return;
    }
    // a click on a wire picks the wire; a drag there still moves what lies under it
    const wire = hit?.type === 'wire' && propsRef.current.onSelectWire ? hit.wire.id : undefined;
    if (ent) {
      if (!wire) onSelect(ent.id);
      const m = toWorld(p.x, p.y);
      drag.current = ent.locked && !wire
        ? { type: 'locked', sx: p.x, sy: p.y }
        : { type: 'move', entity: ent, ox: m.x - ent.position.x, oy: m.y - ent.position.y, moved: false, started: false, sx: p.x, sy: p.y, wire };
    } else {
      if (!wire) onSelect(null);
      drag.current = { type: 'pan', sx: p.x, sy: p.y, cx: cam.current.x, cy: cam.current.y, button: 0, moved: false, wire };
    }
  };

  const onMouseMove = (ev: React.MouseEvent) => {
    const p = pointer(ev);
    mouse.current = { x: p.x, y: p.y, inside: true };
    const d = drag.current;
    if (d?.type === 'pan') {
      if (Math.hypot(p.x - d.sx, p.y - d.sy) > 3) d.moved = true;
      cam.current.x = d.cx + (p.x - d.sx);
      cam.current.y = d.cy + (p.y - d.sy);
      return;
    }
    if (d?.type === 'mini') {
      panToMini(p.x, p.y);
      return;
    }
    if (d?.type === 'settings') {
      const target = entityAt(p.x, p.y);
      if (target && !d.done.has(target.id)) {
        d.done.add(target.id);
        propsRef.current.onPasteSettings?.(target.id);
      }
      return;
    }
    if (d?.type === 'locked') {
      // a click only selects: the message is for an attempt to drag
      if (Math.hypot(p.x - d.sx, p.y - d.sy) > 6) {
        drag.current = null;
        propsRef.current.onLocked?.();
      }
      return;
    }
    if (d?.type === 'box') {
      const m = toWorld(p.x, p.y);
      d.x1 = m.x;
      d.y1 = m.y;
      return;
    }
    if (d?.type === 'group') {
      const m = toWorld(p.x, p.y);
      const world = propsRef.current.world;
      const ents = d.ids.map((id) => world.getEntity(id)!).filter(Boolean);
      // rails move in steps of two tiles
      const grid = gridOf(ents.map((e) => e.name));
      const dx = Math.round((m.x - d.start.x) / grid) * grid || 0, dy = Math.round((m.y - d.start.y) / grid) * grid || 0;
      if (dx === d.dx && dy === d.dy) return;
      // test the target offset relative to the original positions
      const moved = ents.map((e) => ({ e, o: d.orig.get(e.id)! }));
      const saved = moved.map(({ e }) => e.position);
      moved.forEach(({ e, o }) => (e.position = o));
      const blocked = collides(world, ents, dx, dy, new Set(d.ids));
      moved.forEach(({ e }, i) => (e.position = saved[i]));
      if (blocked) return;
      if (!d.started) {
        propsRef.current.onBeforeChange();
        d.started = true;
      }
      moved.forEach(({ e, o }) => (e.position = { x: o.x + dx, y: o.y + dy }));
      d.dx = dx;
      d.dy = dy;
      d.moved = true;
      return;
    }
    if (d?.type === 'move') {
      // a trembling click on a wire is still a click
      if (d.wire && !d.started && Math.hypot(p.x - d.sx, p.y - d.sy) <= 4) return;
      const m = toWorld(p.x, p.y);
      const e = d.entity;
      if (e.locked) {
        drag.current = null;
        propsRef.current.onLocked?.();
        return;
      }
      if (d.wire && !d.started) propsRef.current.onSelect(e.id);
      const pos = snapCenter(m.x - d.ox, m.y - d.oy, footprintFor(e.name, e.direction));
      const grid = gridOf([e.name]);
      if (grid > 1) {
        pos.x = e.position.x + Math.round((pos.x - e.position.x) / grid) * grid;
        pos.y = e.position.y + Math.round((pos.y - e.position.y) / grid) * grid;
      }
      if ((pos.x !== e.position.x || pos.y !== e.position.y) && !overlaps(e.name, e.direction, pos.x, pos.y, e.id)) {
        if (!d.started) {
          propsRef.current.onBeforeChange();
          d.started = true;
        }
        e.position = pos;
        d.moved = true;
      }
      return;
    }
    const h = hitTest(p.x, p.y);
    updateHover(h);
    setOverEntity(h?.type === 'wire' && !!entityAt(p.x, p.y));
    setTipPos(p);
  };

  const onMouseUp = (ev: React.MouseEvent) => {
    const p = pointer(ev);
    const d = drag.current;
    drag.current = null;
    const { world, onBeforeChange, onChange, tool } = propsRef.current;
    if (d && (d.type === 'move' || d.type === 'pan') && d.wire && !d.moved) {
      propsRef.current.onSelectWire?.(d.wire);
      return;
    }
    if (d?.type === 'move' && d.moved) {
      world.revision++;
      onChange();
      return;
    }
    if (d?.type === 'group' && d.moved) {
      world.revision++;
      onChange();
      return;
    }
    if (d?.type === 'box') {
      const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
      const ids = Array.from(world.entities.values())
        .filter((e) => {
          const b = bounds(e);
          return b.x0 < x1 && b.x1 > x0 && b.y0 < y1 && b.y1 > y0;
        })
        .map((e) => e.id);
      if (d.measure) return propsRef.current.onMeasure?.(ids);
      propsRef.current.onSelectMany(d.additive ? Array.from(new Set([...propsRef.current.selection, ...ids])) : ids);
      return;
    }
    if (d?.type === 'pan' && d.button === 2 && !d.moved) {
      // right click puts away what is in hand; with nothing in hand it opens a menu, or removes a wire
      if (tool.mode !== 'select') {
        wireStart.current = null;
        propsRef.current.onToolDone?.();
        return;
      }
      const hit = hitTest(p.x, p.y);
      if (hit?.type === 'pin' && !propsRef.current.readOnly) {
        propsRef.current.onPinMenu?.(hit.hit.entity.id, hit.hit.pin.connectorId, ev.clientX, ev.clientY);
        return;
      }
      if (propsRef.current.readOnly) {
        // a board only to look at can still offer a menu for its entities, pins included
        const entity = hit?.type === 'entity' ? hit.entity : hit?.type === 'pin' ? hit.hit.entity : undefined;
        if (entity) propsRef.current.onEntityMenu?.(entity.id, ev.clientX, ev.clientY);
        return;
      }
      if (hit?.type === 'wire') {
        onBeforeChange();
        world.removeWire(hit.wire.id);
        onChange();
      } else if (hit?.type === 'entity') {
        propsRef.current.onEntityMenu?.(hit.entity.id, ev.clientX, ev.clientY);
      }
      return;
    }
    // drag-to-connect: release over another terminal
    if (tool.mode === 'wire' && wireStart.current) {
      const hit = hitTest(p.x, p.y);
      if (hit?.type === 'pin') finishWire(hit.hit);
    }
  };

  const onWheel = (ev: React.WheelEvent) => {
    const p = pointer(ev);
    const factor = Math.exp(-ev.deltaY * 0.0015);
    const old = cam.current.zoom;
    const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, old * factor));
    cam.current = { zoom, x: p.x - (p.x - cam.current.x) * (zoom / old), y: p.y - (p.y - cam.current.y) * (zoom / old) };
    setZoomPct(Math.round((zoom / 48) * 100));
  };

  const onDoubleClick = (ev: React.MouseEvent) => {
    // with something in hand a second click is part of using it
    if (propsRef.current.readOnly || propsRef.current.tool.mode !== 'select' || ev.shiftKey) return;
    const p = pointer(ev);
    const hit = hitTest(p.x, p.y);
    if (hit?.type === 'train') {
      if ('car' in hit.mark.ref) propsRef.current.onEdit(hit.mark.ref.car);
      return;
    }
    const ent = grabbed(hit, p.x, p.y);
    if (ent) propsRef.current.onEdit(ent.id);
  };

  // cancel pending wire when the tool changes, but for the one the tool was taken up with
  useEffect(() => {
    wireStart.current = props.tool.mode === 'wire' && startWith.current?.pin.color === props.tool.color ? startWith.current : null;
    startWith.current = null;
  }, [props.tool]);

  // build the paste ghost when entering paste mode
  useEffect(() => {
    pasteGhost.current = props.tool.mode === 'paste' && props.clip ? { clip: props.clip, content: instantiate(props.clip) } : null;
  }, [props.tool, props.clip]);

  const cursor =
    props.tool.mode === 'place' || props.tool.mode === 'paste' ? 'copy' : props.tool.mode === 'wire' || props.tool.mode === 'pick' || props.tool.mode === 'measure' || props.tool.mode === 'stopwatch' ? 'crosshair' : props.tool.mode === 'cutter' ? 'not-allowed' : hover?.type === 'pin' && !props.readOnly ? 'crosshair' : hover?.type === 'train' ? 'pointer' : hover?.type === 'entity' ? (props.readOnly ? 'default' : 'move') : hover?.type === 'wire' && props.onSelectWire ? 'pointer' : hover?.type === 'wire' && overEntity ? 'move' : 'default';

  return (
    <div ref={containerRef} className="relative w-full h-full overflow-hidden" onContextMenu={(e) => e.preventDefault()}>
      <canvas
        ref={canvasRef}
        className="block absolute inset-0"
        style={{ cursor }}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={() => {
          mouse.current.inside = false;
          drag.current = null;
          if (props.hovered) props.hovered.current = null;
          updateHover(null);
        }}
        onWheel={onWheel}
        onDoubleClick={onDoubleClick}
      />
      {hover && !drag.current && <HoverTip readOnly={props.readOnly} hover={hover} world={props.world} x={tipPos.x} y={tipPos.y} w={size.current.w} />}
      <div className="absolute bottom-2 right-2 text-[10px] text-zinc-500 font-mono pointer-events-none">{zoomPct}%</div>
    </div>
  );
};

function compact(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e9) return `${(v / 1e9).toFixed(a >= 1e10 ? 0 : 1)}G`;
  if (a >= 1e6) return `${(v / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e4) return `${(v / 1e3).toFixed(a >= 1e5 ? 0 : 1)}k`;
  return String(v);
}

const SignalList: React.FC<{ signals: SignalMap; max?: number }> = ({ signals, max = 10 }) => {
  const entries = signalMapEntries(signals);
  if (!entries.length) return <div className="text-zinc-500 italic">no signals</div>;
  return (
    <div className="space-y-0.5">
      {entries.slice(0, max).map((e) => {
        const d = signalDisplay(e.signal);
        return (
          <div key={e.key} className="flex justify-between gap-3">
            <span className="truncate" style={{ color: d.color }}>
              {d.label}
            </span>
            <span className={`font-mono ${e.count < 0 ? 'text-red-300' : 'text-zinc-100'}`}>{e.count.toLocaleString()}</span>
          </div>
        );
      })}
      {entries.length > max && <div className="text-zinc-500">…{entries.length - max} more</div>}
    </div>
  );
};

const HoverTip: React.FC<{ hover: NonNullable<Hover>; world: SimulationWorld; x: number; y: number; w: number; readOnly?: boolean }> = ({ hover, world, x, y, w, readOnly }) => {
  let title = '';
  const nets: { label: string; color: WireColor; signals: SignalMap | null; id?: number }[] = [];
  if (hover.type === 'pin') {
    const { entity, pin } = hover.hit;
    title = `${prettyName(entity)} — ${pin.kind === 'io' ? '' : pin.kind + ' '}${pin.color} pin`;
    const net = world.wireGraph.getNetworkForNode(entity.id, pin.connectorId);
    nets.push({ label: pin.color, color: pin.color, signals: net ? net.signals : null, id: net?.id });
  } else if (hover.type === 'wire') {
    const net = world.wireGraph.getNetworkForNode(hover.wire.fromEntityId, hover.wire.fromConnectorId);
    title = `${hover.wire.color} wire`;
    nets.push({ label: `network #${net?.id ?? '?'}`, color: hover.wire.color, signals: net?.signals ?? {}, id: net?.id });
  } else if (hover.type === 'train') {
    const { ref, number } = hover.mark;
    const live = 'live' in ref ? world.liveTrains?.find((t) => t.id === ref.live) : undefined;
    const n = 'car' in ref ? world.trains.trainOf(ref.car) : -1;
    return (
      <div className="absolute pointer-events-none z-20 bg-zinc-900/95 border border-zinc-700 rounded px-2 py-1 text-[11px] text-zinc-200 shadow-xl max-w-xs" style={{ left: Math.min(x + 14, w - 260), top: y + 14 }}>
        <div className="font-semibold">Train {number}</div>
        <div className="text-zinc-400">
          {live ? (live.at ? `At ${stationLabel(live.at)}` : live.to ? `To ${stationLabel(live.to)}` : live.state.replace(/_/g, ' ')) : n >= 0 ? world.trains.describe(n) : ''}
        </div>
        <div className="text-zinc-500 text-[10px] mt-0.5">click to inspect{n >= 0 ? ' · double-click to edit its schedule' : ''}</div>
      </div>
    );
  } else {
    const e = hover.entity;
    title = prettyName(e);
    const summary = e.summary();
    return (
      <div className="absolute pointer-events-none z-20 bg-zinc-900/95 border border-zinc-700 rounded px-2 py-1 text-[11px] text-zinc-200 shadow-xl max-w-xs" style={{ left: Math.min(x + 14, w - 260), top: y + 14 }}>
        <div className="font-semibold">{title}</div>
        {summary && <div className="font-mono text-zinc-400">{summary}</div>}
        {!readOnly && <div className="text-zinc-500 text-[10px] mt-0.5">double-click to configure{e.locked ? ' · locked fixture' : ' · right-click for more'}</div>}
      </div>
    );
  }
  return (
    <div className="absolute pointer-events-none z-20 bg-zinc-900/95 border border-zinc-700 rounded px-2 py-1.5 text-[11px] text-zinc-200 shadow-xl w-60" style={{ left: Math.min(x + 14, w - 250), top: y + 14 }}>
      <div className="font-semibold mb-1">{title}</div>
      {nets.map((n) => (
        <div key={n.label} className="mb-1">
          <div className="flex items-center gap-1 text-[10px] uppercase tracking-wide" style={{ color: WIRE_COLORS[n.color] }}>
            <span className="w-2 h-2 rounded-full" style={{ background: WIRE_COLORS[n.color] }} />
            {n.label} {n.id !== undefined && hover.type === 'pin' ? `· net #${n.id}` : ''}
          </div>
          {n.signals ? <SignalList signals={n.signals} /> : <div className="text-zinc-600 italic">not connected</div>}
        </div>
      ))}
    </div>
  );
};

export function prettyName(e: BaseEntity): string {
  // an entity of an imported mod has the name its mod gives it
  const own = catalogEntry(e.name);
  const n = own?.mod ? own.label : e.name.replace(/-/g, ' ');
  return `${n.charAt(0).toUpperCase()}${n.slice(1)} #${e.id}`;
}
