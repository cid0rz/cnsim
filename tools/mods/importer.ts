/**
 * The import: from the mods a player chose to a pack for each of them. The game's data is dumped
 * once without the mods, then once more after each mod in load order, and what each step adds is
 * that mod's.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildPack } from './build-pack.js';
import { describeProblem, fixProblem, fitsGame, Installed, plan as planMods, Plan } from './deps.js';
import { DataRaw, DumpError, fingerprints, runDump } from './dump.js';
import { byName, findGame, findModsFolder, GameInstall, listInstalled, ModListing } from './scan.js';
import { openSource } from './source.js';
import { isEmptyPack, ModPack } from '../../src/core/mods/pack.js';

export interface Overview {
  game?: { version: string; found: true } | { found: false };
  folder?: string;
  mods: ModListing[];
}

/** What there is on this computer: the game, the mods folder, and every mod in it. */
export function overview(env: NodeJS.ProcessEnv = process.env, configured?: string): Overview {
  const game = findGame(env);
  const folder = findModsFolder(env, undefined, configured);
  return { game: game ? { version: game.version, found: true } : { found: false }, folder, mods: folder ? listInstalled(folder) : [] };
}

export interface PlanView {
  /** What would be loaded, dependencies first. */
  order: { name: string; version: string; title: string }[];
  problems: { text: string; kind: string; mod: string }[];
  optional: string[];
  /** Whether the only problems are about the game's version, which a private copy can get round. */
  onlyVersion: boolean;
}

/** Works out what loading the chosen mods takes, against the mods folder and the game. */
export function planFor(names: string[], list: ModListing[], game: string): { plan: Plan; view: PlanView } {
  const installed = new Map<string, Installed[]>(byName(list));
  const p = planMods(names, installed, game);
  const title = new Map(list.map((m) => [`${m.name}@${m.version}`, m.title]));
  return {
    plan: p,
    view: {
      order: p.order.map((m) => ({ name: m.name, version: m.version, title: title.get(`${m.name}@${m.version}`) ?? m.name })),
      problems: p.problems.map((x) => ({ text: describeProblem(x), fix: fixProblem(x), kind: x.kind, mod: x.mod })),
      optional: p.optional,
      onlyVersion: p.problems.length > 0 && p.problems.every((x) => x.kind === 'game')
    }
  };
}

export interface ImportOptions {
  /** Load mods made for another game version through a private copy that claims to fit. */
  relax?: boolean;
  /** Called with a sentence for each step, for the wizard to show. */
  progress?: (text: string) => void;
}

export interface ImportResult {
  packs: ModPack[];
  seconds: number;
}

export class ImportError extends Error {
  constructor(message: string, readonly problems: string[] = []) {
    super(message);
  }
}

const cacheFolder = () => path.join(os.tmpdir(), 'cnsim-mods-cache');

/** The fingerprints of the game on its own, kept between imports: the same until the game changes. */
async function baseline(game: GameInstall): Promise<Record<string, Record<string, string>>> {
  const file = path.join(cacheFolder(), `baseline-${game.version}-${game.official.join('+')}.json`);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    /* not made yet */
  }
  const prints = fingerprints(await runDump(game, []));
  fs.mkdirSync(cacheFolder(), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(prints));
  return prints;
}

export async function importMods(names: string[], options: ImportOptions = {}, env: NodeJS.ProcessEnv = process.env, configured?: string): Promise<ImportResult> {
  const started = Date.now();
  const say = options.progress ?? (() => undefined);
  const game = findGame(env);
  if (!game) throw new ImportError('Factorio was not found on this computer. Set FACTORIO_PATH to the game folder.');
  const folder = findModsFolder(env, undefined, configured);
  if (!folder) throw new ImportError('The mods folder was not found. Set FACTORIO_MODS to it.');
  const list = listInstalled(folder);
  const { plan, view } = planFor(names, list, game.version);
  const blocking = plan.problems.filter((p) => !(options.relax && p.kind === 'game'));
  if (blocking.length) throw new ImportError('The mods cannot be loaded as they are.', view.problems.filter((_, i) => !(options.relax && plan.problems[i].kind === 'game')).map((p) => p.text));

  const order = plan.order.map((m) => list.find((x) => x.name === m.name && x.version === m.version)!);
  say('Reading the game on its own…');
  let before = await baseline(game);
  const packs: ModPack[] = [];
  for (let k = 0; k < order.length; k++) {
    const mod = order[k];
    say(`Asking the game what ${mod.title} defines (${k + 1} of ${order.length})…`);
    let after: DataRaw;
    try {
      after = await runDump(game, order.slice(0, k + 1), { relax: options.relax === true });
    } catch (e) {
      if (e instanceof DumpError) throw new ImportError(`${mod.title} did not load in the game.`, e.message.split('\n').filter(Boolean));
      throw e;
    }
    const printsAfter = fingerprints(after);
    const source = openSource(mod.location);
    const pack = buildPack(mod, source, after, printsAfter, before, game.version);
    if (names.includes(mod.name) || !isEmptyPack(pack)) packs.push(pack);
    before = printsAfter;
  }
  say('Done.');
  return { packs, seconds: (Date.now() - started) / 1000 };
}

export { fitsGame };
