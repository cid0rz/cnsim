/**
 * The messages exchanged with the cnsim-bridge mod (factorio-mod/cnsim-bridge/live.lua), and the
 * conversion of the game's samples into what the board shows. Pure code, shared by app and relay.
 */
import { SignalMap, SignalID, SignalType, setKey, signalKey, createSignalMap } from './types/signal.js';

export const DEFAULT_GAME_PORT = 34200;

export type ToGame =
  | { t: 'blueprint'; bp: string }
  /** Find the board's blueprint in the game (with `place`: put it in the cursor and wait for it) and capture it. */
  | { t: 'follow'; bp: string; place: boolean }
  | { t: 'watch'; capture: number; every?: number }
  /** Ask for the circuit another player is watching, to watch it too (mod 0.8.0). */
  | { t: 'join' }
  | { t: 'unwatch' }
  /** A frame was missed: the next one must carry everything again. */
  | { t: 'refresh' }
  | { t: 'speed'; speed: number }
  | { t: 'pause' }
  | { t: 'resume' };

export const TO_GAME_TYPES: ToGame['t'][] = ['blueprint', 'follow', 'watch', 'join', 'unwatch', 'refresh', 'speed', 'pause', 'resume'];

export interface GameStatus {
  t: 'status';
  mod: string;
  game: string;
  tick: number;
  speed: number;
  /** Ticks are paused. Absent in mods older than 0.3.0, which hear nothing while paused. */
  paused?: boolean;
  players: number;
  capture?: number;
  watching?: number;
  /** Waiting for a blueprint of the app to be placed. Absent in mods older than 0.5.0, which cannot follow one. */
  waiting?: boolean;
  /** Who started the watch that is running in the game (mod 0.8.0 and later; absent when nobody watches). */
  owner?: string;
  /** This app takes part in that watch. */
  joined?: boolean;
  /** How many apps take part in it. */
  viewers?: number;
  /** The mods the game runs, as "name=version", without the game's own base (mod 0.11.0 and later; only in the answer to a hello). */
  mods?: string[];
}

/** An area selected in the game (`id` set: it can be watched) or the blueprint a player holds. */
export interface GameCapture {
  t: 'capture';
  bp: string;
  id?: number;
  count?: number;
  /** The circuit another player is watching, sent because this app asked to join. */
  shared?: boolean;
  owner?: string;
}

/**
 * The app's own blueprint, found in the game: `count` of its `of` telling entities stand there. The
 * frames number the entities as the blueprint the app sent does.
 */
export interface GameFollow {
  t: 'capture';
  follow: true;
  id: number;
  count: number;
  of: number;
}

/**
 * One tick of a watched circuit. Mods older than 0.6.0 list every entity with the signals on its
 * connectors. Later ones number their frames (`seq`) and send only what changed since the one
 * before, everything when `full`: entities refer to circuit networks, whose signals are in `nets`.
 */
export interface GameFrame {
  t: 'frame';
  capture: number;
  tick: number;
  paused: boolean;
  seq?: number;
  /** Ticks from one frame to the next. */
  every?: number;
  full?: boolean;
  /** Signals by network id; an empty Lua list arrives as {}. */
  nets?: Record<string, SignalRows> | never[];
  entities: GameEntitySample[] | Record<string, never>;
  /** Car positions are relative to the entity numbered `anchor`. An empty Lua list arrives as {}. */
  trains?: { anchor: number; list: List<GameTrain> };
}

type List<T> = T[] | Record<string, never>;

export interface GameTrain {
  id: number;
  state: string;
  moving: boolean;
  manual: boolean;
  at?: string;
  to?: string;
  records: List<string>;
  /** Counted from 1. */
  current?: number;
  cars: List<{ name: string; x: number; y: number; o: number; items: SignalRows }>;
}

export type FromGame =
  | GameStatus
  | GameCapture
  | GameFollow
  | GameFrame
  /** `re: 'watch-ended'`: the watch this app took part in was ended by another player's. */
  | { t: 'done'; re: string; message?: string }
  | { t: 'error'; re: string; message: string };

