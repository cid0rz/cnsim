/**
 * The messages exchanged with the cnsim-bridge mod (factorio-mod/cnsim-bridge/live.lua), and the
 * conversion of the game's samples into what the board shows. Pure code, shared by app and relay.
 */
import { SignalMap, SignalID, SignalType, setKey, signalKey, createSignalMap } from './types/signal.js';

export const DEFAULT_GAME_PORT = 34200;

export type ToGame =
  | { t: 'blueprint'; bp: string }
  | { t: 'watch'; capture: number; every?: number }
  | { t: 'unwatch' }
  | { t: 'speed'; speed: number }
  | { t: 'pause' }
  | { t: 'resume' };

export const TO_GAME_TYPES: ToGame['t'][] = ['blueprint', 'watch', 'unwatch', 'speed', 'pause', 'resume'];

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
}

/** An area selected in the game (`id` set: it can be watched) or the blueprint a player holds. */
export interface GameCapture {
  t: 'capture';
  bp: string;
  id?: number;
  count?: number;
}

export interface GameFrame {
  t: 'frame';
  capture: number;
  tick: number;
  paused: boolean;
  entities: GameEntitySample[];
}

export type FromGame =
  | GameStatus
  | GameCapture
  | GameFrame
  | { t: 'done'; re: string }
  | { t: 'error'; re: string; message: string };

/** Signals as the mod lists them: [type, name, quality, count]. An empty Lua list arrives as {}. */
type SignalRows = [SignalType, string, string, number][] | Record<string, never>;

export interface GameEntitySample {
  /** Entity number in the captured blueprint, which is the entity's id on the board. */
  n: number;
  connectors: Record<string, SignalRows> | never[];
  /** What the entity itself puts out: combinator results, constant settings, chest contents. */
  output?: SignalRows;
  /** Still a blueprint ghost in the game. */
  ghost?: boolean;
  /** Nothing stands there any more. */
  missing?: boolean;
  disabled?: boolean;
  color?: { r: number; g: number; b: number };
  text?: string;
  icon?: string;
}

export interface LiveEntity {
  id: number;
  /** Network value on every wired connector. */
  connectors: Map<number, SignalMap>;
  output?: SignalMap;
  /** Not built in the game: still a ghost, or removed. */
  unbuilt?: 'ghost' | 'missing';
  disabled?: boolean;
  /** CSS colour of a lamp showing circuit colours. */
  color?: string;
  text?: string;
  icon?: SignalID;
}

export interface LiveFrame {
  tick: number;
  entities: LiveEntity[];
}

export function signalsFromGame(rows: SignalRows | undefined): SignalMap {
  const map = createSignalMap();
  if (!Array.isArray(rows)) return map;
  for (const [type, name, quality, count] of rows) setKey(map, signalKey({ type, name, quality }), count);
  return map;
}

export function frameFromGame(frame: GameFrame): LiveFrame {
  const byte = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  return {
    tick: frame.tick,
    entities: frame.entities.map((e) => ({
      id: e.n,
      connectors: new Map(Object.entries(e.connectors).map(([id, rows]) => [Number(id), signalsFromGame(rows as SignalRows)])),
      output: e.output ? signalsFromGame(e.output) : undefined,
      unbuilt: e.ghost ? 'ghost' : e.missing ? 'missing' : undefined,
      disabled: e.disabled,
      color: e.color ? `rgb(${byte(e.color.r)},${byte(e.color.g)},${byte(e.color.b)})` : undefined,
      text: e.text,
      icon: e.icon ? { type: 'item', name: e.icon } : undefined
    }))
  };
}
