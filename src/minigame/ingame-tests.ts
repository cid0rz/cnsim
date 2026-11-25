import { SimulationWorld } from '../core/engine/simulation-world.js';
import { SmallLamp } from '../core/entities/small-lamp.js';
import { GenericEntity } from '../core/entities/passive.js';
import { createEntity } from '../core/entities/factory.js';
import { ENTITY_CATALOG, isWireable } from '../core/entity-catalog.js';
import { footprintFor } from '../core/geometry.js';
import { BaseEntity } from '../core/entities/base-entity.js';
import { SignalID, SignalMap, parseSignalKey, signalMapEntries } from '../core/types/signal.js';
import { signalDisplay } from '../core/types/signal-catalog.js';
import { Builder, V, I } from './builder.js';
import { EXAMPLES } from './examples.js';

/**
 * Blueprints to paste into the real game and compare with what the simulator predicts.
 * `npm run ingame-tests` writes them (plus a checklist with the simulator's expected values)
 * to ingame-tests/. The expectations are computed by the engine, so the checklist can never
 * drift from the code.
 */
export interface IngameTest {
  id: string;
  title: string;
  /** Needs the Space Age expansion (quality). */
  requiresSpaceAge?: boolean;
  /** What this verifies and why it is unverified. */
  purpose: string;
  /** How to look at the result in the game. */
  howTo: string[];
  build: (b: Builder) => { probes: Record<string, number> } | void;
  /** Ticks to simulate before reading the expectations. */
  ticks: number;
  /** Extra expectation lines computed from the simulated world. */
  expect: (w: SimulationWorld, probes: Record<string, number>) => string[];
}

export function describeSignals(m: SignalMap): string[] {
  const rows = signalMapEntries(m).map((e) => {
    const d = signalDisplay(e.signal);
    return `${d.label} = ${e.count}`;
  });
  return rows.length ? rows : ['(nothing)'];
}

/** A lamp used as a measuring point: open it in the game to read the circuit network signals. */
function probe(b: Builder, x: number, y: number): number {
  const lamp = b.lamp(x, y, undefined, {});
  lamp.circuitEnableDisable = false;
  return lamp.id;
}

const probeLines = (w: SimulationWorld, probes: Record<string, number>) =>
  Object.entries(probes).flatMap(([label, id]) => ['', `**${label}**`, ...describeSignals(w.getEntityInput(id)).map((l) => `- ${l}`)]);

const q = (name: string, quality?: string): SignalID => ({ type: 'item', name, quality });

// ---------------------------------------------------------------------------------------------

