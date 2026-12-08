import { SimulationWorld } from '../../src/core/engine/simulation-world.js';
import { Builder, V, I, EACH, ANYTHING, EVERYTHING } from '../../src/minigame/builder.js';
import { INGAME_TESTS } from '../../src/minigame/ingame-tests.js';
import { EXAMPLES } from '../../src/minigame/examples.js';
import { PUZZLE_LEVELS, setupLevel } from '../../src/minigame/puzzle-definitions.js';
import { SOLUTIONS } from '../../src/minigame/solutions.js';
import { LAMP_COLOR_SIGNALS } from '../../src/core/entities/small-lamp.js';
import { SignalID } from '../../src/core/types/signal.js';
import { BaseEntity } from '../../src/core/entities/base-entity.js';
import { SelectorParameters } from '../../src/core/entities/selector-combinator.js';
import { DeciderParameters, DeciderOutput } from '../../src/core/entities/decider-combinator.js';
import { Comparator } from '../../src/core/math/conditions.js';
import { createEntity } from '../../src/core/entities/factory.js';
import { ENTITY_CATALOG, enableBehavior, wireSelection } from '../../src/core/entity-catalog.js';
import { footprintFor } from '../../src/core/geometry.js';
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

// ---- quality (Space Age) -------------------------------------------------------------------------

const Q = (name: string, quality?: string, type: SignalID['type'] = 'item'): SignalID => ({ type, name, quality });

/** Several signals at several qualities, with ties, negatives and a plain virtual signal. */
const MIXED: [SignalID, number][] = [
  [Q('iron-plate'), 10],
  [Q('iron-plate', 'rare'), 30],
  [Q('iron-plate', 'legendary'), 30],
  [Q('copper-plate', 'epic'), 5],
  [Q('steel-plate', 'uncommon'), -2],
  [Q('steel-plate'), 11],
  [Q('coal', 'uncommon'), 8],
  [V('A'), 4],
  [Q('signal-A', 'epic', 'virtual'), 100],
  [V('B'), 2]
];

/** One source feeding a column of selectors, each with a probe lamp. */
function selectorBank(modes: Partial<SelectorParameters>[], inputs: [SignalID, number][]) {
  return () =>
    world((b) => {
      let previous: BaseEntity = b.constant(0, 0, inputs);
      modes.forEach((params, i) => {
        const x = 2 + (i % 5) * 4;
        const y = 2 + Math.floor(i / 5) * 3;
        const s = b.selector(x, y, params, { dir: 8 });
        const lamp = b.lamp(x + 1, y + 1);
        lamp.circuitEnableDisable = false;
        // chain the inputs, restarting each row from the one above to keep wires short
        const from = i > 0 && i % 5 === 0 ? b.world.getEntity(s.id - 10)! : previous;
        b.wire('red', from, s, from.isCombinator ? 'input' : 'io', 'input').wire('red', s, lamp);
        previous = s;
      });
    });
}

