/**
 * What the fCPU showcases (CTS, CTCS) share to stand on a real railway: the loop of the rail
 * dispatcher showcase (providers along the top, requesters along the bottom, depots up the left
 * side, trains running clockwise) with as many tracks in each bank as the showcase has stations,
 * station parts built in the coordinates of their own track, and power over everything.
 *
 * The railway itself is laid in the game by tools/factorio/showcase/rails.lua from `layout`.
 */
import { Direction, BaseEntity } from '../../core/entities/base-entity.js';
import { Yard } from './yard.js';
import { wireReach } from '../../core/wire-reach.js';
import { atBank, atStation, Bank, Point, SPACING, Station } from './rail-layout.js';
import { LAYOUT_V2 } from './rail-layout.js';

export interface Counts {
  providers: number;
  requesters: number;
  depots: number;
}

/** The ground a demo stands on, for the private game. */
export const DEMO_AREA: [number, number][] = [
  [-130, -90],
  [230, 280]
];

/** The loop with `counts` tracks in each bank, and the station a track belongs to. */
export function demoLayout(counts: Counts, names: { provider: (i: number) => string; requester: (i: number) => string; depot: string }) {
  const [p, r, d] = LAYOUT_V2.banks;
  // the loop fits four tracks in a bank: more would need a bank three times as long for the ladders that fan them out
  if (Math.max(counts.providers, counts.requesters, counts.depots) > 4) throw new Error('a bank of the loop has room for four tracks');
  const tall = 0;
  const banks: Bank[] = [
    { ...p, tracks: Math.max(1, counts.providers) },
    { ...r, origin: { ...r.origin, y: r.origin.y + tall }, tracks: Math.max(1, counts.requesters) },
    { ...d, origin: { ...d.origin, y: d.origin.y + tall }, length: d.length + tall, signalIn: d.signalIn + tall / 2, signalOut: d.signalOut + tall / 2, stop: d.stop + tall / 2, tracks: Math.max(1, counts.depots) }
  ];
  const layout = { ...LAYOUT_V2, height: LAYOUT_V2.height + tall, banks };
  const stations: Station[] = [
    ...Array.from({ length: counts.providers }, (_, i): Station => ({ id: `provider ${i + 1}`, role: 'provider', stopName: names.provider(i), bank: banks[0], track: i })),
    ...Array.from({ length: counts.requesters }, (_, i): Station => ({ id: `requester ${i + 1}`, role: 'requester', stopName: names.requester(i), bank: banks[1], track: i })),
    ...Array.from({ length: counts.depots }, (_, i): Station => ({ id: `depot ${i + 1}`, role: 'depot', stopName: names.depot, bank: banks[2], track: i }))
  ];
  return { layout, stations };
}

/** Builds in the coordinates of a station's track: x along it from the stop (the wagons stand behind, at negative x), y to its right. */
export function inFrame<T>(yard: Yard, s: Station, build: () => T): T {
  const before = yard.frame;
  const turn = ((s.bank.heading as number) - 4 + 16) % 16;
  yard.frame = { at: (p) => atStation(s, p.x, p.y), dir: (d) => ((((d as number) + turn) % 16) as Direction) };
  try {
    return build();
  } finally {
    yard.frame = before;
  }
}

/** Keeps relay poles off the rails: every track, and the places where the tracks fan out. */
export function reserveRails(yard: Yard, layout: ReturnType<typeof demoLayout>['layout']) {
  const W = layout.width;
  const H = layout.height;
  // the loop: x from -13 to W+13, y from 1 to H+27 (the banks sit on its sides)
  const strip = (a: Point, b: Point) => yard.reserve(a, b);
  // the sides of the loop, except where a bank stands (its own tracks are reserved below)
  strip({ x: -16, y: -1 }, { x: 6, y: 4 });
  strip({ x: 166, y: -1 }, { x: W + 20, y: 4 });
  strip({ x: -16, y: H + 24 }, { x: 6, y: H + 30 });
  strip({ x: 166, y: H + 24 }, { x: W + 20, y: H + 30 });
  strip({ x: -16, y: -1 }, { x: -9, y: 20 });
  strip({ x: -16, y: H + 8 }, { x: -9, y: H + 30 });
  strip({ x: W + 12, y: -1 }, { x: W + 20, y: H + 30 });
  for (const bank of layout.banks) {
    for (let k = 0; k < bank.tracks; k++) {
      const a = atBank(bank, -10, -k * SPACING - 1);
      const b = atBank(bank, bank.length + 10, -k * SPACING + 1);
      strip(a, b);
    }
    // the signals stand beside the rails
    for (let k = 0; k < bank.tracks; k++) for (const u of [bank.signalIn, bank.signalOut]) strip(atBank(bank, u - 2, -k * SPACING - 1), atBank(bank, u + 2, -k * SPACING + 4));
    for (const u of [-4, bank.length + 6]) strip(atBank(bank, u - 2, -1), atBank(bank, u + 2, 4));
    const far = -(bank.tracks - 1) * SPACING - 3;
    // the ladders that fan the tracks out reach 14 tiles further along the bank for every track
    const fan = 10 + 14 * (bank.tracks - 1);
    for (const [u0, u1] of [[-12, fan], [bank.length - fan, bank.length + 14]]) strip(atBank(bank, u0, far), atBank(bank, u1, 3));
  }
}

