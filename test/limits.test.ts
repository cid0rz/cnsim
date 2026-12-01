import fs from 'node:fs';
import { deflate } from 'pako';
import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { createEntity } from '../src/core/entities/factory.js';
import { clipFromText } from '../src/core/engine/clipboard.js';
import { decodeBlueprintString, encodeBlueprintString } from '../src/core/blueprint/decoder.js';
import { decodeShare, encodeShare, linkProblem, shareFromHash, SHARE_PREFIX } from '../src/core/share.js';
import { MAX_ENTITIES, MAX_UNPACKED, MAX_WIRES, TooLargeError, checkParts, unpack } from '../src/core/unpack.js';
import { openBoard, packBoard } from '../src/core/board.js';
import { BOARD_KEY, Store, startBoard } from '../src/core/board-store.js';
import { lessonBoard } from '../src/minigame/showcase/rail-dispatcher-2-board.js';

/** A link or blueprint made by someone else: no limit applies to what they send. */
const squeeze = (bytes: Uint8Array) => Buffer.from(deflate(bytes, { level: 9 }));
const asLink = (text: string) => SHARE_PREFIX + squeeze(new TextEncoder().encode(text)).toString('base64url');
const asBlueprint = (text: string) => '0' + squeeze(new TextEncoder().encode(text)).toString('base64');
/** A few kilobytes that unpack into more than the app takes. */
const bomb = new Uint8Array(MAX_UNPACKED + 1024).fill(32);
const many = (n: number) => JSON.stringify({ item: 'blueprint', entities: Array.from({ length: n }, (_, i) => ({ entity_number: i + 1, name: 'constant-combinator', position: { x: i + 0.5, y: 0.5 } })) });

describe('unpacking', () => {
  const data = new TextEncoder().encode('signal '.repeat(100_000));

  it('gives back what was packed, up to the limit exactly', () => {
    expect(unpack(squeeze(data), 'test')).toEqual(data);
    expect(unpack(squeeze(data), 'test', data.length)).toEqual(data);
    expect(unpack(squeeze(new Uint8Array()), 'test')).toEqual(new Uint8Array());
  });

  it('stops at the first byte too many', () => {
    expect(() => unpack(squeeze(data), 'test', data.length - 1)).toThrow(TooLargeError);
  });

  it('tells damaged or cut short data from data that is too large', () => {
    const packed = squeeze(data);
    for (const broken of [packed.subarray(0, packed.length / 2), Buffer.from('not zlib at all')]) {
      expect(() => unpack(broken, 'test')).toThrow();
      expect(() => unpack(broken, 'test')).not.toThrow(TooLargeError);
    }
  });
});

