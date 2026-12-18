/**
 * What is taken from a mod, as data: the entities it lets the player place, its signals, items and
 * recipes. A pack never holds the mod's code or pictures, only facts about them (sizes, names,
 * where a picture is inside the mod), so a pack can be kept in the browser and shared without
 * carrying anyone's work with it. It comes from the player's own copy of the mod.
 */
import type { EntityCategory } from '../entity-catalog.js';

/** What the simulator treats an entity as: one of its own kinds, or a wired placeholder. */
export const SIM_KINDS = ['constant', 'arithmetic', 'decider', 'selector', 'lamp', 'container', 'pole', 'display', 'radar', 'generic'] as const;
export type SimKind = (typeof SIM_KINDS)[number];

const CATEGORIES: EntityCategory[] = ['logic', 'logistics', 'production', 'power', 'trains', 'fluids', 'defense', 'decor'];

export interface ModPackEntity {
  name: string;
  label: string;
  /** The prototype type in the game, such as "arithmetic-combinator". */
  type: string;
  /** Size facing north, in tiles. */
  w: number;
  h: number;
  category: EntityCategory;
  sim: SimKind;
  /** It can be attached to wires. Entities that cannot are only recognised, not offered. */
  wired: boolean;
  rotatable: boolean;
  /** The item that places it. */
  item?: string;
  /** What the mod's own scripts do with it: a placeholder here unless a plugin knows how. */
  scripted: boolean;
  /** Wire reach in tiles, when the mod says. */
  reach?: number;
}

export interface ModPackSignal {
  type: 'virtual' | 'item' | 'fluid';
  name: string;
  label: string;
  stack?: number;
  weight?: number;
}

export interface ModPackRecipe {
  name: string;
  ingredients: [string, number, boolean][];
  products: [string, number, boolean][];
  time?: number;
}

export interface ModPack {
  format: 1;
  mod: { name: string; version: string; title: string; author: string; description: string; factorioVersion?: string; dependencies: string[] };
  /** The game version the data was taken from. */
  game: string;
  created: number;
  entities: ModPackEntity[];
  signals: ModPackSignal[];
  recipes: ModPackRecipe[];
  /** Where each picture is inside the mod: "item:fcpu" → "__fcpu__/graphics/icons/fcpu.png". */
  icons: Record<string, string>;
  /** Things worth telling the player: what was found but not used, what may not work. */
  notes: string[];
  /** How many prototypes of the game the mod changes, and which kinds: they are not imported. */
  changed: Record<string, number>;
}

const text = (v: unknown, most = 400) => (typeof v === 'string' ? v.slice(0, most) : '');
const isObject = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const NAME = /^[\w.\- ]{1,100}$/;

function fail(what: string): never {
  throw new Error(`This mod pack is damaged: ${what}.`);
}

const pairs = (v: unknown): [string, number, boolean][] =>
  (Array.isArray(v) ? v : []).slice(0, 60).flatMap((x) => (Array.isArray(x) && typeof x[0] === 'string' && Number.isFinite(x[1]) ? [[x[0].slice(0, 100), Number(x[1]), x[2] === true] as [string, number, boolean]] : []));

/** A pack from parsed data, rebuilt field by field (packs come back out of storage and from files). Throws when it is not one. */
export function readPack(v: unknown): ModPack {
  if (!isObject(v) || v.format !== 1) throw new Error('This is not a CNSim mod pack, or it was made by a newer version.');
  const m = v.mod;
  if (!isObject(m) || !NAME.test(String(m.name ?? ''))) fail('it does not say which mod it is from');
  const list = (x: unknown, most: number, what: string): any[] => {
    if (x === undefined) return [];
    if (!Array.isArray(x)) fail(`${what} is not a list`);
    return x.slice(0, most);
  };
  const entities = list(v.entities, 5000, 'entities').flatMap((e): ModPackEntity[] => {
    if (!isObject(e) || !NAME.test(String(e.name ?? ''))) return [];
    const sim = SIM_KINDS.includes(e.sim) ? e.sim : 'generic';
    return [
      {
        name: e.name,
        label: text(e.label, 120) || e.name,
        type: text(e.type, 80),
        w: Math.min(64, Math.max(1, Math.round(Number(e.w) || 1))),
        h: Math.min(64, Math.max(1, Math.round(Number(e.h) || 1))),
        category: CATEGORIES.includes(e.category) ? e.category : 'production',
        sim,
        wired: e.wired === true,
        rotatable: e.rotatable === true,
        item: typeof e.item === 'string' ? e.item.slice(0, 100) : undefined,
        scripted: e.scripted === true,
        reach: Number.isFinite(e.reach) ? Number(e.reach) : undefined
      }
    ];
  });
  const signals = list(v.signals, 20000, 'signals').flatMap((s): ModPackSignal[] =>
    isObject(s) && ['virtual', 'item', 'fluid'].includes(s.type) && NAME.test(String(s.name ?? ''))
      ? [{ type: s.type, name: s.name, label: text(s.label, 120) || s.name, stack: Number.isFinite(s.stack) ? Number(s.stack) : undefined, weight: Number.isFinite(s.weight) ? Number(s.weight) : undefined }]
      : []
  );
  const recipes = list(v.recipes, 20000, 'recipes').flatMap((r): ModPackRecipe[] =>
    isObject(r) && NAME.test(String(r.name ?? '')) ? [{ name: r.name, ingredients: pairs(r.ingredients), products: pairs(r.products), time: Number.isFinite(r.time) ? Number(r.time) : undefined }] : []
  );
  const icons: Record<string, string> = {};
  if (isObject(v.icons)) for (const [k, p] of Object.entries(v.icons).slice(0, 40000)) if (typeof p === 'string' && /^__[\w.-]+__\/[^\\]{1,300}$/.test(p) && !p.includes('..')) icons[k.slice(0, 160)] = p;
  const changed: Record<string, number> = {};
  if (isObject(v.changed)) for (const [k, n] of Object.entries(v.changed).slice(0, 300)) if (Number.isFinite(n)) changed[k.slice(0, 80)] = Number(n);
  return {
    format: 1,
    mod: {
      name: m.name,
      version: text(m.version, 40),
      title: text(m.title, 120) || m.name,
      author: text(m.author, 120),
      description: text(m.description, 600),
      factorioVersion: typeof m.factorioVersion === 'string' ? m.factorioVersion.slice(0, 20) : undefined,
      dependencies: Array.isArray(m.dependencies) ? m.dependencies.slice(0, 60).map((d: unknown) => text(d, 120)) : []
    },
    game: text(v.game, 40),
    created: Number(v.created) || 0,
    entities,
    signals,
    recipes,
    icons,
    notes: list(v.notes, 60, 'notes').map((n) => text(n, 400)),
    changed
  };
}

/** Whether a pack has anything the simulator can use. */
export const isEmptyPack = (p: ModPack) => !p.entities.length && !p.signals.length && !p.recipes.length;