export const INGAME_TESTS: IngameTest[] = [
  {
    id: '01-selector-rocket-capacity',
    title: 'Selector: rocket capacity',
    purpose: 'Item weights behind `rocket-capacity`. Rocket fuel (10 kg) is exact; the others use my approximation for crafted items, so mismatches tell me which weights to fix.',
    howTo: ['Paste, place anywhere (no power needed).', 'Open the lamp on the right of the selector (E) and read the red network signals.', 'Open the selector once to confirm the mode shows "Rocket capacity".'],
    ticks: 3,
    build: (b) => {
      const c = b.constant(0, 0, [[I('rocket-fuel'), 1], [I('iron-plate'), 1], [I('copper-plate'), 1], [I('steel-plate'), 1], [I('plastic-bar'), 1], [I('iron-ore'), 1], [I('coal'), 1], [I('copper-cable'), 1], [I('electronic-circuit'), 1], [I('firearm-magazine'), 1]]);
      const s = b.selector(3, 0, { operation: 'rocket-capacity' });
      const p = probe(b, 6, 0);
      b.wire('red', c, s, 'io', 'input').wire('red', s, b.world.getEntity(p)!, 'output', 'io');
      return { probes: { 'Selector output': p } };
    },
    expect: (w, p) => probeLines(w, p)
  },
  {
    id: '02-selector-select-count-stack',
    title: 'Selector: select / count / stack size and tie-breaks',
    purpose: 'Sort order for equal values, the 0-based index, ascending mode, an index taken from a signal (is the index signal itself part of the sorted list?), count and stack-size.',
    howTo: [
      'Open each probe lamp and read the signals. Probes are in one column, top to bottom as listed below.',
      'The input has two signals with the same value (Copper plate and Coal = 900): note which one the game ranks first.',
      'Probe 3 reads its index (2) from a signal on a separate green wire: check whether the game counts that Signal I as an input when sorting.'
    ],
    ticks: 3,
    build: (b) => {
      const c = b.constant(0, 6, [[I('iron-plate'), 300], [I('copper-plate'), 900], [I('coal'), 900], [I('steel-plate'), 150], [V('A'), -5]]);
      const idx = b.constant(0, 9, [[V('I'), 2]], { name: 'index' });
      const probes: Record<string, number> = {};
      const mk = (n: number, label: string, params: any, withIndex = false) => {
        const y = n * 3;
        const s = b.selector(3, y, params);
        const p = probe(b, 7, y);
        b.wire('red', c, s, 'io', 'input').wire('red', s, b.world.getEntity(p)!, 'output', 'io');
        if (withIndex) b.wire('green', idx, s, 'io', 'input');
        probes[`${n + 1}. ${label}`] = p;
      };
      mk(0, 'select, descending, index 0', { operation: 'select', select_max: true, index_constant: 0 });
      mk(1, 'select, ascending, index 1', { operation: 'select', select_max: false, index_constant: 1 });
      mk(2, 'select, descending, index from signal I (=2)', { operation: 'select', select_max: true, index_signal: V('I') }, true);
      mk(3, 'count inputs → Signal C', { operation: 'count', count_signal: V('C') });
      mk(4, 'stack size', { operation: 'stack-size' });
      return { probes };
    },
    expect: (w, p) => probeLines(w, p)
  },
  {
    id: '03-selector-time',
    title: 'Selector: time',
    purpose: 'Field names of the `time` mode in a 2.0 blueprint (unverified) and what it outputs.',
    howTo: ['After pasting, open the selector: it should show mode "Time" with three signals set (T, D, L) and a day length of 1000.', 'Open the probe lamp: L must be 1000, T grows every tick, D = T mod 1000 (the game tick is not zero-based like the simulator, so only compare the relations).', 'If the mode shows something else or the signals are empty, tell me what the game exported for a selector in Time mode (copy it and paste the string to me).'],
    ticks: 1234,
    build: (b) => {
      const s = b.selector(0, 0, { operation: 'time', time_game_tick_signal: V('T'), time_day_tick_signal: V('D'), time_day_length_signal: V('L'), day_length: 1000 });
      const p = probe(b, 3, 0);
      b.wire('red', s, b.world.getEntity(p)!, 'output', 'io');
      return { probes: { 'Selector output': p } };
    },
    expect: (w, p) => ['Simulator after 1234 ticks (starts at 0):', ...probeLines(w, p)]
  },
  {
    id: '04-selector-quality',
    title: 'Selector: quality filter and quality transfer',
    requiresSpaceAge: true,
    purpose: 'Quality modes (Space Age): comparator semantics, static / signal source of quality transfer, blueprint field names.',
    howTo: ['Needs Space Age with quality enabled. Skip otherwise.', 'Probe 1 = quality filter "≥ Rare" on Iron plate in 5 qualities.', 'Probe 2 = transfer Signal A to quality Epic. Probe 3 = transfer Signal A to the highest quality of Iron plate found on the input.', 'If a selector opens in another mode or with empty settings, tell me what you see.'],
    ticks: 3,
    build: (b) => {
      const c = b.constant(0, 4, [[q('iron-plate'), 10], [q('iron-plate', 'uncommon'), 20], [q('iron-plate', 'rare'), 30], [q('iron-plate', 'epic'), 40], [q('iron-plate', 'legendary'), 50], [V('A'), 7]]);
      const probes: Record<string, number> = {};
      const mk = (n: number, label: string, params: any) => {
        const y = n * 3;
        const s = b.selector(3, y, params);
        const p = probe(b, 7, y);
        b.wire('red', c, s, 'io', 'input').wire('red', s, b.world.getEntity(p)!, 'output', 'io');
        probes[`${n + 1}. ${label}`] = p;
      };
      mk(0, 'quality filter ≥ rare', { operation: 'quality-filter', quality_filter: { quality: 'rare', comparator: '≥' } });
      mk(1, 'quality transfer: Signal A → epic', { operation: 'quality-transfer', quality_destination_signal: V('A'), quality_source_static: 'epic' });
      mk(2, 'quality transfer: Signal A ← quality of Iron plate', { operation: 'quality-transfer', quality_destination_signal: V('A'), quality_source_signal: I('iron-plate') });
      return { probes };
    },
    expect: (w, p) => probeLines(w, p)
  },
  {
    id: '05-decider-logic',
    title: 'Decider: OR of AND groups, wire selection, Each / Everything',
    purpose: 'Condition grouping (OR of AND-groups), the output `networks` field (which input wire the count is copied from), and wildcard conditions.',
    howTo: ['Four probes, top to bottom.', 'Red constant: A=5, B=10, D=1. Green constant: A=3, C=7.'],
    ticks: 3,
    build: (b) => {
      const red = b.constant(0, 4, [[V('A'), 5], [V('B'), 10], [V('D'), 1]], { name: 'red' });
      const green = b.constant(0, 7, [[V('A'), 3], [V('C'), 7]], { name: 'green' });
      const probes: Record<string, number> = {};
      const mk = (n: number, label: string, params: any) => {
        const y = n * 3;
        const d = b.decider(3, y, params);
        const p = probe(b, 7, y);
        b.wire('red', red, d, 'io', 'input').wire('green', green, d, 'io', 'input').wire('red', d, b.world.getEntity(p)!, 'output', 'io');
        probes[`${n + 1}. ${label}`] = p;
      };
      mk(0, '(A>4 AND B>5) OR C>100 → Z=1', {
        conditions: [
          { first_signal: V('A'), comparator: '>', constant: 4 },
          { first_signal: V('B'), comparator: '>', constant: 5, compare_type: 'and' },
          { first_signal: V('C'), comparator: '>', constant: 100, compare_type: 'or' }
        ],
        outputs: [{ signal: V('Z'), copy_count_from_input: false, constant: 1 }]
      });
      mk(1, 'A>0 → copy A from the RED wire only', {
        conditions: [{ first_signal: V('A'), comparator: '>', constant: 0 }],
        outputs: [{ signal: V('A'), copy_count_from_input: true, networks: { red: true, green: false } }]
      });
      mk(2, 'Each > 4 → copy Each (A is 8 = 5+3)', {
        conditions: [{ first_signal: { type: 'virtual', name: 'signal-each' }, comparator: '>', constant: 4 }],
        outputs: [{ signal: { type: 'virtual', name: 'signal-each' }, copy_count_from_input: true }]
      });
      mk(3, 'Everything > 2 → X=1 (D=1 breaks it, so nothing)', {
        conditions: [{ first_signal: { type: 'virtual', name: 'signal-everything' }, comparator: '>', constant: 2 }],
        outputs: [{ signal: V('X'), copy_count_from_input: false, constant: 1 }]
      });
      return { probes };
    },
    expect: (w, p) => probeLines(w, p)
  },
  {
    id: '06-arithmetic-edge-cases',
    title: 'Arithmetic: 32-bit overflow and operators',
    purpose: 'Integer behaviour: wraparound, division / modulo of negatives, shifts, bitwise operators, exponent.',
    howTo: ['One probe holds all results as Signal 1..9.', 'Compare each value with the expectation below.'],
    ticks: 3,
    build: (b) => {
      const c = b.constant(0, 4, [[V('A'), 2147483647], [V('B'), 1], [V('C'), -7], [V('D'), 3], [V('E'), 6]]);
      const p = probe(b, 8, 4);
      const ops: [string, SignalID, string, SignalID | number, string][] = [
        ['A+B (overflow)', V('A'), '+', V('B'), '1'],
        ['C/2 (round toward zero)', V('C'), '/', 2, '2'],
        ['C%D (sign of the dividend)', V('C'), '%', V('D'), '3'],
        ['B<<31', V('B'), '<<', 31, '4'],
        ['C>>1 (arithmetic shift)', V('C'), '>>', 1, '5'],
        ['E AND D', V('E'), 'AND', V('D'), '6'],
        ['E XOR D', V('E'), 'XOR', V('D'), '7'],
        ['D^3', V('D'), '^', 3, '8'],
        ['A*2 (overflow)', V('A'), '*', 2, '9']
      ];
      ops.forEach(([, a, op, rhs, out], i) => {
        const y = i;
        const arith = b.arithmetic(4, y, {
          first_signal: a,
          operation: op as any,
          ...(typeof rhs === 'number' ? { second_constant: rhs } : { second_signal: rhs }),
          output_signal: V(out)
        });
        b.wire('red', c, arith, 'io', 'input').wire('red', arith, b.world.getEntity(p)!, 'output', 'io');
      });
      return { probes: { 'All results': p } };
    },
    expect: (w, p) => [
      'Signal 1 = A+B, 2 = C/2, 3 = C%D, 4 = B<<31, 5 = C>>1, 6 = E AND D, 7 = E XOR D, 8 = D^3, 9 = A*2',
      ...probeLines(w, p)
    ]
  },
  {
    id: '07-lamp-colors',
    title: 'Lamp: colour modes',
    purpose: 'Blueprint layout of `color_mode` and the colour signals (unverified), and the colours themselves.',
    howTo: ['Place near each other and look at the three lamps (power them with a pole, or just check the colour in their GUI).', 'Expected: left = red-ish (colour mapping), middle = orange (components R255 G128 B0), right = blue-grey (packed RGB 0x336699).', 'Open each lamp: "Use colors" must be on with the right mode. If a mode is wrong tell me which.'],
    ticks: 3,
    build: (b) => {
      const map = b.constant(0, 0, [[V('red'), 1]]);
      const rgb = b.constant(0, 3, [[V('red'), 255], [V('green'), 128], [V('blue'), 0]]);
      const packed = b.constant(0, 6, [[V('white'), 0x336699]]);
      const l1 = b.lamp(4, 0, undefined, { colors: true });
      l1.circuitEnableDisable = false;
      const l2 = b.lamp(4, 3, undefined, { colors: true });
      l2.circuitEnableDisable = false;
      l2.colorMode = 'components';
      const l3 = b.lamp(4, 6, undefined, { colors: true });
      l3.circuitEnableDisable = false;
      l3.colorMode = 'packed_rgb';
      b.wire('red', map, l1).wire('red', rgb, l2).wire('red', packed, l3);
      return { probes: { 'colour mapping': l1.id, components: l2.id, packed: l3.id } };
    },
    expect: (w, p) => Object.entries(p).map(([k, id]) => `${k}: ${(w.getEntity(id) as SmallLamp).activeColor}`)
  },
  {
    id: '08-display-panel',
    title: 'Display panel: messages with conditions',
    purpose: 'Blueprint layout of display-panel messages (text, icon, condition).',
    howTo: ['Place a pole next to it for power if you want to see the text.', 'Open the panel: two messages. With the constant combinator ON the first applies ("Hello" with the iron plate icon). Turn the constant off (open it, switch) and the panel should switch to "Bye".'],
    ticks: 3,
    build: (b) => {
      const c = b.constant(0, 0, [[V('A'), 1]]);
      const d = b.display(3, 0);
      d.messages = [
        { text: 'Hello', icon: I('iron-plate'), condition: { first_signal: V('A'), comparator: '>', constant: 0 } },
        { text: 'Bye', icon: I('copper-plate'), condition: { first_signal: V('A'), comparator: '=', constant: 0 } }
      ];
      b.wire('red', c, d);
      return { probes: {} };
    },
    expect: (w) => [`Simulator shows: ${[...w.entities.values()].filter((e) => e.kind === 'display').map((e: any) => e.shownText).join(', ')}`]
  },
  {
    id: '09-radar-channel',
    title: 'Radar: shared wireless channel',
    purpose: 'In 2.0 all radars on a surface share one red and one green channel.',
    howTo: ['Place both radars (3×3) a few tiles apart; no power needed for the circuit network view.', 'Open the probe lamp next to radar 2: it should show Signal A = 5 and Signal B = 9 even though no wire joins the radars.', 'Then connect the constant combinator to radar 1 with a RED wire only and check the probe again.'],
    ticks: 3,
    build: (b) => {
      const c = b.constant(0, 0, [[V('A'), 5]]);
      const g = b.constant(0, 2, [[V('B'), 9]]);
      const r1 = b.radar(3, 0);
      const r2 = b.radar(10, 0);
      const p = probe(b, 14, 1);
      b.wire('red', c, r1).wire('green', g, r1).wire('red', r2, b.world.getEntity(p)!).wire('green', r2, b.world.getEntity(p)!);
      return { probes: { 'Probe next to radar 2': p } };
    },
    expect: (w, p) => probeLines(w, p)
  },
  {
    id: '10-placeholder-settings',
    title: 'Circuit settings of inserter, train stop, rail signal, gate, power switch',
    purpose: 'Blueprint control_behavior fields used for the new "circuit side" of placeholder entities: enable / close / open flags, train limit and priority signals, inserter stack size.',
    howTo: [
      'Paste and open each entity\'s GUI (they do not need to be powered or on rails for ghosts to show settings; use cheat mode / build them in the editor if the GUI will not open).',
      'Train stop: enable condition "Signal A > 4", Set train limit = signal L, Set priority = signal P, station name "Test".',
      'Inserter: enable condition "Signal A > 4", Set stack size = signal S.',
      'Rail signal: close when "Signal A > 4". Gate: open when "Signal A > 4". Power switch: condition "Signal A > 4".',
      'Wires: all red, from the constant combinator (A=9, L=3, P=2, S=4). Count of wires in the blueprint: 5.'
    ],
    ticks: 3,
    build: (b) => {
      const c = b.constant(6, 4, [[V('A'), 9], [V('L'), 3], [V('P'), 2], [V('S'), 4]]);
      const cond = { first_signal: V('A'), comparator: '>' as const, constant: 4 };
      const stop = b.generic(2, 0, 'train-stop', { dir: 0, setup: (g) => { g.useCondition = true; g.condition = { ...cond }; g.controlFlags.trains_limit_signal = true; g.controlSignals.trains_limit_signal = V('L'); g.controlFlags.priority_signal = true; g.controlSignals.priority_signal = V('P'); g.raw = { station: 'Test' }; } });
      const ins = b.generic(9, 0, 'inserter', { dir: 4, setup: (g) => { g.useCondition = true; g.condition = { ...cond }; g.controlFlags.stack_control_input_signal = true; g.controlSignals.stack_control_input_signal = V('S'); } });
      const sig = b.generic(9, 3, 'rail-signal', { setup: (g) => { g.useCondition = true; g.condition = { ...cond }; } });
      const gate = b.generic(9, 6, 'gate', { setup: (g) => { g.useCondition = true; g.condition = { ...cond }; } });
      const sw = b.generic(2, 4, 'power-switch', { setup: (g) => { g.useCondition = true; g.condition = { ...cond }; } });
      for (const e of [stop, ins, sig, gate, sw]) b.wire('red', c, e);
      return { probes: {} };
    },
    expect: (w) =>
      [...w.entities.values()]
        .filter((e): e is GenericEntity => e instanceof GenericEntity)
        .map((e) => `${e.name}: condition ${e.conditionMet ? 'true' : 'false'}${Object.keys(e.controlValues).length ? ', controls ' + JSON.stringify(e.controlValues) : ''}`)
  },
  {
    id: '11-footprints-north',
    title: 'Footprint check, all entities facing north (placement validity)',
    purpose: 'Entity sizes used by the simulator. The blueprint packs every entity edge to edge with NO gaps, using my sizes. If a size is wrong the game shows overlapping red ghosts.',
    howTo: ['Hold the blueprint and hover it over empty ground: nothing should be red because of overlaps with each other (water, resources or missing power make some entities red for other reasons, e.g. offshore pump, pumpjack, mining drills).', 'Tell me every entity that overlaps its neighbour or looks the wrong size.', 'Also check that red wires connect neighbouring entities (wire count printed below).'],
    ticks: 0,
    build: (b) => {
      buildFootprints(b, 0);
      return { probes: {} };
    },
    expect: (w) => footprintExpect(w)
  },
  {
    id: '12-footprints-east-rotated',
    title: 'Footprint check, every rotatable entity facing east',
    purpose: 'Size swap and direction convention for rotated entities (direction 4 = east in 2.0), including inserters, belts, splitters, loaders, pumps, tanks, drills.',
    howTo: ['Same idea as the north test.', 'Check the direction arrows: belts, inserters (drop side), splitters, loaders and underground belts should all face east; the train stop and rail signals should face east too.', 'Report any that are rotated differently (e.g. inserter picks up from the wrong side).'],
    ticks: 0,
    build: (b) => {
      buildFootprints(b, 4);
      return { probes: {} };
    },
    expect: (w) => footprintExpect(w)
  }
];

