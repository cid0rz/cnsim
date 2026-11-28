import { SimulationWorld } from '../../src/core/engine/simulation-world.js';
import { Builder, V, I, EACH, ANYTHING } from '../../src/minigame/builder.js';
import { INGAME_TESTS } from '../../src/minigame/ingame-tests.js';
import { EXAMPLES } from '../../src/minigame/examples.js';
import { PUZZLE_LEVELS, setupLevel } from '../../src/minigame/puzzle-definitions.js';
import { SOLUTIONS } from '../../src/minigame/solutions.js';
import { LAMP_COLOR_SIGNALS } from '../../src/core/entities/small-lamp.js';
import { SignalID } from '../../src/core/types/signal.js';
import { CompareOptions } from './compare.js';

export interface GameCircuit extends CompareOptions {
  group: string;
  name: string;
  /** Needs the quality feature (Space Age). */
  needsQuality?: boolean;
  build: (items: string[]) => SimulationWorld;
}

function world(build: (b: Builder) => unknown): SimulationWorld {
  const w = new SimulationWorld();
  build(new Builder(w));
  w.resetSimulation();
  return w;
}

const inGame: GameCircuit[] = INGAME_TESTS
  // the two footprint blueprints are covered by the catalogue check against the game's prototypes
  .filter((t) => !/footprints/.test(t.id))
  .map((t) => ({
    group: 'in-game tests',
    name: t.id,
    needsQuality: t.requiresSpaceAge,
    ticks: Math.min(t.ticks, 20),
    relative: t.id.includes('time') ? [V('T'), V('D')] : undefined,
    build: () => world(t.build)
  }));

const examples: GameCircuit[] = EXAMPLES.map((ex) => ({ group: 'examples', name: ex.id, ticks: 150, build: () => world(ex.build) }));

const challenges: GameCircuit[] = PUZZLE_LEVELS.map((level) => ({
  group: 'challenge solutions',
  name: level.id,
  ticks: 90,
  build: () => {
    const w = new SimulationWorld();
    setupLevel(w, level);
    SOLUTIONS[level.id](new Builder(w));
    w.resetSimulation();
    return w;
  }
}));

/** Targeted circuits for tables and orderings the simulator has to reproduce exactly. */
const targeted: GameCircuit[] = [
  ...(['stack-size', 'rocket-capacity'] as const).map(
    (operation): GameCircuit => ({
      group: 'game data',
      name: `${operation} of every base item`,
      ticks: 4,
      build: (items) =>
        world((b) => {
          const c = b.constant(0, 0, items.map((n): [SignalID, number] => [I(n), 1]));
          const s = b.selector(2, 0, { operation });
          const lamp = b.lamp(6, 0);
          lamp.circuitEnableDisable = false;
          b.wire('red', c, s, 'io', 'input').wire('red', s, lamp);
        })
    })
  ),
  ...[true, false].map(
    (descending): GameCircuit => ({
      group: 'game data',
      name: `selector tie-break order, ${descending ? 'descending' : 'ascending'}`,
      ticks: 4,
      build: () =>
        world((b) => {
          const tied: SignalID[] = [
            V('A'), V('B'), V('Z'), V('0'), V('red'), V('check'),
            I('iron-plate'), I('copper-plate'), I('coal'), I('wood'), I('electronic-circuit'), I('transport-belt'),
            { type: 'fluid', name: 'water' }, { type: 'fluid', name: 'crude-oil' }
          ];
          const c = b.constant(0, 0, tied.map((s): [SignalID, number] => [s, 7]));
          tied.forEach((_, i) => {
            const s = b.selector(2 + (i % 7) * 3, 2 + Math.floor(i / 7) * 3, { operation: 'select', select_max: descending, index_constant: i }, { dir: 8 });
            const lamp = b.lamp(2 + (i % 7) * 3, 4 + Math.floor(i / 7) * 3);
            lamp.circuitEnableDisable = false;
            if (i % 7 === 0 && i > 0) b.wire('red', b.world.getEntity(c.id + 1)!, s, 'input', 'input');
            else b.wire('red', i === 0 ? c : b.world.getEntity(s.id - 2)!, s, i === 0 ? 'io' : 'input', 'input');
            b.wire('red', s, lamp);
          });
        })
    })
  ),
  {
    group: 'game data',
    name: 'lamp colour priority',
    ticks: 4,
    build: () =>
      world((b) => {
        // lamp i sees colour i and every later one, so it shows which of them wins
        LAMP_COLOR_SIGNALS.forEach((_, i) => {
          const c = b.constant(i * 2, 0, LAMP_COLOR_SIGNALS.slice(i).map((s): [SignalID, number] => [{ type: 'virtual', name: s.name }, 1]));
          const lamp = b.lamp(i * 2, 2, undefined, { colors: true });
          lamp.circuitEnableDisable = false;
          b.wire('red', c, lamp);
        });
      })
  },
  {
    group: 'game data',
    name: 'static display panel',
    ticks: 4,
    build: () =>
      world((b) => {
        const d = b.display(0, 0);
        d.staticText = 'Hello';
        d.staticIcon = I('iron-plate');
      })
  },
  {
    group: 'game data',
    name: 'which signal "Anything" picks',
    ticks: 6,
    build: () =>
      world((b) => {
        const c = b.constant(0, 0, [V('check'), V('A'), I('copper-plate'), I('transport-belt'), { type: 'fluid', name: 'water' } as SignalID].map((s): [SignalID, number] => [s, 3]));
        const d = b.decider(2, 0, { conditions: [{ first_signal: ANYTHING, comparator: '>', constant: 0 }], outputs: [{ signal: ANYTHING, copy_count_from_input: true }] });
        const lamp = b.lamp(6, 0);
        lamp.circuitEnableDisable = false;
        b.wire('red', c, d, 'io', 'input').wire('red', d, lamp);
      })
  },
  {
    group: 'game data',
    name: 'lamp and enable conditions',
    ticks: 40,
    build: () =>
      world((b) => {
        const one = b.constant(0, 0, [[V('T'), 1]]);
        const clock = b.decider(2, 0, { conditions: [{ first_signal: V('T'), comparator: '<', constant: 12 }], outputs: [{ signal: V('T'), copy_count_from_input: true }] });
        const lamp = b.lamp(5, 0, { first_signal: V('T'), comparator: '≥', constant: 6 });
        const belt = b.generic(6, 0, 'transport-belt', { setup: (g) => { g.useCondition = true; g.condition = { first_signal: V('T'), comparator: '<', constant: 4 }; } });
        const doubled = b.arithmetic(2, 2, { first_signal: EACH, operation: '*', second_constant: 2, output_signal: EACH });
        const probe = b.lamp(5, 2);
        probe.circuitEnableDisable = false;
        b.wire('green', one, clock, 'io', 'input').wire('red', clock, clock, 'output', 'input');
        b.wire('red', clock, lamp).wire('red', lamp, belt).wire('green', clock, doubled).wire('green', doubled, probe);
      })
  }
];

export const GAME_CIRCUITS: GameCircuit[] = [...inGame, ...examples, ...challenges, ...targeted];
