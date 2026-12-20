/**
 * Turns what a mod added to the game's prototypes into a mod pack: the entities a player can place,
 * the signals, items and recipes, with names from the mod's own English texts.
 */
import { DataRaw } from './dump.js';
import { ModSource } from './source.js';
import { ModListing } from './scan.js';
import type { EntityCategory } from '../../src/core/entity-catalog.js';
import type { ModPack, ModPackEntity, ModPackRecipe, ModPackSignal, SimKind } from '../../src/core/mods/pack.js';

type Prints = Record<string, Record<string, string>>;

const SIM: Record<string, SimKind> = {
  'constant-combinator': 'constant',
  'arithmetic-combinator': 'arithmetic',
  'decider-combinator': 'decider',
  'selector-combinator': 'selector',
  lamp: 'lamp',
  container: 'container',
  'electric-pole': 'pole',
  'display-panel': 'display',
  radar: 'radar'
};

const CATEGORY: [RegExp, EntityCategory][] = [
  [/combinator|^lamp$|display-panel|speaker/, 'logic'],
  [/^(container|logistic-container|infinity-container|linked-container|proxy-container|transport-belt|underground-belt|splitter|loader|loader-1x1|inserter|roboport)$/, 'logistics'],
  [/^(electric-pole|accumulator|boiler|generator|solar-panel|reactor|heat-pipe|burner-generator|power-switch|electric-energy-interface|fusion-reactor|fusion-generator|lightning-attractor)$/, 'power'],
  [/rail|train-stop|locomotive|wagon|^car$|spider-vehicle/, 'trains'],
  [/^(pipe|pipe-to-ground|pump|offshore-pump|storage-tank|fluid-turret|valve)$/, 'fluids'],
  [/turret|^wall$|gate|land-mine/, 'defense'],
  [/^(simple-entity|tree|cliff|fish|market|decorative)/, 'decor']
];

const ROTATABLE = /combinator|inserter|belt|splitter|loader|train-stop|signal|^pump$|display-panel|mining-drill|offshore-pump|arithmetic|decider|selector/;

const pretty = (name: string) => name.charAt(0).toUpperCase() + name.slice(1).replace(/[-_]/g, ' ');

/** The "[section] key=value" texts of the mod's English locale, by section then key. */
export function readLocale(source: ModSource): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  const files = source.files().filter((f) => /^locale\/en\/[^/]+\.cfg$/.test(f));
  for (const file of files) {
    let section = '';
    for (const raw of (source.read(file)?.toString('utf8') ?? '').split(/\r?\n/)) {
      const line = raw.replace(/^﻿/, '').trim();
      if (!line || line.startsWith(';') || line.startsWith('#')) continue;
      const head = /^\[([^\]]+)\]$/.exec(line);
      if (head) {
        section = head[1];
        continue;
      }
      const eq = line.indexOf('=');
      if (eq > 0 && section) (out[section] ??= {})[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
    }
  }
  return out;
}

/** A line of text without the markup the game's texts can carry. */
const plain = (s: string | undefined) => s?.replace(/__[A-Z_0-9]+__/g, '').replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();

/**
 * Whether the mod's runtime scripts mention an entity: anything that is not a data-stage file
 * (prototypes/, data*.lua, settings*.lua) and names it between quotes. Some mods build the name
 * from a prefix, so the quoted end of a name counts too, unless it is one of the game's own names
 * (`known`): a script naming "arithmetic-combinator" says nothing about a mod's smaller one.
 */
