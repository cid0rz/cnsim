/**
 * What the board knows from imported mods. A pack adds entities to the catalogue, signals to the
 * pickers, items and recipes to the build data and pictures to the icons; a driver (plugin) gives
 * the entities of a mod whose scripts move them the behaviour those scripts would give. Applying a
 * pack is replaced by applying it again, and undone by removing it.
 */
import { catalogEntry, CatalogEntry, registerCatalogEntries, unregisterCatalogEntries } from '../entity-catalog.js';
import { Direction, BaseEntity } from '../entities/base-entity.js';
import { ConstantCombinator } from '../entities/constant-combinator.js';
import { ArithmeticCombinator } from '../entities/arithmetic-combinator.js';
import { DeciderCombinator } from '../entities/decider-combinator.js';
import { SelectorCombinator } from '../entities/selector-combinator.js';
import { SmallLamp } from '../entities/small-lamp.js';
import { DisplayPanel } from '../entities/display-panel.js';
import { StorageChest } from '../entities/storage-chest.js';
import { GenericEntity, PowerPole, Radar } from '../entities/passive.js';
import { ModPack, ModPackEntity } from './pack.js';
import { ENTITY_ITEMS, ENTITY_SIZES } from '../types/build-data.js';
import { RECIPES } from '../types/recipe-data.js';
import { ITEM_DATA } from '../types/game-data.js';
import { DEFAULT_ITEM_WEIGHT, ITEM_STACK_SIZES, ITEM_WEIGHTS, registerSignalEntries, unregisterSignalEntries, SignalCatalogEntry } from '../types/signal-catalog.js';
import { setModIcons } from '../../assets/factorio-icons.js';

export type EntityFactory = (id: number, position: { x: number; y: number }, direction: Direction) => BaseEntity;

/** A plugin that knows what the scripts of a mod do with its entities. */
export interface Driver {
  /** The name of the mod it stands for, as in the mod's info.json. */
  mod: string;
  /** A way to build each entity of the mod it can stand for, by entity name. */
  entities: Record<string, EntityFactory>;
}

const drivers = new Map<string, Driver>();
/** The player's own plugins, which stand over the app's for the entities they name. */
const userDrivers = new Map<string, Driver>();
const applied = new Map<string, ModPack>();
const factories = new Map<string, EntityFactory>();
/** What applying a pack put in the shared tables, to take it out again. */
const touched = new Map<string, { items: string[]; sizes: string[]; recipes: string[]; entityItems: string[] }>();

export function registerDriver(driver: Driver): void {
  drivers.set(driver.mod, driver);
  const pack = applied.get(driver.mod);
  if (pack) applyPack(pack); // a plugin that arrives after its mod was imported
}

export function registerUserDriver(driver: Driver): void {
  userDrivers.set(driver.mod, driver);
  const pack = applied.get(driver.mod);
  if (pack) applyPack(pack);
}

export function unregisterUserDriver(mod: string): void {
  if (!userDrivers.delete(mod)) return;
  const pack = applied.get(mod);
  if (pack) applyPack(pack);
}

export function driverFor(mod: string): Driver | undefined {
  const own = userDrivers.get(mod);
  const app = drivers.get(mod);
  return own && app ? { mod, entities: { ...app.entities, ...own.entities } } : (own ?? app);
}
export const appliedPacks = (): ModPack[] => [...applied.values()];
export const isFromMod = (name: string): string | undefined => catalogEntry(name)?.mod;
export const modEntityFactory = (name: string): EntityFactory | undefined => factories.get(name);

/** Whether a plugin stands for the entity, which then does what the mod's scripts do. */
export function hasBehaviour(mod: string, entity: string): boolean {
  return !!driverFor(mod)?.entities[entity];
}

function factoryOf(mod: string, e: ModPackEntity): EntityFactory {
  const driver = driverFor(mod)?.entities[e.name];
  if (driver) {
    if (!userDrivers.get(mod)?.entities[e.name]) return driver;
    // a player's plugin says what the entity does; what it looks like to wires comes from the mod
    return (id, position, direction) => {
      const made = driver(id, position, direction);
      if (made instanceof GenericEntity) made.combinatorLike = /combinator$/.test(e.type);
      return made;
    };
  }
  const placeholder: EntityFactory = (id, position, direction) => {
    const g = new GenericEntity(id, e.name, position, direction);
    g.combinatorLike = /combinator$/.test(e.type);
    return g;
  };
  // an entity the mod's own scripts move: only a plugin can say what it does
  if (e.scripted) return placeholder;
  switch (e.sim) {
    case 'constant':
      return (id, p, d) => new ConstantCombinator(id, p, d, undefined, e.name);
    case 'arithmetic':
      return (id, p, d) => new ArithmeticCombinator(id, p, d, undefined, e.name);
    case 'decider':
      return (id, p, d) => new DeciderCombinator(id, p, d, undefined, e.name);
    case 'selector':
      return (id, p, d) => new SelectorCombinator(id, p, d, undefined, e.name);
    case 'lamp':
      return (id, p, d) => new SmallLamp(id, p, d, undefined, e.name);
    case 'display':
      return (id, p, d) => new DisplayPanel(id, p, d, undefined, e.name);
    case 'radar':
      return (id, p, d) => new Radar(id, p, d, e.name);
    case 'container':
      return (id, p, d) => new StorageChest(id, p, d, [], e.name);
    case 'pole':
      return (id, p, d) => new PowerPole(id, p, d, e.name);
    default:
      return placeholder;
  }
}