/** Signals as the mod lists them: [type, name, quality, count]. An empty Lua list arrives as {}. */
type SignalRows = [SignalType, string, string, number][] | Record<string, never>;

export interface GameEntitySample {
  /** Entity number in the captured blueprint, which is the entity's id on the board. */
  n: number;
  connectors?: Record<string, SignalRows> | never[];
  /** The network on each wired connector (numbered frames). */
  c?: Record<string, number> | never[];
  /** What the entity itself puts out: combinator results, constant settings, chest contents. */
  output?: SignalRows;
  /** Still a blueprint ghost in the game. */
  ghost?: boolean;
  /** Nothing stands there any more. */
  missing?: boolean;
  /** Without electricity, or short of it. */
  p?: 'none' | 'low';
  /** Wires to others of the capture: [connector, their number, their connector]. */
  l?: [number, number, number][] | Record<string, never>;
  disabled?: boolean;
  color?: { r: number; g: number; b: number };
  text?: string;
  icon?: string;
}

export interface WireLink {
  from: number;
  /** The entity at the other end. */
  to: number;
  toConnector: number;
}

export interface LiveEntity {
  id: number;
  /** Network value on every wired connector. */
  connectors: Map<number, SignalMap>;
  output?: SignalMap;
  /** Not built in the game: still a ghost, or removed. */
  unbuilt?: 'ghost' | 'missing';
  /** The game says it has no electricity, or not enough. */
  power?: 'none' | 'low';
  /** Its wires in the game; absent when the mod does not report them. */
  links?: WireLink[];
  disabled?: boolean;
  /** CSS colour of a lamp showing circuit colours. */
  color?: string;
  text?: string;
  icon?: SignalID;
}

export interface LiveCar {
  name: string;
  x: number;
  y: number;
  /** Turns clockwise from north. */
  orientation: number;
  cargo: SignalMap;
}

/** A train as the game reports it. Its cars are front first. */
export interface LiveTrain {
  id: number;
  /** The game's train state, e.g. "on_the_path" or "wait_station". */
  state: string;
  moving: boolean;
  manual: boolean;
  /** Names of the stop it stands at and of the one it is heading for. */
  at?: string;
  to?: string;
  /** Station names of its schedule, and which one is current. */
  records: string[];
  current: number;
  cars: LiveCar[];
}

export interface LiveFrame {
  tick: number;
  entities: LiveEntity[];
  /** Car positions are relative to the entity `anchor`. Absent with mods older than 0.5.0. */
  trains?: { anchor: number; list: LiveTrain[] };
}

export function signalsFromGame(rows: SignalRows | undefined): SignalMap {
  const map = createSignalMap();
  if (!Array.isArray(rows)) return map;
  for (const [type, name, quality, count] of rows) setKey(map, signalKey({ type, name, quality }), count);
  return map;
}

const list = <T>(value: List<T> | undefined): T[] => (Array.isArray(value) ? value : []);

function trainFromGame(t: GameTrain): LiveTrain {
  return {
    id: t.id,
    state: t.state,
    moving: t.moving,
    manual: t.manual,
    at: t.at,
    to: t.to,
    records: list(t.records),
    current: (t.current ?? 1) - 1,
    cars: list(t.cars).map((c) => ({ name: c.name, x: c.x, y: c.y, orientation: c.o, cargo: signalsFromGame(c.items) }))
  };
}

/** A frame whose entities carry other numbers: those of the board it is shown on. */
export function renumberFrame(frame: LiveFrame, idOf: (n: number) => number | undefined): LiveFrame {
  return {
    ...frame,
    entities: frame.entities.flatMap((e) => {
      const id = idOf(e.id);
      const links = e.links?.flatMap((link) => {
        const to = idOf(link.to);
        return to === undefined ? [] : [{ ...link, to }];
      });
      return id === undefined ? [] : [{ ...e, id, links }];
    }),
    trains: frame.trains && { ...frame.trains, anchor: idOf(frame.trains.anchor) ?? -1 }
  };
}

