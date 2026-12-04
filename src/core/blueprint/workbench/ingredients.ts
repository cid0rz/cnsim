/** What the items of a list are made from, following the game's recipes. */
import { RECIPES, RecipePart } from '../../types/recipe-data.js';

export interface Need {
  item: string;
  amount: number;
}

export interface Step {
  item: string;
  recipe: string;
  /** How much of the item is needed, and the whole crafts that make at least that. */
  needed: number;
  crafts: number;
  made: number;
}

export interface Breakdown {
  /** What has to come from outside, fluids marked: `needed` in all, `amount` of it beyond the stock. */
  inputs: (Need & { fluid: boolean; needed: number })[];
  /** What is crafted, the ordered items first and their parts after them. */
  steps: Step[];
}

/** Where the factory starts: these are brought in and not crafted. */
export const PLATE_LEVEL = [
  'iron-plate', 'copper-plate', 'steel-plate', 'plastic-bar', 'stone', 'stone-brick', 'coal', 'wood', 'iron-ore', 'copper-ore', 'uranium-ore',
  'uranium-235', 'uranium-238', 'sulfur', 'tungsten-plate', 'holmium-plate', 'carbon-fiber', 'lithium-plate', 'quantum-processor', 'superconductor', 'supercapacitor', 'bioflux', 'ice', 'calcite', 'carbon', 'tungsten-carbide'
];
export const ORE_LEVEL = ['iron-ore', 'copper-ore', 'stone', 'coal', 'wood', 'uranium-ore', 'uranium-235', 'uranium-238', 'tungsten-ore', 'calcite', 'holmium-ore', 'scrap', 'ice', 'carbon', 'spoilage', 'yumako', 'jellynut'];

const FLUIDS = new Set(Object.values(RECIPES).flatMap(([a, b]) => [...a, ...b]).filter((p) => p[2]).map((p) => p[0]));
export const isFluid = (name: string) => FLUIDS.has(name);

const makes = (recipe: [RecipePart[], RecipePart[]], item: string) => recipe[1].find((p) => p[0] === item);

/** The recipe used for an item: the one of its own name, else the only simple one. */
export function recipeFor(item: string): string | undefined {
  // a recipe that needs its own product only grows what you already have
  const usable = (name: string) => !RECIPES[name][0].some((p) => p[0] === item) && !!makes(RECIPES[name], item);
  if (Object.hasOwn(RECIPES, item) && usable(item)) return item;
  const others = Object.keys(RECIPES).filter((name) => {
    if (/barrel|crushing|reprocessing|cultivation/.test(name)) return false;
    return RECIPES[name][1].length === 1 && RECIPES[name][1][0][0] === item && usable(name);
  });
  return others.length === 1 ? others[0] : undefined;
}

/**
 * Totals down to what is `bought`. Each item is rounded up to whole crafts once, for all that need it.
 * What is in `stock` is taken off first. Fluids are brought in. Productivity and quality are not counted.
 */
export function breakdown(wanted: Need[], bought: Iterable<string> | ((item: string) => boolean), stock: (item: string) => number = () => 0): Breakdown {
  const set = typeof bought === 'function' ? undefined : new Set(bought);
  const stop = set ? (item: string) => set.has(item) : (bought as (item: string) => boolean);
  const recipes = new Map<string, string | undefined>();
  // items in the order they can be worked out: everything that needs one comes before it
  const order: string[] = [];
  const state = new Map<string, 'open' | 'done'>();
  const cut = new Set<string>();
  const visit = (item: string) => {
    if (state.has(item)) return;
    state.set(item, 'open');
    const recipe = stop(item) || isFluid(item) ? undefined : recipeFor(item);
    recipes.set(item, recipe);
    for (const [part] of recipe ? RECIPES[recipe][0] : []) {
      // a recipe that needs what it is making: bring that part in
      if (state.get(part) === 'open') cut.add(`${item}>${part}`);
      else visit(part);
    }
    state.set(item, 'done');
    order.unshift(item);
  };
  for (const w of wanted) visit(w.item);

  const demand = new Map<string, number>();
  const outside = new Map<string, number>();
  const add = (map: Map<string, number>, item: string, amount: number) => map.set(item, (map.get(item) ?? 0) + amount);
  for (const w of wanted) if (w.amount > 0) add(demand, w.item, w.amount);

  const steps: Step[] = [];
  for (const item of order) {
    const needed = demand.get(item);
    if (!needed) continue;
    const recipe = recipes.get(item);
    if (!recipe) {
      add(outside, item, needed);
      continue;
    }
    const missing = Math.max(0, needed - Math.max(0, stock(item)));
    const [ingredients] = RECIPES[recipe];
    const each = makes(RECIPES[recipe], item)![1];
    const crafts = Math.ceil(missing / each - 1e-9) || 0;
    steps.push({ item, recipe, needed, crafts, made: crafts * each });
    for (const [part, amount] of crafts ? ingredients : []) add(cut.has(`${item}>${part}`) ? outside : demand, part, amount * crafts);
  }
  return {
    inputs: [...outside]
      .map(([item, needed]) => ({ item, needed, amount: Math.max(0, needed - (isFluid(item) ? 0 : Math.max(0, stock(item)))), fluid: isFluid(item) }))
      .sort((a, b) => Number(a.fluid) - Number(b.fluid) || b.needed - a.needed),
    steps
  };
}
