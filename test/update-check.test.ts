import { describe, expect, it } from 'vitest';
import type { Store } from '../src/core/board-store.js';
import { AUTO_EVERY_MS, autoCheckDue, checkForUpdate, readUpdateSettings, RELEASES_API, RELEASES_PAGE, UPDATES_KEY, writeUpdateSettings } from '../src/core/update-check.js';

const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('update check', () => {
  it('tells when a newer release is out', async () => {
    let asked = '';
    const fetcher = (async (url: string) => {
      asked = url;
      return new Response(JSON.stringify({ tag_name: 'v0.10.0', html_url: 'https://github.com/cid0rz/cnsim/releases/tag/v0.10.0' }));
    }) as unknown as typeof fetch;
    expect(await checkForUpdate('0.8.0', fetcher)).toEqual({ state: 'newer', latest: '0.10.0', url: 'https://github.com/cid0rz/cnsim/releases/tag/v0.10.0' });
    expect(asked).toBe(RELEASES_API);
  });

  it('says this copy is current, or cannot be compared', async () => {
    expect(await checkForUpdate('0.8.0', answer(200, { tag_name: 'v0.8.0' }))).toMatchObject({ state: 'current', latest: '0.8.0', url: RELEASES_PAGE });
    expect(await checkForUpdate('0.9.0', answer(200, { tag_name: 'v0.8.0' }))).toMatchObject({ state: 'current' });
    expect(await checkForUpdate('dev', answer(200, { tag_name: 'v0.8.0' }))).toMatchObject({ state: 'unknown', latest: '0.8.0' });
  });

  it('only links to GitHub', async () => {
    expect(await checkForUpdate('0.8.0', answer(200, { tag_name: 'v0.9.0', html_url: 'https://example.com/x' }))).toMatchObject({ url: RELEASES_PAGE });
  });

  it('explains what went wrong', async () => {
    await expect(checkForUpdate('0.8.0', (async () => { throw new TypeError('offline'); }) as unknown as typeof fetch)).rejects.toThrow(/offline/);
    await expect(checkForUpdate('0.8.0', answer(403, {}))).rejects.toThrow(/wait/);
    await expect(checkForUpdate('0.8.0', answer(404, {}))).rejects.toThrow(/no release/);
    await expect(checkForUpdate('0.8.0', answer(200, { nope: 1 }))).rejects.toThrow(/unexpected/);
  });

  it('checks by itself only when chosen, and at most once a day', () => {
    const data = new Map<string, string>();
    const store: Store = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
    expect(readUpdateSettings(store)).toEqual({ auto: false });
    expect(autoCheckDue(readUpdateSettings(store), 0)).toBe(false);
    writeUpdateSettings(store, { auto: true });
    expect(autoCheckDue(readUpdateSettings(store), 5)).toBe(true);
    writeUpdateSettings(store, { auto: true, lastCheck: 1000, latest: '0.9.0' });
    expect(autoCheckDue(readUpdateSettings(store), 1000 + AUTO_EVERY_MS - 1)).toBe(false);
    expect(autoCheckDue(readUpdateSettings(store), 1000 + AUTO_EVERY_MS)).toBe(true);
    data.set(UPDATES_KEY, '{broken');
    expect(readUpdateSettings(store)).toEqual({ auto: false });
  });
});
