import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { PUZZLE_LEVELS, setupLevel, recordLevel, runLevelTest } from '../src/minigame/puzzle-definitions.js';
import { SOLUTIONS } from '../src/minigame/solutions.js';
import { Builder, V, EACH } from '../src/minigame/builder.js';
import { WireConnectorId as W } from '../src/core/graph/connector.js';
import { createCase, runCase } from '../src/core/engine/test-bench.js';
import {
  buildChallenge, challengeLink, challengeBoard, editableBoard, listChallenges, parseChallenge, putChallenge, receiveChallenge,
  restoreFixtures, runChallenge, setupChallenge, solvedAlready, ChallengeInfo
} from '../src/core/challenge.js';
import { getSignal } from '../src/core/types/signal.js';

/** What every fixture reads or holds, to compare a test with the same one shown on the board. */
function fixtures(w: SimulationWorld): string {
  return Array.from(w.entities.values())
    .filter((e) => e.locked)
    .map((e) => `${e.id}:${JSON.stringify(Object.entries(w.getEntityInput(e.id)).sort())}:${(e as any).isActive ?? ''}`)
    .join('|');
}

describe('stepping a built-in challenge', () => {
  for (const level of PUZZLE_LEVELS) {
    it(`${level.title}: shows on the board what the test saw`, () => {
      const w = new SimulationWorld();
      setupLevel(w, level);
      SOLUTIONS[level.id](new Builder(w));
      w.resetSimulation();
      const before = w.serialize();

      // what the test itself saw at each of its checks
      const seen: string[] = [];
      const check = (level.test as any).bind(level);
      const watched = { ...level, test: (t: any) => { const real = t.check.bind(t); t.check = (ok: boolean, text: string) => { seen.push(fixtures(t.world)); real(ok, text); }; check(t); } };
      const run = recordLevel(w, watched);
      expect(run.report.passed).toBe(true);

      w.startScript({ drive: run.drive });
      const shown: string[] = [];
      for (const entry of run.report.log) {
        w.replayTo(entry.tick);
        shown.push(fixtures(w));
      }
      expect(shown).toEqual(seen);
      // saving meanwhile, and ending the run, leave the fixtures as they were
      expect(w.serialize()).toBe(before);
      w.endScript();
      expect(w.serialize()).toBe(before);
    });
  }

  it('goes back and forth showing the same', () => {
    const level = PUZZLE_LEVELS[1];
    const w = new SimulationWorld();
    setupLevel(w, level);
    SOLUTIONS[level.id](new Builder(w));
    const run = recordLevel(w, level);
    w.startScript({ drive: run.drive });
    w.replayTo(10);
    const at10 = fixtures(w);
    w.replayTo(14);
    while (w.currentTick > 10) w.stepBackward();
    expect(fixtures(w)).toBe(at10);
    w.replayTo(14);
    const at14 = fixtures(w);
    w.startScript({ drive: run.drive });
    w.replayTo(14);
    expect(fixtures(w)).toBe(at14);
  });

  it('keeps the player\'s own stimuli out of the verdict', () => {
    const level = PUZZLE_LEVELS[0];
    const w = new SimulationWorld();
    setupLevel(w, level);
    SOLUTIONS[level.id](new Builder(w));
    const tc = createCase('mine');
    tc.stimuli.push({ id: 's', enabled: true, target: { entityId: 1000, connectorId: 1 }, signals: [{ signal: { type: 'item', name: 'iron-plate' }, count: 7 }], schedule: { from: 0 } });
    w.bench.cases.push(tc);
    w.bench.activeCaseId = tc.id;
    w.touch();
    expect(runLevelTest(w, level).passed).toBe(true);
  });
});

const info: ChallengeInfo = { title: 'Double it', difficulty: 'Beginner', description: 'd', objective: 'Output twice A on the pole.', hints: ['One combinator.', ''] };