describe('what other people send', () => {
  it('refuses a blueprint that unpacks into more than the limit', () => {
    const text = asBlueprint(' '.repeat(bomb.length));
    expect(text.length).toBeLessThan(100_000);
    expect(() => decodeBlueprintString(text)).toThrow(/more than 32 MB/);
    expect(() => clipFromText(text)).toThrow(TooLargeError);
    expect(() => decodeBlueprintString('{' + ' '.repeat(MAX_UNPACKED) + '}')).toThrow(TooLargeError);
  });

  it('refuses such a link and says why', () => {
    const hash = asLink(' '.repeat(bomb.length));
    expect(() => shareFromHash(hash)).toThrow(TooLargeError);
    let problem: unknown;
    try {
      shareFromHash(hash);
    } catch (e) {
      problem = e;
    }
    expect(linkProblem(problem)).toMatch(/more than 32 MB.*not opened/);
    expect(linkProblem(new Error('unreadable'))).toMatch(/damaged or incomplete/);
  });

  it('keeps the board that was there when the app starts on such a link', () => {
    const mine = new SimulationWorld();
    mine.addEntity(createEntity('radar', 1, { x: 1.5, y: 1.5 }));
    const saved = packBoard(mine, { probes: [] });
    const data = new Map([[BOARD_KEY, saved]]);
    const store: Store = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
    for (const hash of [asLink(' '.repeat(bomb.length)), asLink(many(MAX_ENTITIES + 1))]) {
      const world = new SimulationWorld();
      const start = startBoard(world, store, hash, 0, () => {});
      expect(world.entities.size).toBe(1);
      expect(start.notices.join()).toMatch(/(more than|at most).*not opened/);
      expect(data.get(BOARD_KEY)).toBe(saved);
    }
  });

  it('refuses more entities or wires than the page can draw, and leaves the board alone', () => {
    expect(() => checkParts({ entities: new Array(MAX_ENTITIES), wires: new Array(MAX_WIRES) }, 'blueprint')).not.toThrow();
    expect(() => checkParts({ entities: new Array(MAX_ENTITIES + 1) }, 'blueprint')).toThrow('This blueprint has 100,001 entities; CNSim opens at most 100,000.');
    expect(() => checkParts({ wires: new Array(MAX_WIRES + 1) }, 'link')).toThrow(/wires/);
    const world = new SimulationWorld();
    world.addEntity(createEntity('radar', 1, { x: 1.5, y: 1.5 }));
    const text = asBlueprint(JSON.stringify({ blueprint: JSON.parse(many(MAX_ENTITIES + 1)) }));
    expect(() => world.loadBlueprint(text)).toThrow(TooLargeError);
    expect(() => clipFromText(text)).toThrow(TooLargeError);
    expect(world.entities.size).toBe(1);
    expect(() => decodeShare(asLink(many(MAX_ENTITIES + 1)).slice(SHARE_PREFIX.length))).toThrow(TooLargeError);
  });

  it('makes no link that could not be opened', () => {
    expect(() => encodeShare(many(MAX_ENTITIES + 1))).toThrow(TooLargeError);
    expect(() => encodeShare(' '.repeat(bomb.length))).toThrow(TooLargeError);
  });
});

describe('real boards are not affected', () => {
  it('shares the largest showcase, probes and lessons included', () => {
    const world = new SimulationWorld();
    world.loadBlueprint(fs.readFileSync('showcases/rail-dispatcher-2/demo.txt', 'utf8').trim());
    const text = packBoard(world, { probes: lessonBoard(world) });
    expect(text.length * 50).toBeLessThan(MAX_UNPACKED);
    expect(shareFromHash(SHARE_PREFIX + encodeShare(text))).toBe(text);
  });

  it('shares and loads a board of 20,000 entities', () => {
    const text = many(20_000);
    const world = new SimulationWorld();
    openBoard(world, shareFromHash(SHARE_PREFIX + encodeShare(text))!);
    expect(world.entities.size).toBe(20_000);
    expect(decodeBlueprintString(encodeBlueprintString({ blueprint: JSON.parse(text) })).blueprint!.entities).toHaveLength(20_000);
  });
});

describe('the wires of a board', () => {
  it('finds a wire from either end, once, and forgets it when it goes', () => {
    const world = new SimulationWorld();
    for (const id of [1, 2, 3]) world.addEntity(createEntity('constant-combinator', id, { x: id + 0.5, y: 0.5 }));
    const graph = world.wireGraph;
    const first = graph.addWire(1, 1, 2, 1, 'red');
    expect(graph.addWire(2, 1, 1, 1, 'red')).toBe(first);
    expect(graph.findWire(2, 1, 1, 1, 'red')).toBe(first);
    expect(graph.findWire(2, 1, 1, 1, 'green')).toBeUndefined();
    expect(graph.removeWire(first.id)).toBe(true);
    expect(graph.removeWire(first.id)).toBe(false);
    expect(graph.findWire(1, 1, 2, 1, 'red')).toBeUndefined();
    expect(graph.addWire(1, 1, 2, 1, 'red')).not.toBe(first);
    graph.addWire(2, 1, 3, 1, 'red');
    graph.addWire(1, 1, 3, 1, 'red');
    graph.removeWiresForEntity(2);
    expect(graph.getAllWires()).toHaveLength(1);
    expect(graph.findWire(2, 1, 3, 1, 'red')).toBeUndefined();
    graph.clear();
    expect(graph.findWire(1, 1, 3, 1, 'red')).toBeUndefined();
  });
});