function buildFootprints(b: Builder, dir: number) {
  const rowWidth = 70;
  let x = 0;
  let y = 0;
  let rowH = 0;
  let prev: BaseEntity | null = null;
  const entries = ENTITY_CATALOG.filter((e) => !e.hidden && (dir === 0 || e.rotatable));
  let lastCategory = '';
  for (const c of entries) {
    const f = footprintFor(c.name, dir);
    const needsEvenGrid = c.name.includes('rail') || c.name.includes('curved');
    if (c.category !== lastCategory || x + f.w > rowWidth) {
      x = 0;
      y += rowH + 2;
      rowH = 0;
      prev = null;
      lastCategory = c.category;
    }
    if (needsEvenGrid) {
      x += x % 2;
      y += y % 2;
    }
    const e = createEntity(c.name, b.world.getNextEntityId(), { x: x + f.w / 2, y: y + f.h / 2 }, dir);
    b.world.addEntity(e);
    if (prev && isWireable(c.name) && isWireable(prev.name)) {
      const dx = e.position.x - prev.position.x, dy = e.position.y - prev.position.y;
      if (Math.hypot(dx, dy) <= 8) b.wire('red', prev, e, prev.isCombinator ? 'output' : 'io', e.isCombinator ? 'input' : 'io');
    }
    if (isWireable(c.name)) prev = e;
    x += f.w;
    rowH = Math.max(rowH, f.h);
  }
}

function footprintExpect(w: SimulationWorld): string[] {
  return [`Entities in the blueprint: ${w.entities.size}`, `Red wires in the blueprint: ${w.getAllWires().length}`];
}

/** Every built-in example as its own blueprint: behaviour is described in the example text. */
export const EXAMPLE_TESTS = EXAMPLES;
