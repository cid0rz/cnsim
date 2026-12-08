import { describe, expect, it } from 'vitest';
import type { Store } from '../src/core/board-store.js';
import { encodeBlueprintString } from '../src/core/blueprint/decoder.js';
import {
  addToLibrary,
  DAMAGED_LIBRARY_KEY,
  LIBRARY_KEY,
  LibraryFullError,
  librarySize,
  listLibrary,
  moveInLibrary,
  removeFromLibrary,
  replaceInLibrary
} from '../src/core/blueprint/library.js';

const memory = (limit = Infinity) => {
  const data = new Map<string, string>();
  const store: Store = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      if (v.length > limit) throw new DOMException('full', 'QuotaExceededError');
      data.set(k, v);
    },
    removeItem: (k) => void data.delete(k)
  };
  return { store, data };
};

const blueprint = (label: string) => ({ item: 'blueprint', label, entities: [{ entity_number: 1, name: 'small-lamp', position: { x: 0.5, y: 0.5 } }] });
const one = (label: string) => encodeBlueprintString({ blueprint: blueprint(label) } as any);
const book = encodeBlueprintString({
  blueprint_book: {
    item: 'blueprint-book',
    label: 'Trains',
    blueprints: [
      { index: 0, blueprint: blueprint('Stop') },
      { index: 1, blueprint_book: { item: 'blueprint-book', label: 'Inner', blueprints: [{ index: 0, blueprint: blueprint('Deep') }] } }
    ]
  }
} as any);

describe('blueprint library', () => {
  it('keeps blueprints and books, the newest first', () => {
    const { store } = memory();
    addToLibrary(store, one('Lamp'), 'paste', 1);
    const { entry, existed } = addToLibrary(store, book, 'game', 2);
    expect(existed).toBe(false);
    expect(entry).toMatchObject({ label: 'Trains', kind: 'blueprint_book', blueprints: 2, from: 'game', addedAt: 2 });
    expect(listLibrary(store).map((e) => e.label)).toEqual(['Trains', 'Lamp']);
  });

  it('does not add the same string twice, but brings it to the top', () => {
    const { store } = memory();
    const first = addToLibrary(store, one('Lamp'), 'paste', 1).entry;
    addToLibrary(store, book, 'paste', 2);
    const again = addToLibrary(store, `  ${one('Lamp')}\n`, 'game', 3);
    expect(again).toMatchObject({ existed: true, entry: { id: first.id } });
    expect(listLibrary(store).map((e) => e.label)).toEqual(['Lamp', 'Trains']);
  });

  it('refuses what is not a blueprint and leaves the library alone', () => {
    const { store } = memory();
    addToLibrary(store, one('Lamp'), 'paste', 1);
    expect(() => addToLibrary(store, 'not a blueprint', 'paste', 2)).toThrow();
    expect(listLibrary(store)).toHaveLength(1);
  });

  it('replaces, moves and removes entries', () => {
    const { store } = memory();
    const lamp = addToLibrary(store, one('Lamp'), 'paste', 1).entry;
    const trains = addToLibrary(store, book, 'paste', 2).entry;
    const changed = replaceInLibrary(store, lamp.id, one('Lamp 2'));
    expect(changed).toMatchObject({ id: lamp.id, label: 'Lamp 2', addedAt: 1 });
    moveInLibrary(store, lamp.id, -1);
    expect(listLibrary(store).map((e) => e.label)).toEqual(['Lamp 2', 'Trains']);
    moveInLibrary(store, lamp.id, -1); // already first
    expect(listLibrary(store)[0].id).toBe(lamp.id);
    removeFromLibrary(store, trains.id);
    expect(listLibrary(store).map((e) => e.id)).toEqual([lamp.id]);
    expect(() => replaceInLibrary(store, trains.id, one('X'))).toThrow(/no longer/);
  });

  it('says when the browser is full, without losing what was there', () => {
    const { store } = memory(one('Lamp').length + 300);
    addToLibrary(store, one('Lamp'), 'paste', 1);
    expect(() => addToLibrary(store, book, 'paste', 2)).toThrow(LibraryFullError);
    expect(listLibrary(store).map((e) => e.label)).toEqual(['Lamp']);
    expect(librarySize(store)).toBeGreaterThan(0);
  });

  it('puts a damaged library aside before writing', () => {
    const { store, data } = memory();
    data.set(LIBRARY_KEY, '{oops');
    expect(listLibrary(store)).toEqual([]);
    addToLibrary(store, one('Lamp'), 'paste', 1);
    expect(data.get(DAMAGED_LIBRARY_KEY)).toBe('{oops');
    expect(listLibrary(store)).toHaveLength(1);
  });
});