/** An author's board: a pole to inject into, one combinator doubling A, a pole to check, and a spare lamp. */
function author() {
  const w = new SimulationWorld();
  const b = new Builder(w);
  const input = b.pole(0, 0, { name: 'Input' });
  const double = b.arithmetic(3, 0, { first_signal: V('A'), operation: '*', second_constant: 2, output_signal: V('A') });
  const output = b.pole(6, 0, { name: 'Output' });
  b.lamp(9, 0);
  b.wire('red', input, double, 'io', 'input').wire('red', double, output, 'output', 'io');
  const tc = createCase('doubles 21');
  tc.duration = 10;
  tc.stimuli.push({ id: 's', enabled: true, target: { entityId: input.id, connectorId: W.CircuitRed }, signals: [{ signal: V('A'), count: 21 }], schedule: { from: 0 } });
  tc.checks.push({ id: 'k', enabled: true, target: { entityId: output.id, connectorId: W.CircuitRed }, mode: 'network', signal: V('A'), comparator: '=', value: 42, from: 5 });
  w.bench.cases.push(tc);
  w.bench.activeCaseId = tc.id;
  w.touch();
  return { w, input, double, output, tc };
}

function memory() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
}

describe('a challenge made from test cases', () => {
  it('carries only the pieces its tests use, unwired and locked', () => {
    const { w, input, output, tc } = author();
    expect(runCase(w, tc.id).passed).toBe(true);
    const def = buildChallenge(w, info, [tc.id]);
    expect(def.fixtures.entities!.map((e: any) => e.entity_number)).toEqual([input.id, output.id]);
    expect(JSON.stringify(def)).not.toContain('arithmetic');
    expect(JSON.stringify(def.fixtures)).not.toContain('wires');
    expect(def.hints).toEqual(['One combinator.']);

    const player = new SimulationWorld();
    setupChallenge(player, def);
    expect([...player.entities.values()].every((e) => e.locked)).toBe(true);
    expect(player.getAllWires()).toHaveLength(0);
    expect(solvedAlready(def)).toBe(false);
    expect(runChallenge(player, def).passed).toBe(false);

    const b = new Builder(player);
    const mine = b.arithmetic(3, 0, { first_signal: V('A'), operation: '+', second_signal: V('A'), output_signal: V('A') });
    b.wire('red', player.getEntity(input.id)!, mine, 'io', 'input').wire('red', mine, player.getEntity(output.id)!, 'output', 'io');
    player.touch();
    expect(runChallenge(player, def).passed).toBe(true);
    // stepping one of its cases shows the same on the board
    player.startScript({ testCase: def.cases[0] });
    player.replayTo(5);
    expect(getSignal(player.getNetworkSignals(output.id, W.CircuitRed), V('A'))).toBe(42);
    player.endScript();
    expect(getSignal(player.getNetworkSignals(input.id, W.CircuitRed), V('A'))).toBe(0);
  });

  it('judges with its own fixtures, whatever the player set them to', () => {
    const w = new SimulationWorld();
    const b = new Builder(w);
    const source = b.constant(0, 0, [[V('A'), 1]]);
    const lamp = b.lamp(4, 0, { first_signal: V('A'), comparator: '>', constant: 5 });
    const tc = createCase('lamp');
    tc.checks.push({ id: 'k', enabled: true, target: { entityId: lamp.id, connectorId: 1 }, mode: 'lamp', comparator: '=', value: 1, from: 5 });
    tc.checks.push({ id: 'k2', enabled: true, target: { entityId: source.id, connectorId: W.CircuitRed }, mode: 'output', signal: V('A'), comparator: '=', value: 1, from: 5 });
    w.bench.cases.push(tc);
    const def = buildChallenge(w, info, [tc.id]);
    const player = new SimulationWorld();
    setupChallenge(player, def);
    (player.getEntity(lamp.id) as any).condition = { first_signal: V('A'), comparator: '≥', constant: 0 };
    player.touch();
    const board = challengeBoard(player, def, def.cases[0]);
    expect((board.getEntity(lamp.id) as any).condition.comparator).toBe('>');
  });

  it('says what stops a challenge from being made', () => {
    const { w, tc, output } = author();
    expect(() => buildChallenge(w, info, [])).toThrow(/at least one/);
    tc.checks[0].enabled = false;
    expect(() => buildChallenge(w, info, [tc.id])).toThrow(/no check/);
    tc.checks[0].enabled = true;
    tc.checks[0].target = { entityId: output.id + 99, connectorId: 1 };
    expect(() => buildChallenge(w, info, [tc.id])).toThrow(/deleted/);
  });

  it('travels as a link or a file, without the solution', () => {
    const { w, tc } = author();
    const def = buildChallenge(w, info, [tc.id]);
    const link = challengeLink('http://localhost:3000/', def);
    expect(parseChallenge(link)).toEqual(def);
    expect(parseChallenge(link.split('#c=')[1])).toEqual(def);
    expect(parseChallenge(JSON.stringify(def, null, 1))).toEqual(def);
    expect(() => parseChallenge('nonsense')).toThrow(/not a challenge/);
    expect(() => parseChallenge(JSON.stringify({ ...def, cases: [{ ...def.cases[0], duration: 'long' }] }))).toThrow(/damaged/);
    expect(parseChallenge(JSON.stringify({ ...def, cases: [{ ...def.cases[0], duration: 1e12 }] })).cases[0].duration).toBe(20000);
  });

  it('is saved with a board being solved, and forgotten when left', () => {
    const { w, tc } = author();
    const def = buildChallenge(w, info, [tc.id]);
    const player = new SimulationWorld();
    setupChallenge(player, def);
    const again = new SimulationWorld();
    again.deserialize(player.serialize());
    expect(again.challengeDef).toEqual(def);
    expect(again.challenge).toBe(def.id);
    again.leaveChallenge();
    expect(again.challengeDef).toBeUndefined();
  });

  it('can be edited again from its fixtures and tests', () => {
    const { w, tc } = author();
    const def = buildChallenge(w, info, [tc.id]);
    const board = new SimulationWorld();
    board.deserialize(editableBoard(def));
    expect([...board.entities.values()].some((e) => e.locked)).toBe(false);
    expect(buildChallenge(board, info, board.bench.cases.map((c) => c.id), def.id)).toEqual(def);
  });

  it('does not write over a challenge of mine when another with its id arrives', () => {
    const { w, tc } = author();
    const def = buildChallenge(w, info, [tc.id]);
    const store = memory();
    putChallenge(store, { def, solution: w.serialize(), updatedAt: 1 });
    expect(receiveChallenge(store, def, 2).id).toBe(def.id);
    const theirs = receiveChallenge(store, { ...def, title: 'Changed' }, 3);
    expect(theirs.id).not.toBe(def.id);
    expect(listChallenges(store).map((c) => c.def.title)).toEqual(['Double it', 'Changed']);
  });
});