const quality: GameCircuit[] = [
  {
    name: 'quality filter, every comparator',
    build: selectorBank(
      [
        { operation: 'quality-filter' },
        ...(['=', '≠', '<', '≤', '>', '≥'] as const).map((comparator) => ({ operation: 'quality-filter' as const, quality_filter: { quality: 'rare', comparator } })),
        { operation: 'quality-filter', quality_filter: { quality: 'normal', comparator: '=' } }
      ],
      MIXED
    )
  },
  {
    name: 'quality select and transfer',
    build: selectorBank(
      [
        { operation: 'quality-select' },
        { operation: 'quality-select', select_highest_quality: false },
        { operation: 'quality-transfer', quality_destination_signal: V('A') },
        { operation: 'quality-transfer', quality_destination_signal: V('B'), quality_source_static: 'legendary' },
        { operation: 'quality-transfer', quality_destination_signal: Q('steel-plate'), quality_source_static: 'rare' },
        { operation: 'quality-transfer', quality_destination_signal: V('B'), quality_source_signal: Q('iron-plate') },
        { operation: 'quality-transfer', quality_destination_signal: V('B'), quality_source_signal: Q('wood') },
        { operation: 'quality-transfer', quality_destination_signal: EACH, quality_source_static: 'epic' },
        { operation: 'quality-transfer', quality_destination_signal: EACH, quality_source_signal: Q('steel-plate') }
      ],
      MIXED
    )
  },
  {
    name: 'other selector modes with quality inputs',
    build: selectorBank(
      [
        { operation: 'stack-size' },
        { operation: 'rocket-capacity' },
        { operation: 'count', count_signal: V('C') },
        ...[0, 1, 2, 3, 4, 5, 6].map((index_constant) => ({ operation: 'select' as const, index_constant }))
      ],
      MIXED
    )
  },
  {
    name: 'arithmetic and decider with quality signals',
    build: () =>
      world((b) => {
        const c = b.constant(0, 0, MIXED);
        const probe = (x: number, y: number) => {
          const lamp = b.lamp(x, y);
          lamp.circuitEnableDisable = false;
          return lamp;
        };
        const double = b.arithmetic(2, 0, { first_signal: EACH, operation: '*', second_constant: 2, output_signal: EACH });
        const sum = b.arithmetic(2, 2, { first_signal: EACH, operation: '+', second_constant: 0, output_signal: Q('signal-S', 'rare', 'virtual') });
        const one = b.arithmetic(2, 4, { first_signal: Q('iron-plate', 'rare'), operation: '+', second_signal: Q('iron-plate'), output_signal: Q('wood', 'epic') });
        const each = b.decider(6, 0, { conditions: [{ first_signal: EACH, comparator: '>', constant: 5 }], outputs: [{ signal: EACH, copy_count_from_input: true }] });
        const pick = b.decider(6, 2, {
          conditions: [{ first_signal: Q('iron-plate', 'legendary'), comparator: '>', constant: 0 }],
          outputs: [{ signal: Q('coal', 'epic'), copy_count_from_input: false, constant: 1 }, { signal: Q('iron-plate', 'rare'), copy_count_from_input: true }]
        });
        const any = b.decider(6, 4, { conditions: [{ first_signal: ANYTHING, comparator: '>', constant: 50 }], outputs: [{ signal: ANYTHING, copy_count_from_input: true }] });
        for (const [i, comb] of [double, sum, one, each, pick, any].entries()) {
          b.wire('red', c, comb, 'io', 'input').wire('red', comb, probe(comb.position.x < 5 ? 4 : 8, (i % 3) * 2));
        }
      })
  },
  {
    name: 'what "Anything" outputs',
    build: () =>
      world((b) => {
        const c = b.constant(0, 0, [[I('coal'), -8], [I('iron-plate'), 70], [I('steel-plate'), 90], [V('A'), 100]]);
        const one = { copy_count_from_input: false, constant: 1 };
        const variants: DeciderParameters[] = [
          { conditions: [{ first_signal: ANYTHING, comparator: '>', constant: 50 }], outputs: [{ signal: ANYTHING, copy_count_from_input: true }] },
          { conditions: [{ first_signal: ANYTHING, comparator: '>', constant: 95 }], outputs: [{ signal: ANYTHING, ...one }] },
          { conditions: [{ first_signal: EACH, comparator: '>', constant: 85 }], outputs: [{ signal: ANYTHING, copy_count_from_input: true }] },
          { conditions: [{ first_signal: V('A'), comparator: '>', constant: 0 }], outputs: [{ signal: ANYTHING, copy_count_from_input: true }] },
          { conditions: [{ first_signal: ANYTHING, comparator: '>', constant: 500 }], outputs: [{ signal: ANYTHING, copy_count_from_input: true }] }
        ];
        variants.forEach((params, i) => {
          const d = b.decider(2, i * 2, params);
          const lamp = b.lamp(6, i * 2);
          lamp.circuitEnableDisable = false;
          b.wire('red', c, d, 'io', 'input').wire('red', d, lamp);
        });
      })
  },
  {
    name: 'order of signal types',
    build: selectorBank(
      Array.from({ length: 15 }, (_, index_constant) => ({ operation: 'select' as const, index_constant })),
      (
        [
          ['item', 'copper-plate'], ['item', 'iron-plate'], ['item', 'tungsten-ore'], ['fluid', 'water'], ['fluid', 'lava'], ['virtual', 'signal-A'],
          ['recipe', 'iron-gear-wheel'], ['entity', 'iron-chest'], ['space-location', 'vulcanus'], ['space-location', 'nauvis'], ['quality', 'rare'],
          ['quality', 'normal'], ['asteroid-chunk', 'oxide-asteroid-chunk'], ['asteroid-chunk', 'metallic-asteroid-chunk']
        ] as const
      ).map(([type, name]): [SignalID, number] => [{ type, name }, 7]).concat([[Q('iron-plate', 'epic'), 7]])
    )
  }
].map((c) => ({ ...c, group: 'quality and Space Age', ticks: 5, needsQuality: true }));