export function frameFromGame(frame: GameFrame): LiveFrame {
  return {
    tick: frame.tick,
    trains: frame.trains && { anchor: frame.trains.anchor, list: list(frame.trains.list).map(trainFromGame) },
    entities: list(frame.entities).map((e) =>
      entityFromGame(e, new Map(Object.entries(e.connectors ?? {}).map(([id, rows]) => [Number(id), signalsFromGame(rows as SignalRows)])))
    )
  };
}

function entityFromGame(e: GameEntitySample, connectors: Map<number, SignalMap>): LiveEntity {
  const byte = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  return {
    id: e.n,
    connectors,
    output: e.output ? signalsFromGame(e.output) : undefined,
    unbuilt: e.ghost ? 'ghost' : e.missing ? 'missing' : undefined,
    power: e.p,
    links: e.l && list(e.l).map(([from, to, toConnector]) => ({ from, to, toConnector })),
    disabled: e.disabled,
    color: e.color ? `rgb(${byte(e.color.r)},${byte(e.color.g)},${byte(e.color.b)})` : undefined,
    text: e.text,
    icon: e.icon ? { type: 'item', name: e.icon } : undefined
  };
}

/**
 * Puts the frames of a watched circuit together: from what changed in each, the whole tick. Also
 * counts the ticks that never arrived.
 */
export class LiveStream {
  /** Frames the game sends: one every this many ticks. */
  public every = 1;
  /** Ticks that were not received, since the watching began. */
  public missed = 0;
  private capture?: number;
  /** The number of the last frame taken; unset while a full one is awaited. */
  private seq?: number;
  private tick?: number;
  private nets = new Map<number, SignalMap>();
  private rows = new Map<number, { networks: [number, number][]; entity: LiveEntity }>();
  private trains: LiveFrame['trains'];

  /** The tick a frame completes, or 'resync' when one before it was lost and a full one is needed. */
  public take(frame: GameFrame): LiveFrame | 'resync' {
    const numbered = frame.seq !== undefined;
    if (frame.capture !== this.capture) {
      this.capture = frame.capture;
      this.seq = this.tick = undefined;
      this.missed = 0;
    }
    if (numbered && !frame.full && (this.seq === undefined || frame.seq !== this.seq + 1)) {
      this.seq = undefined;
      return 'resync';
    }
    // older mods report every few ticks without saying how many
    this.every = frame.every ?? this.every;
    if (numbered && this.tick !== undefined && frame.tick > this.tick + this.every) this.missed += Math.round((frame.tick - this.tick) / this.every) - 1;
    if (!numbered) {
      if (this.tick !== undefined && frame.tick > this.tick) this.every = frame.tick - this.tick;
      this.tick = frame.tick;
      return frameFromGame(frame);
    }
    this.seq = frame.seq;
    this.tick = frame.tick;
    if (frame.full) {
      this.nets.clear();
      this.rows.clear();
      this.trains = undefined;
    }
    const changed = new Set<number>();
    for (const [id, signals] of Object.entries(frame.nets ?? {})) {
      this.nets.set(Number(id), signalsFromGame(signals as SignalRows));
      changed.add(Number(id));
    }
    const connectors = (networks: [number, number][]) => new Map(networks.map(([connector, net]) => [connector, this.nets.get(net) ?? createSignalMap()]));
    const fresh = new Set<number>();
    for (const e of list(frame.entities)) {
      const networks = Object.entries(e.c ?? {}).map(([connector, net]): [number, number] => [Number(connector), net as number]);
      this.rows.set(e.n, { networks, entity: entityFromGame(e, connectors(networks)) });
      fresh.add(e.n);
    }
    // entities that stayed as they were, on networks that did not
    if (changed.size) {
      for (const [n, row] of this.rows) {
        if (!fresh.has(n) && row.networks.some(([, net]) => changed.has(net))) row.entity = { ...row.entity, connectors: connectors(row.networks) };
      }
    }
    if (frame.trains) this.trains = { anchor: frame.trains.anchor, list: list(frame.trains.list).map(trainFromGame) };
    return { tick: frame.tick, entities: Array.from(this.rows.values(), (r) => r.entity), trains: this.trains };
  }
}
