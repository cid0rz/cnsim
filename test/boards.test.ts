import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { createEntity } from '../src/core/entities/factory.js';
import { boardInfo, hasContent, openBoard, packBoard } from '../src/core/board.js';
import { BOARD_KEY, DAMAGED_SAVES_KEY, KEPT_LIMIT, SAVES_KEY, Store, deleteSave, keepCopy, listSaves, putSave, startBoard } from '../src/core/board-store.js';
import { encodeShare, SHARE_PREFIX } from '../src/core/share.js';
import type { Probe } from '../src/core/probes.js';

const memory = (initial: Record<string, string> = {}, room = Infinity) => {
  const data = new Map(Object.entries(initial));
  const store: Store = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      if (v.length > room) throw new Error('QuotaExceededError');
      data.set(k, v);
    },
    removeItem: (k) => void data.delete(k)
  };
  return { store, data };
};

/** A board of `n` constant combinators. */
const circuit = (n: number) => {
  const w = new SimulationWorld();
  for (let i = 1; i <= n; i++) w.addEntity(createEntity('constant-combinator', i, { x: i + 0.5, y: 0.5 }));
  return w;
};
const probe = (id: string, entityId: number): Probe => ({
  id,
  entityId,
  connectorId: 1,
  mode: 'network',
  color: '#fff',
  signal: { type: 'virtual', name: 'signal-A' },
  breakpoint: { enabled: true, comparator: '>', value: 3 }
});
const link = (text: string) => SHARE_PREFIX + encodeShare(text);
const start = (store: Store, hash = '') => {
  const world = new SimulationWorld();
  const result = startBoard(world, store, hash, 1000, (w) => w.addEntity(createEntity('radar', 1, { x: 1.5, y: 1.5 })));
  return { world, ...result };
};

describe('saved boards', () => {
  it('keep the circuit, probes with their breakpoints, and the name', () => {
    const text = packBoard(circuit(2), { probes: [probe('a', 2)], name: 'mine' });
    const w = new SimulationWorld();
    const board = openBoard(w, text);
    expect(w.entities.size).toBe(2);
    expect(board).toEqual({ probes: [probe('a', 2)], name: 'mine' });
    expect(boardInfo(text)).toEqual(board);
  });

  it('drop probes of entities that are not there, and malformed ones', () => {
    const data = JSON.parse(packBoard(circuit(1), { probes: [probe('a', 1), probe('b', 9)] }));
    data.cnsim_probes.push({ entityId: 1 }, null);
    expect(openBoard(new SimulationWorld(), JSON.stringify(data)).probes.map((p) => p.id)).toEqual(['a']);
  });

  it('refuse other text without touching the board', () => {
    const w = circuit(2);
    const bad = ['', 'hello', '{}', '[]', 'null', '{"item":"blueprint","entities":[{"name":"radar"}]}', '{"item":"blueprint","entities":5}'];
    for (const text of bad) expect(() => openBoard(w, text)).toThrow(/not a CNSim board/);
    expect(w.entities.size).toBe(2);
  });

  it('open an empty board', () => {
    const w = circuit(2);
    openBoard(w, packBoard(new SimulationWorld(), { probes: [] }));
    expect(w.entities.size).toBe(0);
    expect(hasContent(packBoard(w, { probes: [] }))).toBe(false);
  });
});