/**
 * Every entity with an enable condition that can stand on plain ground, wired to a value that
 * climbs past the threshold. (Drills, pumps on water and platform machines need special ground.)
 */
const enableConditions: GameCircuit = {
  group: 'game data',
  name: 'enable conditions of every placeable entity',
  ticks: 12,
  build: () =>
    world((b) => {
      const names = ENTITY_CATALOG.filter((e) => ['enable', 'switch'].includes(enableBehavior(e.name)?.kind ?? '') && !NEEDS_SPECIAL_GROUND.test(e.name)).map((e) => e.name);
      const one = b.constant(0, 0, [[V('T'), 1]]);
      const clock = b.decider(2, 0, { conditions: [{ first_signal: V('T'), comparator: '<', constant: 100 }], outputs: [{ signal: V('T'), copy_count_from_input: true }] });
      b.wire('green', one, clock, 'io', 'input').wire('red', clock, clock, 'output', 'input');
      // poles spread the value so that no wire is longer than the game allows
      let x = 6;
      let pole: BaseEntity = clock;
      names.forEach((name, i) => {
        if (i % 2 === 0) {
          const next = b.pole(x, 0);
          b.wire('red', pole, next);
          pole = next;
          x += 1;
        }
        const f = footprintFor(name, 0);
        const g = b.generic(x, i % 2 === 0 ? 1 : -f.h, name, {
          setup: (e) => {
            e.useCondition = true;
            e.condition = { first_signal: V('T'), comparator: '>', constant: 4 };
          }
        });
        b.wire('red', pole, g);
        if (i % 2 === 1) x += Math.max(f.w, footprintFor(names[i - 1], 0).w);
      });
    })
};

// (train stops snap to the rail grid; the in-game tests cover them)
const NEEDS_SPECIAL_GROUND = /drill|pumpjack|offshore-pump|crusher|agricultural-tower|train-stop/;

// ---- Factorio 2.1 --------------------------------------------------------------------------------

const INPUTS: [SignalID, number][] = [[V('A'), 10], [V('B'), 3], [V('C'), 20], [I('iron-plate'), 7]];

/** One source feeding a grid of combinators, each with a probe lamp. */
function deciderBank(variants: DeciderParameters[], inputs = INPUTS) {
  return () =>
    world((b) => {
      let previous: BaseEntity = b.constant(0, 0, inputs);
      variants.forEach((params, i) => {
        const x = 2 + (i % 5) * 4;
        const y = 2 + Math.floor(i / 5) * 3;
        const d = b.decider(x, y, params, { dir: 8 });
        const lamp = b.lamp(x + 1, y + 1);
        lamp.circuitEnableDisable = false;
        const from = i > 0 && i % 5 === 0 ? b.world.getEntity(d.id - 10)! : previous;
        b.wire('red', from, d, from.isCombinator ? 'input' : 'io', 'input').wire('red', d, lamp);
        previous = d;
      });
    });
}

