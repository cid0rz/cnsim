/** What the app asks of its server about mods (tools/mods/mods-plugin.ts), and what comes back. */
import type { ModPack } from './pack.js';

export interface ModListingView {
  name: string;
  version: string;
  title: string;
  author: string;
  description: string;
  factorioVersion?: string;
  dependencies: string[];
  enabled: boolean;
  hasData: boolean;
  hasControl: boolean;
  size: number;
}

export interface Overview {
  game?: { version: string; found: true } | { found: false };
  folder?: string;
  mods: ModListingView[];
}

export interface PlanView {
  order: { name: string; version: string; title: string }[];
  problems: { text: string; fix: string; kind: string; mod: string }[];
  optional: string[];
  onlyVersion: boolean;
}

export type ImportLine = { progress: string } | { result: { packs: ModPack[]; seconds: number } } | { error: string; problems: string[] };

const JSON_HEADERS = { 'Content-Type': 'application/json' };

async function ask<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new Error("The mod importer needs the app's own server (the downloaded app, or npm run dev) and cannot be reached.");
  }
  if (response.status === 403) throw new Error('The server only answers a browser on this computer, showing CNSim itself.');
  if (!response.ok) throw new Error((await response.text()) || `The server answered ${response.status}.`);
  return (await response.json()) as T;
}

export const getOverview = () => ask<Overview>('/mods/api/overview');

export const getPlan = (names: string[]) => ask<PlanView>('/mods/api/plan', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ names }) });

/** Runs an import; `progress` hears each step. Resolves with the packs, rejects with a message and the game's own words. */
export async function runImport(names: string[], relax: boolean, progress: (text: string) => void): Promise<{ packs: ModPack[]; seconds: number }> {
  let response: Response;
  try {
    response = await fetch('/mods/api/import', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ names, relax }) });
  } catch {
    throw new Error("The mod importer needs the app's own server and cannot be reached.");
  }
  if (!response.ok || !response.body) throw new Error((await response.text()) || `The server answered ${response.status}.`);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let outcome: { packs: ModPack[]; seconds: number } | undefined;
  const take = (line: string) => {
    if (!line.trim()) return;
    const v = JSON.parse(line) as ImportLine;
    if ('progress' in v) progress(v.progress);
    else if ('result' in v) outcome = v.result;
    else throw Object.assign(new Error(v.error), { problems: v.problems });
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (value) buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    lines.forEach(take);
    if (done) break;
  }
  take(buffer);
  if (!outcome) throw new Error('The import ended without an answer.');
  return outcome;
}