describe('named saves', () => {
  it('list the newest first and replace a save of the same name', () => {
    const { store } = memory();
    putSave(store, { name: 'a', savedAt: 1, data: 'one' });
    putSave(store, { name: 'b', savedAt: 2, data: 'two' });
    putSave(store, { name: 'a', savedAt: 3, data: 'three' });
    expect(listSaves(store).map((s) => [s.name, s.data])).toEqual([['a', 'three'], ['b', 'two']]);
    deleteSave(store, 'a');
    expect(listSaves(store).map((s) => s.name)).toEqual(['b']);
  });

  it('put a damaged list aside before writing a new one', () => {
    const { store, data } = memory({ [SAVES_KEY]: '[{"name":' });
    expect(listSaves(store)).toEqual([]);
    putSave(store, { name: 'a', savedAt: 1, data: 'one' });
    expect(data.get(DAMAGED_SAVES_KEY)).toBe('[{"name":');
    expect(listSaves(store)).toHaveLength(1);
  });

  it('limit the copies made for share links, and no other save', () => {
    const { store } = memory();
    putSave(store, { name: 'own', savedAt: 0, data: 'own' });
    keepCopy(store, 'broken', 'unreadable', 1);
    for (let i = 0; i < KEPT_LIMIT + 3; i++) keepCopy(store, `board ${i}`, 'replaced', 10 + i);
    const saves = listSaves(store);
    expect(saves.filter((s) => s.kept === 'replaced').map((s) => s.data)).toEqual([7, 6, 5, 4, 3].map((i) => `board ${i}`));
    expect(saves.map((s) => s.data)).toContain('own');
    expect(saves.map((s) => s.data)).toContain('broken');
    expect(new Set(saves.map((s) => s.name)).size).toBe(saves.length);
  });
});

describe('starting the app', () => {
  const mine = packBoard(circuit(3), { probes: [probe('a', 1)], name: 'mine' });
  const theirs = packBoard(circuit(1), { probes: [], name: 'theirs' });

  it('uses the fallback the first time', () => {
    const s = start(memory().store);
    expect(s.world.entities.size).toBe(1);
    expect(s).toMatchObject({ notices: [], autosave: true });
  });

  it('restores the autosaved board', () => {
    const s = start(memory({ [BOARD_KEY]: mine }).store);
    expect(s.world.entities.size).toBe(3);
    expect(s.board.name).toBe('mine');
    expect(s.board.probes).toHaveLength(1);
  });

  it('copies the autosaved board aside before a share link takes its place', () => {
    const { store, data } = memory({ [BOARD_KEY]: mine });
    const s = start(store, link(theirs));
    expect(s.world.entities.size).toBe(1);
    expect(s.board.name).toBeUndefined();
    expect(s.replaced).toBe(mine);
    expect(listSaves(store)).toMatchObject([{ data: mine, kept: 'replaced' }]);
    expect(s.notices[0]).toContain(listSaves(store)[0].name);
    expect(data.get(BOARD_KEY)).toBe(mine);
    start(store, link(theirs)); // a second start must not pile up copies
    expect(listSaves(store)).toHaveLength(1);
  });

  it('makes no copy of an empty board', () => {
    const { store } = memory({ [BOARD_KEY]: packBoard(new SimulationWorld(), { probes: [] }) });
    expect(start(store, link(theirs)).notices).toEqual([]);
    expect(listSaves(store)).toEqual([]);
  });

  it('keeps the own board when the link is damaged', () => {
    for (const hash of [`${SHARE_PREFIX}!!!`, link('not a board')]) {
      const s = start(memory({ [BOARD_KEY]: mine }).store, hash);
      expect(s.world.entities.size).toBe(3);
      expect(s.notices[0]).toMatch(/share link is damaged/);
    }
  });

  it('turns autosave off when a replaced board cannot be copied', () => {
    const { store } = memory({ [BOARD_KEY]: mine }, 10);
    const s = start(store, link(theirs));
    expect(s.world.entities.size).toBe(1);
    expect(s.autosave).toBe(false);
    expect(s.replaced).toBe(mine);
  });

  it('keeps a copy of an autosave it cannot read', () => {
    const { store } = memory({ [BOARD_KEY]: '{"item":"blue' });
    const s = start(store);
    expect(s.world.entities.size).toBe(1);
    expect(s.autosave).toBe(true);
    expect(listSaves(store)).toMatchObject([{ data: '{"item":"blue', kept: 'unreadable' }]);
    expect(s.notices[0]).toMatch(/could not be read/);
  });

  it('leaves an unreadable autosave alone when it cannot be copied', () => {
    const s = start(memory({ [BOARD_KEY]: '{"item":"blue' }, 5).store);
    expect(s.autosave).toBe(false);
  });
});