const SIM_TEXT: Record<string, string> = {
  constant: 'Outputs configured signals',
  arithmetic: 'Arithmetic on signals',
  decider: 'Conditional output',
  selector: 'Select / count / random / stack size',
  lamp: 'Lights up on a condition',
  display: 'Shows icon / text on a condition',
  radar: 'Wireless channel shared by all radars',
  container: 'Contents as signals',
  pole: 'Wire junction'
};

/** Puts a pack's contents where the rest of the app looks. */
export function applyPack(pack: ModPack): void {
  removePack(pack.mod.name);
  const mod = pack.mod.name;
  applied.set(mod, pack);

  const entries: CatalogEntry[] = pack.entities.map((e) => {
    const behaves = !e.scripted || hasBehaviour(mod, e.name);
    factories.set(e.name, factoryOf(mod, e));
    return {
      name: e.name,
      label: e.label,
      w: e.w,
      h: e.h,
      category: e.category,
      cn: e.wired ? (e.scripted ? (behaves ? 'Its signals come from a plugin' : "Moved by the mod's scripts: a wired placeholder") : SIM_TEXT[e.sim] ?? 'Wired placeholder from the mod') : undefined,
      rotatable: e.rotatable,
      simulated: hasBehaviour(mod, e.name) || (behaves && e.sim !== 'generic') ? true : undefined,
      hidden: !e.wired,
      mod
    };
  });
  registerCatalogEntries(entries);

  const signalEntries: SignalCatalogEntry[] = pack.signals.map((s) => ({
    id: { type: s.type, name: s.name },
    label: s.label,
    category: s.type,
    colorHex: s.type === 'virtual' ? '#a78bfa' : s.type === 'fluid' ? '#38bdf8' : '#a1a1aa',
    iconText: s.label.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 3) || s.name.slice(0, 3),
    mod
  }));
  registerSignalEntries(signalEntries);

  const done = { items: [] as string[], sizes: [] as string[], recipes: [] as string[], entityItems: [] as string[] };
  for (const s of pack.signals) {
    if (s.type !== 'item' || ITEM_DATA[s.name]) continue;
    ITEM_DATA[s.name] = [s.stack ?? 50, s.weight ?? DEFAULT_ITEM_WEIGHT];
    ITEM_STACK_SIZES[s.name] = s.stack ?? 50;
    ITEM_WEIGHTS[s.name] = s.weight ?? DEFAULT_ITEM_WEIGHT;
    done.items.push(s.name);
  }
  for (const e of pack.entities) {
    if (!ENTITY_SIZES[e.name]) {
      ENTITY_SIZES[e.name] = [e.w, e.h];
      done.sizes.push(e.name);
    }
    if (e.item && !ENTITY_ITEMS[e.name]) {
      ENTITY_ITEMS[e.name] = [e.item, 1];
      done.entityItems.push(e.name);
    }
  }
  for (const r of pack.recipes) {
    if (RECIPES[r.name]) continue;
    RECIPES[r.name] = [r.ingredients.map(([n, a, f]) => (f ? [n, a, true] : [n, a])), r.products.map(([n, a, f]) => (f ? [n, a, true] : [n, a]))] as (typeof RECIPES)[string];
    done.recipes.push(r.name);
  }
  touched.set(mod, done);

  // pictures: where the app's server gives each of them
  const icons: Record<string, string> = {};
  for (const [key, path] of Object.entries(pack.icons)) icons[key] = `/mods/api/icon?path=${encodeURIComponent(path)}`;
  setModIcons(mod, icons);
}

/** Takes a mod's entities, signals, items and pictures away. */
export function removePack(mod: string): void {
  if (!applied.has(mod)) return;
  const pack = applied.get(mod)!;
  for (const e of pack.entities) factories.delete(e.name);
  unregisterCatalogEntries(mod);
  unregisterSignalEntries(mod);
  const t = touched.get(mod);
  if (t) {
    for (const n of t.items) {
      delete ITEM_DATA[n];
      delete ITEM_STACK_SIZES[n];
      delete ITEM_WEIGHTS[n];
    }
    for (const n of t.sizes) delete ENTITY_SIZES[n];
    for (const n of t.entityItems) delete ENTITY_ITEMS[n];
    for (const n of t.recipes) delete RECIPES[n];
  }
  touched.delete(mod);
  setModIcons(mod, null);
  applied.delete(mod);
}
