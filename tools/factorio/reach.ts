/** Checks the simulator's wire reach rule against the game, around the limit of each pair. */
import { createEntity } from '../../src/core/entities/factory.js';
import { ENTITY_CATALOG, isWireable } from '../../src/core/entity-catalog.js';
import { footprintFor, snapCenter } from '../../src/core/geometry.js';
import { canReach, wireReach } from '../../src/core/wire-reach.js';
import type { BaseEntity } from '../../src/core/entities/base-entity.js';
import type { GameServer } from './server.js';
import type { GameInfo } from './game-data.js';

/** Pairs per request: console commands and their replies are limited in size. */
const BATCH = 60;
const OFFSETS = [-1.6, -0.8, -0.2, 0.4, 1.2, 2];

interface Spec {
  name: string;
  x: number;
  y: number;
  direction: number;
  quality?: string;
}

type Reply = { reach: boolean; a: { x: number; y: number }; b: { x: number; y: number } } | { skipped: true };

export async function compareReach(game: GameServer, info: GameInfo): Promise<string[]> {
  let seed = 1;
  const random = () => ((seed = (seed * 48271) % 0x7fffffff) / 0x7fffffff);
  const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];

  const names = ENTITY_CATALOG.map((c) => c.name).filter((n) => isWireable(n) && wireReach({ name: n }) !== undefined);
  const poles = names.filter((n) => n.endsWith('electric-pole') || n === 'substation');
  const partners = ['constant-combinator', 'arithmetic-combinator', ...poles];
  const wanted: [string, string, string?, string?][] = [];
  for (const name of names) wanted.push([name, name], [name, pick(partners)], [pick(partners), name]);
  for (const a of poles) {
    for (const b of poles) {
      wanted.push([a, b]);
      if (info.quality) wanted.push([a, b, 'legendary', 'legendary'], [a, b, 'rare', 'normal']);
    }
  }

  const pairs: { a: Spec; b: Spec; left: BaseEntity; right: BaseEntity }[] = [];
  for (const [an, bn, aq, bq] of wanted) {
    for (const offset of OFFSETS) {
      const directionA = Math.floor(random() * 4) * 4;
      const directionB = Math.floor(random() * 4) * 4;
      const angle = pick([0, Math.PI / 2, random() * Math.PI * 2, random() * Math.PI * 2]);
      const left = createEntity(an, 1, snapCenter(-10, -10, footprintFor(an, directionA)), directionA);
      const right = createEntity(bn, 2, { x: 0, y: 0 }, directionB);
      left.quality = aq;
      right.quality = bq;
      // walk outwards until the simulator says "too far", then step around that point
      const at = (d: number) => snapCenter(left.position.x + Math.cos(angle) * d, left.position.y + Math.sin(angle) * d, footprintFor(bn, directionB));
      let limit = 4;
      while (limit < 70) {
        right.position = at(limit);
        if (!canReach(left, right)) break;
        limit += 0.5;
      }
      right.position = at(limit + offset);
      const spec = (e: BaseEntity, direction: number): Spec => ({ name: e.name, x: e.position.x, y: e.position.y, direction, quality: e.quality });
      pairs.push({ a: spec(left, directionA), b: spec(right, directionB), left, right });
    }
  }

  const problems: string[] = [];
  const checked = new Set<string>();
  for (let i = 0; i < pairs.length; i += BATCH) {
    const batch = pairs.slice(i, i + BATCH);
    const { results } = await game.call<{ results: Reply[] }>('reach', { pairs: batch.map(({ a, b }) => ({ a, b })) });
    results.forEach((result, j) => {
      if ('skipped' in result) return;
      const { left, right } = batch[j];
      // the game may put an entity on a grid of its own (rails): judge it where it really stands
      left.position = result.a;
      right.position = result.b;
      checked.add(left.name).add(right.name);
      if (canReach(left, right) !== result.reach) {
        const where = (e: BaseEntity) => `${e.quality ? `${e.quality} ` : ''}${e.name} at ${e.position.x},${e.position.y} facing ${e.direction}`;
        problems.push(`${where(left)} -> ${where(right)}: ${result.reach ? 'reaches' : 'too far'} in the game`);
      }
    });
  }
  const unchecked = names.filter((n) => !checked.has(n));
  if (unchecked.length) console.log(`wire reach not checked (the game would not place them): ${unchecked.join(', ')}`);
  if (checked.size < names.length / 2) problems.push(`only ${checked.size} of ${names.length} entities could be placed`);
  return problems;
}