const copy = (signal: SignalID) => ({ signal, copy_count_from_input: true });
const one = (signal: SignalID) => ({ signal, copy_count_from_input: false, constant: 1 });
const when = (signal: SignalID, comparator: Comparator, constant: number, outputs: DeciderOutput[], else_outputs: DeciderOutput[]): DeciderParameters => ({
  conditions: [{ first_signal: signal, comparator, constant }],
  outputs,
  else_outputs
});

const version21: GameCircuit[] = (
  [
    {
      name: 'decider else outputs',
      build: deciderBank([
        when(V('A'), '>', 5, [one(V('Y'))], [one(V('N'))]),
        when(V('A'), '<', 5, [one(V('Y'))], [one(V('N'))]),
        when(V('A'), '<', 5, [copy(V('A'))], [copy(V('C')), one(V('N')), copy(V('Z'))]),
        when(V('A'), '<', 5, [], [copy(EVERYTHING)]),
        when(V('A'), '<', 5, [], [copy(ANYTHING)]),
        when(V('A'), '<', 5, [], [one(EVERYTHING)]),
        when(ANYTHING, '>', 15, [copy(ANYTHING)], [one(V('N'))]),
        when(EVERYTHING, '>', 5, [copy(EVERYTHING)], [copy(V('A'))]),
        { conditions: [], outputs: [one(V('Y'))], else_outputs: [one(V('N'))] }
      ])
    },
    {
      name: 'decider else outputs with Each',
      build: deciderBank([
        when(EACH, '>', 5, [copy(EACH)], [copy(EACH)]),
        when(EACH, '>', 5, [copy(EACH)], [one(EACH)]),
        when(EACH, '>', 5, [one(V('Y'))], [one(V('N'))]),
        when(EACH, '>', 5, [copy(V('Y'))], [copy(V('N'))]),
        when(EACH, '>', 5, [copy(EACH)], [copy(ANYTHING)]),
        when(EACH, '>', 5, [copy(ANYTHING)], [copy(EACH)]),
        when(EACH, '>', 5, [], [copy(EACH)]),
        when(EACH, '>', 500, [copy(EACH)], [copy(V('S'))]),
        when(EACH, '>', 5, [copy(V('S'))], [copy(EACH)])
      ])
    },
    {
      name: 'selector index comparator',
      build: selectorBank(
        [
          ...(['=', '≠', '<', '≤', '>', '≥'] as const).flatMap((index_comparator) =>
            [true, false].map((select_max) => ({ operation: 'select' as const, index_comparator, index_constant: 2, select_max }))
          ),
          { operation: 'select', index_comparator: '<', index_constant: 0 },
          { operation: 'select', index_comparator: '>', index_constant: -1 },
          { operation: 'select', index_comparator: '<', index_signal: V('B') },
          { operation: 'select', index_signal: V('B') },
          { operation: 'select', index_signal: V('Z'), index_constant: 1 }
        ],
        [...INPUTS, [V('D'), 3]]
      )
    },
    {
      name: 'selector with a single input, or only the index',
      build: selectorBank(
        [
          { operation: 'select' },
          { operation: 'select', index_constant: 5 },
          { operation: 'select', index_comparator: '>', index_constant: 0 },
          { operation: 'select', index_signal: V('I') },
          { operation: 'select', index_signal: V('I'), index_comparator: '≤' },
          { operation: 'select', index_signal: V('A') }
        ],
        [[V('A'), 10], [V('I'), 1]]
      )
    },
    {
      name: 'wire selection: lamps and conditions',
      ticks: 5,
      build: () =>
        world((b) => {
          const red = b.constant(0, 0, [[V('A'), 10], [V('red'), 1]]);
          const green = b.constant(0, 2, [[V('B'), 5], [V('blue'), 1]]);
          const selections = [undefined, { red: false, green: true }, { red: true, green: false }, { red: false, green: false }];
          let previous: [BaseEntity, BaseEntity] = [red, green];
          selections.forEach((inputNetworks, i) => {
            const lamp = b.lamp(2 + i, 1, { first_signal: V('B'), comparator: '>', constant: 0 }, { colors: true });
            const belt = b.generic(2 + i, 3, 'transport-belt', {
              setup: (g) => {
                g.useCondition = true;
                g.condition = { first_signal: V('B'), comparator: '>', constant: 0 };
                g.inputNetworks = inputNetworks;
              }
            });
            lamp.inputNetworks = inputNetworks;
            b.wire('red', previous[0], lamp).wire('green', previous[1], lamp).wire('red', lamp, belt).wire('green', lamp, belt);
            previous = [lamp, lamp];
          });
        })
    },
    {
      name: 'wire selection: chest contents',
      ticks: 5,
      build: () =>
        world((b) => {
          [undefined, { red: false, green: true }, { red: true, green: false }, { red: false, green: false }].forEach((outputNetworks, i) => {
            for (const [row, name] of ['steel-chest', 'requester-chest'].entries()) {
              const chest = b.chest(i * 3, row * 4, [[I('coal'), 3]]);
              chest.name = name;
              chest.outputNetworks = outputNetworks;
              chest.commitOutputs();
              const left = b.pole(i * 3, row * 4 + 2);
              const right = b.pole(i * 3 + 1, row * 4 + 2);
              b.wire('red', chest, left).wire('green', chest, right);
            }
          });
        })
    },
    {
      name: 'requester chest: contents not sent, requests set by the circuit',
      ticks: 5,
      build: () =>
        world((b) => {
          for (const [row, control] of [{ read_contents: false, set_requests: true }, { set_requests: true }, { read_contents: false }].entries()) {
            const orders = b.constant(0, row * 4, [[I('coal'), 8], [I('copper-plate'), -5]]);
            const chest = b.chest(3, row * 4, [[I('iron-plate'), 7]]);
            chest.name = 'requester-chest';
            chest.raw.control_behavior = control;
            chest.commitOutputs();
            const lamp = b.lamp(6, row * 4, { first_signal: I('iron-plate'), comparator: '>', constant: 0 });
            b.wire('red', orders, chest).wire('red', chest, lamp);
          }
        })
    },
    {
      name: 'inserters: chest to chest',
      // the game's fast swings are a fraction of a tick shorter than 24, which shows after about 100 ticks
      ticks: 100,
      build: () =>
        world((b) => {
          ['inserter', 'fast-inserter', 'long-handed-inserter', 'bulk-inserter', 'stack-inserter', 'fast-inserter'].forEach((name, i) => {
            const long = name === 'long-handed-inserter';
            // the last slot goes first: iron, then coal; the last one the other way round
            const source = b.chest(i * 3, 0, i === 5 ? [[I('iron-plate'), 20], [I('coal'), 3]] : [[I('coal'), 20], [I('iron-plate'), 3]]);
            b.generic(i * 3, long ? 2 : 1, name);
            const target = b.chest(i * 3, long ? 4 : 2, []);
            b.wire('red', source, b.pole(i * 3 + 1, 0)).wire('green', target, b.pole(i * 3 + 1, long ? 4 : 2));
          });
        })
    },
    {
      name: 'inserters: chains in every direction, shared and nearly full chests',
      // basic and long-handed swings are whole ticks, so the game and the simulator agree for long
      ticks: 400,
      build: () =>
        world((b) => {
          // a chain source → inserter → chest → inserter → chest laid out along where items go
          const along: [number, number][] = [[0, 1], [-1, 0], [0, -1], [1, 0]];
          along.forEach(([dx, dy], i) => {
            const [ox, oy] = [10 + i * 12 - dx * 2, 10 - dy * 2];
            // items go along (dx, dy), so the inserters face back, at their pickup side
            const dir = dx === 1 ? 12 : dx === -1 ? 4 : dy === 1 ? 0 : 8;
            const name = i % 2 ? 'long-handed-inserter' : 'inserter';
            const step = i % 2 ? 2 : 1;
            const chests = [0, 2, 4].map((k) => b.chest(ox + dx * k * step, oy + dy * k * step, k === 0 ? [[I('iron-plate'), 30], [I('copper-plate'), 5]] : []));
            [1, 3].forEach((k) => b.generic(ox + dx * k * step, oy + dy * k * step, name, { dir }));
            chests.forEach((c, k) => b.wire('red', c, b.pole(ox + dx * k * step + (dy ? 1 : 0), oy + dy * k * step + (dx ? 1 : 0))));
          });
          // two inserters fill one chest from opposite sides, a third empties it
          const left = b.chest(0, 30, [[I('coal'), 40]]);
          b.generic(1, 30, 'inserter', { dir: 12 });
          const middle = b.chest(2, 30, []);
          b.generic(3, 30, 'inserter', { dir: 4 });
          const right = b.chest(4, 30, [[I('stone'), 40]]);
          b.generic(2, 31, 'inserter', { dir: 0 });
          const below = b.chest(2, 32, []);
          [left, middle, right, below].forEach((c, k) => b.wire('red', c, b.pole(k * 2, 34)));
          // the same, with the right one built first: the game moves the newest first, so the older one's item lies on top
          const left2 = b.chest(8, 30, [[I('coal'), 40]]);
          const right2 = b.chest(12, 30, [[I('stone'), 40]]);
          b.generic(11, 30, 'inserter', { dir: 4 });
          b.generic(9, 30, 'inserter', { dir: 12 });
          const middle2 = b.chest(10, 30, []);
          b.generic(10, 31, 'inserter', { dir: 0 });
          const below2 = b.chest(10, 32, []);
          [left2, middle2, right2, below2].forEach((c, k) => b.wire('red', c, b.pole(8 + k * 2, 34)));
          // a wooden chest with room for 10 more plates: the hand keeps the rest
          const source = b.chest(20, 30, [[I('iron-plate'), 50]]);
          b.generic(20, 31, 'inserter', { dir: 0 });
          const full = b.chest(20, 32, [...Array.from({ length: 15 }, () => [I('stone'), 50] as [SignalID, number]), [I('iron-plate'), 90]]);
          full.name = 'wooden-chest';
          b.wire('red', source, b.pole(21, 30)).wire('green', full, b.pole(21, 32));
        })
    },
    {
      name: 'wall gate setting, on by default',
      ticks: 0,
      build: () =>
        world((b) => {
          const c = b.constant(0, 0, [[V('A'), 1]]);
          const standard = b.generic(2, 0, 'stone-wall', { setup: (g) => (g.condition = { first_signal: V('A'), comparator: '>', constant: 0 }) });
          const off = b.generic(3, 0, 'stone-wall', { setup: (g) => (g.useCondition = false) });
          b.wire('red', c, standard).wire('red', standard, off);
        })
    },
    {
      name: 'wire selection is kept by every entity that offers it',
      ticks: 0,
      build: () =>
        world((b) => {
          let x = 0;
          for (const entry of ENTITY_CATALOG) {
            const select = wireSelection(entry.name);
            if ((!select.input && !select.output) || NEEDS_SPECIAL_GROUND_21.test(entry.name)) continue;
            const f = footprintFor(entry.name, 0);
            // rail-bound entities and landing pads sit on an even grid
            if (/train-stop|rail|landing-pad/.test(entry.name)) x += x % 2;
            const e = createEntity(entry.name, b.world.getNextEntityId(), { x: x + f.w / 2, y: f.h / 2 }, 0);
            if (select.input) e.inputNetworks = { red: false, green: true };
            if (select.output) e.outputNetworks = { red: true, green: false };
            b.world.addEntity(e);
            x += f.w + 1;
          }
        })
    }
  ] as Omit<GameCircuit, 'group' | 'ticks'>[]
).map((c) => ({ ticks: 6, ...c, group: 'Factorio 2.1' }));

const NEEDS_SPECIAL_GROUND_21 = /drill|pumpjack|offshore-pump|crusher|asteroid-collector|space-platform-hub|silo/;

export const GAME_CIRCUITS: GameCircuit[] = [...inGame, ...examples, ...challenges, ...targeted, enableConditions, ...quality, ...version21];