describe('the fixtures of a challenge being solved', () => {
  it('are set back only when they were changed, keeping the wires', () => {
    const w = new SimulationWorld();
    const b = new Builder(w);
    const lamp = b.lamp(4, 0, { first_signal: V('A'), comparator: '>', constant: 5 });
    const tc = createCase('lamp');
    tc.checks.push({ id: 'k', enabled: true, target: { entityId: lamp.id, connectorId: 1 }, mode: 'lamp', comparator: '=', value: 1, from: 5 });
    w.bench.cases.push(tc);
    const def = buildChallenge(w, info, [tc.id]);
    const player = new SimulationWorld();
    setupChallenge(player, def);
    const source = new Builder(player).constant(0, 0, [[V('A'), 9]]);
    new Builder(player).wire('red', source, player.getEntity(lamp.id)!, 'io', 'io');
    player.touch();
    expect(restoreFixtures(player, def)).toBe(false);
    (player.getEntity(lamp.id) as any).condition = { first_signal: V('A'), comparator: '≥', constant: 0 };
    expect(restoreFixtures(player, def)).toBe(true);
    expect((player.getEntity(lamp.id) as any).condition.comparator).toBe('>');
    expect(player.getAllWires()).toHaveLength(1);
    expect(player.challengeDef?.id).toBe(def.id);
  });
});
