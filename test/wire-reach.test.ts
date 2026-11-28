import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { createEntity } from '../src/core/entities/factory.js';
import { canReach, longWires, wireReach } from '../src/core/wire-reach.js';
import { EXAMPLES, loadExample } from '../src/minigame/examples.js';
import { PUZZLE_LEVELS, setupLevel } from '../src/minigame/puzzle-definitions.js';
import { SOLUTIONS } from '../src/minigame/solutions.js';
import { Builder } from '../src/minigame/builder.js';
import { GAME_CIRCUITS } from '../tools/factorio/circuits.js';
import { ITEM_DATA } from '../src/core/types/game-data.js';

const at = (name: string, x: number, y: number, direction = 0, quality?: string) => {
  const e = createEntity(name, 1, { x, y }, direction);
  e.quality = quality;
  return e;
};
/** The longest straight horizontal run from `a` to a `name` that can still be wired. */
const farthest = (a: ReturnType<typeof at>, name: string, from: number, direction = 0) => {
  let x = from;
  while (canReach(a, at(name, x + 1, a.position.y, direction))) x++;
  return x - a.position.x;
};

// the distances below were measured in Factorio 2.1.24
describe('wire reach', () => {
  it('measures the gap between entities that are not both poles', () => {
    expect(farthest(at('constant-combinator', 0.5, 0.5), 'constant-combinator', 1.5)).toBe(10);
    expect(canReach(at('constant-combinator', 0.5, 0.5), at('constant-combinator', 7.5, 7.5))).toBe(true);
    expect(canReach(at('constant-combinator', 0.5, 0.5), at('constant-combinator', 8.5, 8.5))).toBe(false);
    expect(farthest(at('arithmetic-combinator', 1, 0.5, 4), 'arithmetic-combinator', 3, 4)).toBe(11);
    expect(farthest(at('radar', 1.5, 1.5), 'radar', 4.5)).toBe(12);
  });

  it('measures from the selection box, which is narrower for inserters', () => {
    expect(farthest(at('inserter', 0.5, 0.5), 'inserter', 1.5)).toBe(9);
  });

  it('measures between the centres of two poles', () => {
    expect(farthest(at('small-electric-pole', 0.5, 0.5), 'small-electric-pole', 1.5)).toBe(7);
    expect(farthest(at('medium-electric-pole', 0.5, 0.5), 'medium-electric-pole', 1.5)).toBe(9);
    expect(farthest(at('big-electric-pole', 0, 0), 'big-electric-pole', 2)).toBe(32);
    expect(farthest(at('substation', 0, 0), 'substation', 2)).toBe(18);
  });

  it('lets quality lengthen pole wires, limited by the shorter end', () => {
    const legendary = at('medium-electric-pole', 0.5, 0.5, 0, 'legendary');
    expect(wireReach(legendary)).toBe(19);
    expect(canReach(legendary, at('medium-electric-pole', 19.5, 0.5, 0, 'legendary'))).toBe(true);
    expect(canReach(legendary, at('medium-electric-pole', 10.5, 0.5))).toBe(false);
    expect(wireReach(at('constant-combinator', 0.5, 0.5, 0, 'legendary'))).toBe(9);
  });

  it('says nothing about entities it does not know', () => {
    expect(canReach(at('some-mod-sensor', 0.5, 0.5), at('constant-combinator', 90.5, 0.5))).toBe(true);
  });

  it('lists the wires of a board that the game would leave out', () => {
    const w = new SimulationWorld();
    for (const [id, x] of [[1, 0.5], [2, 5.5], [3, 30.5]]) w.addEntity(createEntity('constant-combinator', id, { x, y: 0.5 }));
    w.addWire(1, 1, 2, 1);
    w.addWire(2, 1, 3, 1);
    expect(longWires(w).map((x) => [x.fromEntityId, x.toEntityId])).toEqual([[2, 3]]);
  });

  it('keeps an entity quality through a blueprint, so poles keep their reach', () => {
    const w = new SimulationWorld();
    w.addEntity(at('medium-electric-pole', 0.5, 0.5, 0, 'epic'));
    const copy = new SimulationWorld();
    copy.loadBlueprint(w.exportBlueprint());
    expect([...copy.entities.values()][0].quality).toBe('epic');
  });
});

describe('built-in circuits fit within wire reach', () => {
  const check = (label: string, w: SimulationWorld) => {
    const long = longWires(w).map((x) => `${label}: ${x.fromEntityId} - ${x.toEntityId}`);
    expect(long).toEqual([]);
  };
  it('examples', () => {
    for (const ex of EXAMPLES) {
      const w = new SimulationWorld();
      loadExample(w, ex);
      check(ex.id, w);
    }
  });
  it('challenges and their solutions', () => {
    for (const level of PUZZLE_LEVELS) {
      const w = new SimulationWorld();
      setupLevel(w, level);
      check(level.id, w);
      SOLUTIONS[level.id](new Builder(w));
      check(`${level.id} solved`, w);
    }
  });
  it('game comparison circuits', () => {
    for (const circuit of GAME_CIRCUITS) check(circuit.name, circuit.build(Object.keys(ITEM_DATA)));
  });
});
