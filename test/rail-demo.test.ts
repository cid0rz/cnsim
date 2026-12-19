/**
 * The CTS and CTCS boards on the railway: every part that needs power has it, the poles make one
 * network, no wire is longer than the game allows, and nothing stands where a rail goes.
 */
import { describe, expect, it } from 'vitest';
import '../src/plugins/index.js';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { BaseEntity } from '../src/core/entities/base-entity.js';
import { ensureFcpu } from '../src/plugins/fcpu/builtin.js';
import { buildCts } from '../src/minigame/showcase/cts.js';
import { buildCtcs } from '../src/minigame/showcase/ctcs.js';
import { ctsBoard } from '../src/minigame/showcase/cts-board.js';
import { ctcsBoard } from '../src/minigame/showcase/ctcs-board.js';
import { longWires } from '../src/core/wire-reach.js';
import { footprintFor } from '../src/core/geometry.js';
import { atBank, SPACING } from '../src/minigame/showcase/rail-layout.js';

const POWERED = new Set(['fcpu', 'constant-combinator', 'arithmetic-combinator', 'decider-combinator', 'fast-inserter', 'stack-inserter', 'train-stop']);
const poles = (w: SimulationWorld) => [...w.entities.values()].filter((e) => e.name === 'substation' || e.name === 'medium-electric-pole');
const covered = (e: BaseEntity, p: BaseEntity) => {
  const half = p.name === 'substation' ? 9 : 3.5;
  const f = footprintFor(e.name, e.direction);
  return Math.abs(e.position.x - p.position.x) < half + f.w / 2 && Math.abs(e.position.y - p.position.y) < half + f.h / 2;
};

describe.each([
  ['CTS', () => buildCts],
  ['CTCS', () => buildCtcs]
])('%s on the railway', (_name, build) => {
  const make = () => {
    ensureFcpu();
    const world = new SimulationWorld();
    (build() as (w: SimulationWorld) => unknown)(world);
    return world;
  };

  it('has power over everything that needs it, in one network', () => {
    const world = make();
    const ps = poles(world);
    for (const e of world.entities.values()) if (POWERED.has(e.name)) expect(ps.some((p) => covered(e, p)), `${e.name} at ${e.position.x},${e.position.y}`).toBe(true);
    const reach = (a: BaseEntity, b: BaseEntity) => (a.name === 'substation' && b.name === 'substation' ? 18 : 9);
    const group = ps.map((_, i) => i);
    const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i])));
    ps.forEach((a, i) => ps.forEach((b, j) => i < j && Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y) <= reach(a, b) && (group[find(i)] = find(j))));
    expect(new Set(ps.map((_, i) => find(i))).size).toBe(1);
  });

  it('has no wire that is too long for the game', () => {
    expect(longWires(make()).length).toBe(0);
  });

  it('keeps every part off the tracks', () => {
    const world = make();
    // the tracks of the banks, as strips of tiles
    const strips: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const bank = (b: any) => {
      for (let k = 0; k < b.tracks; k++) {
        const a = atBank(b, 0, -k * SPACING - 1);
        const c = atBank(b, b.length, -k * SPACING + 1);
        strips.push({ x0: Math.min(a.x, c.x), y0: Math.min(a.y, c.y), x1: Math.max(a.x, c.x), y1: Math.max(a.y, c.y) });
      }
    };
    const l = (build() === buildCts ? buildCts(new SimulationWorld()) : buildCtcs(new SimulationWorld())).layout;
    l.banks.forEach(bank);
    for (const e of world.entities.values()) {
      if (e.name === 'locomotive' || e.name === 'cargo-wagon') continue;
      const f = footprintFor(e.name, e.direction);
      const x0 = e.position.x - f.w / 2 + 0.01;
      const x1 = e.position.x + f.w / 2 - 0.01;
      const y0 = e.position.y - f.h / 2 + 0.01;
      const y1 = e.position.y + f.h / 2 - 0.01;
      for (const s of strips) expect(x1 <= s.x0 || x0 >= s.x1 || y1 <= s.y0 || y0 >= s.y1, `${e.name} at ${e.position.x},${e.position.y} stands on a track`).toBe(true);
    }
  });
});

describe.each([
  ['CTS', ctsBoard],
  ['CTCS', ctcsBoard]
])('%s as the app opens it', (_name, board) => {
  it('has the track under it, with no part of the circuit standing on a straight rail', () => {
    const world = new SimulationWorld();
    board(world);
    const all = [...world.entities.values()];
    const rails = all.filter((e) => e.name === 'straight-rail');
    expect(rails.length).toBeGreaterThan(500);
    const curves = all.filter((e) => e.name.startsWith('curved-rail'));
    // the loop's own 44, and four more for every bank that grows to another track
    expect(curves.length).toBeGreaterThanOrEqual(44);
    const tiles = new Set<string>();
    const each = (e: BaseEntity, f: (tile: string) => void) => {
      const size = footprintFor(e.name, e.direction);
      for (let dx = 0; dx < size.w; dx++) for (let dy = 0; dy < size.h; dy++) f(`${Math.floor(e.position.x - size.w / 2 + 0.5) + dx},${Math.floor(e.position.y - size.h / 2 + 0.5) + dy}`);
    };
    rails.forEach((r) => each(r, (t) => tiles.add(t)));
    for (const e of all) {
      if (/rail|locomotive|wagon|train-stop/.test(e.name)) continue;
      each(e, (t) => expect(tiles.has(t), `${e.name} at ${e.position.x},${e.position.y} stands on a rail`).toBe(false));
    }
  });
});
