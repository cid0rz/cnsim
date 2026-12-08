import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { PUZZLE_LEVELS, setupLevel, runLevelTest, measureLevel } from '../src/minigame/puzzle-definitions.js';
import { SOLUTIONS } from '../src/minigame/solutions.js';
import { Builder } from '../src/minigame/builder.js';
import { crc32, makeZip, readZip } from '../src/core/zip.js';
import { isSolutionText, listSlots, makeSolution, readSolution, saveSlot, slotOf, SOLUTIONS_KEY } from '../src/core/solution-file.js';
import { buildChallenge, runChallenge, setupChallenge } from '../src/core/challenge.js';
import { createCase } from '../src/core/engine/test-bench.js';
import { WireConnectorId as W } from '../src/core/graph/connector.js';
import { V } from '../src/minigame/builder.js';

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k), data };
};

function solved(id = 'clock-60') {
  const level = PUZZLE_LEVELS.find((l) => l.id === id)!;
  const w = new SimulationWorld();
  setupLevel(w, level);
  SOLUTIONS[level.id](new Builder(w));
  w.resetSimulation();
  return { w, level };
}

describe('zip files', () => {
  it('computes the standard checksum', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('reads back what it writes, packed or stored', () => {
    const text = new TextEncoder().encode('a solution '.repeat(500));
    const picture = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const zip = makeZip([{ name: 'solution.cnsim.json', data: text }, { name: 'board.png', data: picture }]);
    // the text was packed
    expect(zip.length).toBeLessThan(text.length);
    const back = readZip(zip);
    expect(new TextDecoder().decode(back.get('solution.cnsim.json'))).toBe('a solution '.repeat(500));
    expect([...back.get('board.png')!]).toEqual([...picture]);
    expect(() => readZip(new Uint8Array([1, 2, 3]))).toThrow(/not a zip/);
  });

  it('writes zips that the unzip tool accepts', () => {
    let tool = true;
    try {
      execFileSync('unzip', ['-v'], { stdio: 'ignore' });
    } catch {
      tool = false;
    }
    if (!tool) return;
    const dir = mkdtempSync(join(tmpdir(), 'cnsim-zip-'));
    const zip = makeZip([{ name: 'README.txt', data: new TextEncoder().encode('hello '.repeat(100)) }, { name: 'score.png', data: new Uint8Array([9, 8, 7]) }]);
    writeFileSync(join(dir, 'x.zip'), zip);
    execFileSync('unzip', ['-tq', join(dir, 'x.zip')]);
    execFileSync('unzip', ['-q', join(dir, 'x.zip'), '-d', join(dir, 'out')]);
    expect(readFileSync(join(dir, 'out', 'README.txt'), 'utf8')).toBe('hello '.repeat(100));
  });
});

describe('a solution file', () => {
  it('carries a built-in level by name and the board that solves it', () => {
    const { w, level } = solved();
    const stats = measureLevel(w, level);
    const text = JSON.stringify(makeSolution(w, { builtin: level.id, title: level.title }, stats, 5));
    expect(isSolutionText(text)).toBe(true);
    const file = readSolution(text);
    expect(file.challenge).toEqual({ builtin: 'clock-60', title: level.title });
    // the figures in a file are not trusted: they are measured again
    expect(file.stats).toBeUndefined();
    const other = new SimulationWorld();
    other.deserialize(file.board);
    expect(other.challenge).toBe('clock-60');
    expect(runLevelTest(other, level).passed).toBe(true);
  });

  it('carries a challenge someone made, whole', () => {
    const w = new SimulationWorld();
    const b = new Builder(w);
    const input = b.pole(0, 0, { name: 'In' });
    const output = b.pole(6, 0, { name: 'Out' });
    const double = b.arithmetic(3, 0, { first_signal: V('A'), operation: '*', second_constant: 2, output_signal: V('A') });
    b.wire('red', input, double, 'io', 'input').wire('red', double, output, 'output', 'io');
    const tc = createCase('doubles');
    tc.duration = 10;
    tc.stimuli.push({ id: 's', enabled: true, target: { entityId: input.id, connectorId: W.CircuitRed }, signals: [{ signal: V('A'), count: 21 }], schedule: { from: 0 } });
    tc.checks.push({ id: 'k', enabled: true, target: { entityId: output.id, connectorId: W.CircuitRed }, mode: 'network', signal: V('A'), comparator: '=', value: 42, from: 5 });
    w.bench.cases.push(tc);
    w.touch();
    const def = buildChallenge(w, { title: 'Double', difficulty: 'Beginner', description: '', objective: '', hints: [] }, [tc.id]);
    const player = new SimulationWorld();
    setupChallenge(player, def);
    const pb = new Builder(player);
    const mine = pb.arithmetic(3, 0, { first_signal: V('A'), operation: '+', second_signal: V('A'), output_signal: V('A') });
    pb.wire('red', player.getEntity(input.id)!, mine, 'io', 'input').wire('red', mine, player.getEntity(output.id)!, 'output', 'io');
    player.touch();
    const file = readSolution(JSON.stringify(makeSolution(player, { def }, undefined, 1)));
    expect('def' in file.challenge && file.challenge.def).toEqual(def);
    const other = new SimulationWorld();
    other.deserialize(file.board);
    expect(runChallenge(other, def).passed).toBe(true);
  });

  it('refuses what is not one', () => {
    expect(isSolutionText('{"format":1}')).toBe(false);
    expect(() => readSolution('nonsense')).toThrow(/not a CNSim solution/);
    expect(() => readSolution(JSON.stringify({ format: 'cnsim-solution', version: 2 }))).toThrow(/newer/);
    expect(() => readSolution(JSON.stringify({ format: 'cnsim-solution', version: 1, challenge: { builtin: 'x' }, board: '{' }))).toThrow(/cannot be read/);
    expect(() => readSolution(JSON.stringify({ format: 'cnsim-solution', version: 1, board: '{"entities":[]}' }))).toThrow(/which challenge/);
  });
});

describe('saved solutions', () => {
  it('keeps three for each challenge', () => {
    const store = memory();
    const { w, level } = solved();
    const slot = slotOf(w, measureLevel(w, level), 7);
    expect(slot.summary).toMatchObject({ combinators: 2, entities: 2, width: 4, height: 1 });
    expect(listSlots(store, 'clock-60')).toEqual([null, null, null]);
    saveSlot(store, 'clock-60', 2, slot);
    expect(listSlots(store, 'clock-60')).toEqual([null, null, slot]);
    expect(listSlots(store, 'blinker')).toEqual([null, null, null]);
    expect(() => saveSlot(store, 'clock-60', 3, slot)).toThrow(/three/);
    saveSlot(store, 'clock-60', 2, null);
    expect(JSON.parse(store.data.get(SOLUTIONS_KEY)!)).toEqual({});
    store.data.set(SOLUTIONS_KEY, '{broken');
    expect(listSlots(store, 'clock-60')).toEqual([null, null, null]);
  });
});