export function scriptedNames(source: ModSource, names: string[], known: ReadonlySet<string> = new Set()): Set<string> {
  const out = new Set<string>();
  if (!names.length) return out;
  for (const file of source.files()) {
    if (!file.endsWith('.lua') || /^(prototypes|graphics|locale|migrations)\//.test(file) || /^(data|settings)(-updates|-final-fixes)?\.lua$/.test(file)) continue;
    const bytes = source.read(file);
    if (!bytes || bytes.length > 600_000) continue;
    const text = bytes.toString('utf8');
    const quoted = new Set([...text.matchAll(/(["'])([\w-]+)\1/g)].map((m) => m[2]));
    const ends = (name: string) => [...name.matchAll(/[-_]/g)].map((m) => name.slice(m.index + 1)).filter((end) => end.length >= 8 && /[-_]/.test(end) && !known.has(end));
    for (const name of names) if (!out.has(name) && [name, ...ends(name)].some((n) => quoted.has(n))) out.add(name);
  }
  return out;
}

const iconOf = (p: any): string | undefined => {
  const path = typeof p?.icon === 'string' ? p.icon : Array.isArray(p?.icons) && typeof p.icons[0]?.icon === 'string' ? p.icons[0].icon : undefined;
  return path && /^__[\w.-]+__\//.test(path) ? path : undefined;
};

const boxSize = (p: any): [number, number] => {
  const box = p.selection_box ?? p.collision_box;
  if (!Array.isArray(box) || box.length < 2) return [1, 1];
  const [a, b] = box;
  const w = Math.abs((b[0] ?? b.x ?? 0) - (a[0] ?? a.x ?? 0));
  const h = Math.abs((b[1] ?? b.y ?? 0) - (a[1] ?? a.y ?? 0));
  return [Math.max(1, Math.round(w)), Math.max(1, Math.round(h))];
};

const amountsOf = (list: any, fluidsOnly = false): [string, number, boolean][] =>
  (Array.isArray(list) ? list : []).flatMap((x: any) => (x?.name && Number.isFinite(x.amount ?? x.amount_min) ? [[String(x.name), Number(x.amount ?? x.amount_min), x.type === 'fluid'] as [string, number, boolean]] : [])).filter(() => !fluidsOnly || true);

/**
 * The pack of one mod: `after` is the game's data with the mod, `before` fingerprints the data
 * without it (see `fingerprints`).
 */
export function buildPack(mod: ModListing, source: ModSource | undefined, after: DataRaw, afterPrints: Prints, before: Prints, game: string, now = Date.now()): ModPack {
  const isNew = (category: string, name: string) => before[category]?.[name] === undefined;
  const hasBox = (p: any) => p && (p.selection_box || p.collision_box);

  // items that place entities, in any category: the way an entity gets built
  const placing = new Map<string, string>();
  const itemsAdded: [string, any][] = [];
  for (const [category, list] of Object.entries(after)) {
    for (const [name, p] of Object.entries<any>(list)) {
      if (!p || typeof p !== 'object') continue;
      if (typeof p.place_result === 'string') placing.set(p.place_result, name);
      if (typeof p.stack_size === 'number' && isNew(category, name)) itemsAdded.push([name, p]);
    }
  }

  const locale = source ? readLocale(source) : {};
  const label = (section: string, name: string) => plain(locale[section]?.[name]) || pretty(name);
  const icons: Record<string, string> = {};
  const notes: string[] = [];

  // entities: placed by an item, and new
  const candidates: { name: string; p: any; category: string }[] = [];
  for (const [category, list] of Object.entries(after)) {
    for (const [name, p] of Object.entries<any>(list)) {
      if (hasBox(p) && isNew(category, name) && placing.has(name)) candidates.push({ name, p, category });
    }
  }
  const scripted = source ? scriptedNames(source, candidates.map((c) => c.name), new Set(Object.values(before).flatMap(Object.keys))) : new Set<string>();
  const entities: ModPackEntity[] = candidates.map(({ name, p, category }) => {
    const wired = typeof p.circuit_wire_max_distance === 'number' || typeof p.maximum_wire_distance === 'number';
    const [w, h] = boxSize(p);
    const sim = SIM[category] ?? 'generic';
    const item = placing.get(name);
    const entityIcon = iconOf(p) ?? iconOf(after.item?.[item ?? ''] ?? Object.values(after).map((l) => l[item ?? '']).find(Boolean));
    if (entityIcon) icons[`entity:${name}`] = entityIcon;
    return {
      name,
      label: label('entity-name', name) !== pretty(name) ? label('entity-name', name) : label('item-name', item ?? name),
      type: category,
      w,
      h,
      category: CATEGORY.find(([re]) => re.test(category))?.[1] ?? 'production',
      sim,
      wired,
      rotatable: ROTATABLE.test(category),
      item,
      scripted: scripted.has(name) && wired,
      reach: typeof p.circuit_wire_max_distance === 'number' ? p.circuit_wire_max_distance : typeof p.maximum_wire_distance === 'number' ? p.maximum_wire_distance : undefined
    };
  });
  const hidden = Object.entries(after).reduce((n, [category, list]) => n + Object.entries<any>(list).filter(([name, p]) => hasBox(p) && isNew(category, name) && !placing.has(name)).length, 0);
  if (hidden) notes.push(`${hidden} other entit${hidden === 1 ? 'y' : 'ies'} of this mod cannot be placed by a player (helpers it builds for itself) and are left out.`);
  for (const e of entities.filter((x) => x.scripted)) notes.push(`${e.label} (${e.name}) is moved by the mod's own scripts: it is shown and wired here, and does nothing unless a plugin for ${mod.name} knows how.`);

  // signals: virtual signals, and the items and fluids the mod adds
  const signals: ModPackSignal[] = [];
  for (const [name, p] of Object.entries<any>(after['virtual-signal'] ?? {})) {
    if (!isNew('virtual-signal', name) || p.hidden) continue;
    signals.push({ type: 'virtual', name, label: label('virtual-signal-name', name) });
    const i = iconOf(p);
    if (i) icons[`virtual:${name}`] = i;
  }
  for (const [name, p] of itemsAdded) {
    if (p.hidden) continue;
    signals.push({ type: 'item', name, label: label('item-name', name), stack: p.stack_size, weight: typeof p.weight === 'number' ? p.weight : undefined });
    const i = iconOf(p);
    if (i) icons[`item:${name}`] = i;
  }
  for (const [name, p] of Object.entries<any>(after.fluid ?? {})) {
    if (!isNew('fluid', name) || p.hidden) continue;
    signals.push({ type: 'fluid', name, label: label('fluid-name', name) });
    const i = iconOf(p);
    if (i) icons[`fluid:${name}`] = i;
  }

  // recipes: only those the mod adds
  const recipes: ModPackRecipe[] = [];
  for (const [name, p] of Object.entries<any>(after.recipe ?? {})) {
    if (!isNew('recipe', name) || p.hidden) continue;
    recipes.push({ name, ingredients: amountsOf(p.ingredients), products: amountsOf(p.results ?? (p.result ? [{ name: p.result, amount: p.result_count ?? 1 }] : [])), time: typeof p.energy_required === 'number' ? p.energy_required : undefined });
  }

  // what the mod changes of the game's own, by kind
  const changedCount: Record<string, number> = {};
  for (const [category, row] of Object.entries(afterPrints)) {
    for (const [name, print] of Object.entries(row)) if (before[category]?.[name] !== undefined && before[category][name] !== print) changedCount[category] = (changedCount[category] ?? 0) + 1;
  }
  return {
    format: 1,
    mod: {
      name: mod.name,
      version: mod.version,
      title: mod.title,
      author: mod.author,
      description: mod.description,
      factorioVersion: mod.factorioVersion,
      dependencies: mod.dependencies
    },
    game,
    created: now,
    entities,
    signals,
    recipes,
    icons,
    notes,
    changed: changedCount
  };
}
