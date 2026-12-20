/**
 * What a plugin may ask about the game: how many of an item make a stack, and what recipes take and
 * make. The tables are the app's own (the game's, plus those of the imported mods); what is handed
 * out is a copy, so a plugin cannot change them.
 */
import { RECIPES, RecipePart } from '../types/recipe-data.js';
import { ITEM_STACK_SIZES } from '../types/signal-catalog.js';

export interface PluginRecipe {
  /** Amounts by "type:name": 'item:iron-plate', 'fluid:water'. */
  ingredients: Record<string, number>;
  products: Record<string, number>;
}

export interface PluginData {
  /** How many of the item make a stack. Nothing for what is not an item. */
  stackSize: (signal: string) => number | undefined;
  /** A recipe by its name (or "recipe:name"). */
  recipe: (name: string) => PluginRecipe | undefined;
  /** The names of the recipes that make an item or a fluid. */
  recipesFor: (signal: string) => string[];
}

/** "item:iron-plate:rare", "item:iron-plate" or "iron-plate". */
const read = (signal: string) => {
  const parts = String(signal).split(':');
  return parts.length > 1 ? { type: parts[0], name: parts[1] } : { type: undefined, name: parts[0] };
};

const amounts = (list: RecipePart[]) => {
  const out: Record<string, number> = {};
  for (const [name, amount, fluid] of list) out[`${fluid ? 'fluid' : 'item'}:${name}`] = amount;
  return out;
};

export const pluginData: PluginData = Object.freeze({
  stackSize(signal: string) {
    const { type, name } = read(signal);
    return (!type || type === 'item') && Object.hasOwn(ITEM_STACK_SIZES, name) ? ITEM_STACK_SIZES[name] : undefined;
  },
  recipe(name: string) {
    const key = read(name).name;
    if (!Object.hasOwn(RECIPES, key)) return undefined;
    const [ingredients, products] = RECIPES[key];
    return { ingredients: amounts(ingredients), products: amounts(products) };
  },
  recipesFor(signal: string) {
    const { type, name } = read(signal);
    return Object.keys(RECIPES).filter((r) => RECIPES[r][1].some(([n, , fluid]) => n === name && (!type || type === (fluid ? 'fluid' : 'item'))));
  }
});
