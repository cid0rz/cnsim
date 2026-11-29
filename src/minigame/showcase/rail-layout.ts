/**
 * Where the tracks, stops and trains of the rail dispatcher showcase are, in tiles. The railway
 * itself is laid in the game by tools/factorio/showcase/rails.lua from these numbers; the circuit
 * (rail-dispatcher.ts) is placed around the same stops.
 */

/** Travel direction in the game's sixteen-way numbering. */
export type Heading = 0 | 4 | 8 | 12;

export interface Point {
  x: number;
  y: number;
}

export interface Bank {
  /** Where the bank starts, on the main track. */
  origin: Point;
  heading: Heading;
  length: number;
  tracks: number;
  /** Positions along the bank of the signals before and after each platform. */
  signalIn: number;
  signalOut: number;
  /** Position along the bank of every stop. */
  stop: number;
}

/** Sideways distance between two station tracks. */
export const SPACING = 14;

const providers: Bank = { origin: { x: 8, y: 1 }, heading: 4, length: 120, tracks: 3, signalIn: 40, signalOut: 82, stop: 79 };
const requesters: Bank = { origin: { x: 128, y: 143 }, heading: 12, length: 120, tracks: 3, signalIn: 40, signalOut: 82, stop: 79 };
const depots: Bank = { origin: { x: -13, y: 122 }, heading: 0, length: 100, tracks: 2, signalIn: 28, signalOut: 74, stop: 71 };

export const LAYOUT = {
  start: { x: 0, y: 1 },
  /** Straight lengths of the loop's top/bottom and left/right sides. */
  width: 136,
  height: 116,
  spacing: SPACING,
  /** Diagonal pieces between the main track and the first side track (sets the track spacing). */
  firstDiagonal: 3,
  banks: [providers, requesters, depots],
  /** A bank-like frame for the one signal on the plain side (right, heading south). */
  plain: { origin: { x: 149, y: 14 }, heading: 8 as Heading, u: 58 }
};

const UNIT: Record<Heading, Point> = { 0: { x: 0, y: -1 }, 4: { x: 1, y: 0 }, 8: { x: 0, y: 1 }, 12: { x: -1, y: 0 } };

/** Bank coordinates (u along the direction of travel, v to its right) to map coordinates. */
export function atBank(bank: { origin: Point; heading: Heading }, u: number, v: number): Point {
  const f = UNIT[bank.heading];
  const r = UNIT[((bank.heading + 4) % 16) as Heading];
  return { x: bank.origin.x + u * f.x + v * r.x, y: bank.origin.y + u * f.y + v * r.y };
}

export interface Station {
  /** The signal that stands for this station: a letter, or a digit for a depot. */
  id: string;
  role: 'provider' | 'requester' | 'depot';
  stopName: string;
  bank: Bank;
  track: number;
}

const station = (id: string, role: Station['role'], bank: Bank, track: number): Station => ({
  id,
  role,
  bank,
  track,
  stopName: role === 'depot' ? 'Depot' : `[virtual-signal=signal-${id}] ${role === 'provider' ? 'Load' : 'Drop'}`
});

export const STATIONS: Station[] = [
  station('A', 'provider', providers, 0),
  station('B', 'provider', providers, 1),
  station('C', 'provider', providers, 2),
  station('W', 'requester', requesters, 0),
  station('X', 'requester', requesters, 1),
  station('Y', 'requester', requesters, 2),
  station('1', 'depot', depots, 0),
  station('2', 'depot', depots, 1)
];

/**
 * Station coordinates to map coordinates: `a` along the track measured from the stop (negative is
 * behind it, where the wagons stand), `b` to the right of the track's middle.
 */
export function atStation(s: Station, a: number, b: number): Point {
  return atBank(s.bank, s.bank.stop + a, b - s.track * SPACING);
}