/** Entities that use electricity. */
const POWERED = new Set(['fcpu', 'constant-combinator', 'arithmetic-combinator', 'decider-combinator', 'selector-combinator', 'fast-inserter', 'stack-inserter', 'train-stop', 'small-lamp', 'radar', 'roboport']);

/**
 * Substations over everything that needs power, spaced so that they connect to each other (and to
 * the relay poles). Returns the substations; the player brings the electricity.
 */
export function coverWithPower(yard: Yard, entities: Iterable<BaseEntity>): BaseEntity[] {
  const all = [...entities];
  const need = all.filter((e) => POWERED.has(e.name));
  /** Poles that stand already (the relays of the wires): a substation that reaches one is on the network. */
  const relays = all.filter((e) => e.name === 'medium-electric-pole' || e.name === 'big-electric-pole');
  const poles: BaseEntity[] = [];
  const covered = (e: BaseEntity) => poles.some((p) => Math.abs(p.position.x - e.position.x) < 8.5 && Math.abs(p.position.y - e.position.y) < 8.5);
  const free4 = (p: Point) => [[-1, -1], [0, -1], [-1, 0], [0, 0]].every(([dx, dy]) => !yard.occupied({ x: Math.floor(p.x + dx), y: Math.floor(p.y + dy) }));
  for (const e of need) {
    if (covered(e)) continue;
    // a free spot within a substation's supply of the entity, that a wire reaches from a pole already standing
    const options: Point[] = [];
    for (let r = 2; r <= 7; r++) for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) if (Math.max(Math.abs(dx), Math.abs(dy)) === r) options.push({ x: Math.round(e.position.x) + dx, y: Math.round(e.position.y) + dy });
    const rank = (p: Point) => {
      const toRelay = dist(p, relays);
      const toSub = dist(p, poles);
      return toRelay <= 8.5 || toSub <= 17 ? 0 : 1;
    };
    const spot = options.filter(free4).sort((a, b) => rank(a) - rank(b) || Math.min(dist(a, relays), dist(a, poles) / 2) - Math.min(dist(b, relays), dist(b, poles) / 2))[0];
    if (!spot) throw new Error(`no room for a substation near ${e.name} at ${e.position.x},${e.position.y}`);
    poles.push(yard.substation(spot));
  }
  joinNetworks(yard, free4, [...relays, ...poles]);
  return poles;
}

/** The longest wire between two poles: the shorter reach of the two. */
const reachOf = (a: BaseEntity, b: BaseEntity) => Math.min(wireReach(a)!, wireReach(b)!);

/** Poles that still do not reach each other get a chain of relay poles between the two nearest. */
function joinNetworks(yard: Yard, free4: (p: Point) => boolean, start: BaseEntity[]) {
  const poles = [...start];
  for (let round = 0; round < 200; round++) {
    // the groups of poles that reach one another
    const group = poles.map((_, i) => i);
    const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i])));
    poles.forEach((a, i) => poles.forEach((b, j) => i < j && Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y) <= reachOf(a, b) && (group[find(i)] = find(j))));
    const roots = new Set(poles.map((_, i) => find(i)));
    if (roots.size < 2) return;
    // the nearest two poles of different groups, and a chain between them
    let best: [number, number, number] = [Infinity, 0, 0];
    poles.forEach((a, i) => poles.forEach((b, j) => i < j && find(i) !== find(j) && Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y) < best[0] && (best = [Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y), i, j])));
    const [d, i, j] = best;
    const a = poles[i];
    const b = poles[j];
    // big poles make longer hops, and take four tiles each
    const big = yard.longRange && d > 24;
    const steps = Math.max(2, Math.ceil(d / (big ? 14 : 8)));
    for (let k = 1; k < steps; k++) {
      const want = { x: a.position.x + ((b.position.x - a.position.x) * k) / steps, y: a.position.y + ((b.position.y - a.position.y) * k) / steps };
      const near: Point[] = [];
      const mid = big ? 0 : 0.5;
      for (let r = 0; r <= (big ? 7 : 3); r++) for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) if (Math.max(Math.abs(dx), Math.abs(dy)) === r) near.push({ x: Math.floor(want.x) + dx + mid, y: Math.floor(want.y) + dy + mid });
      const corners = big ? [[-1, -1], [0, -1], [-1, 0], [0, 0]] : [[0, 0]];
      const spot = near.find((p) => corners.every(([dx, dy]) => !yard.occupied({ x: Math.floor(p.x + dx), y: Math.floor(p.y + dy) })));
      if (!spot) throw new Error(`no room for a relay pole near ${want.x},${want.y}`);
      poles.push(big ? yard.bigPole(spot) : yard.pole(spot));
    }
  }
  throw new Error('the poles cannot be joined');
}
const dist = (p: Point, poles: BaseEntity[]) => poles.reduce((m, q) => Math.min(m, Math.hypot(p.x - q.position.x, p.y - q.position.y)), 1000);
