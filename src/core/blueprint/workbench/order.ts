/** An order: the items still wanted for a blueprint, as a constant combinator a factory can read. */
import { ConstantCombinator, ConstantSection } from '../../entities/constant-combinator.js';
import { encodeBlueprintString } from '../decoder.js';
import { BlueprintData, exportBlueprint } from '../serialize.js';
import { Contents, partKey } from './contents.js';
import { breakdown, isFluid, ORE_LEVEL, PLATE_LEVEL, recipeFor } from './ingredients.js';

export interface OrderOptions {
  copies: number;
  excluded: string[];
  /** Added by hand, on top of the copies. */
  extras: { item: string; quality: string; count: number }[];
  /** Whether to order what the blueprint asks to have stored in chests, wagons and turrets. */
  stored: boolean;
  /** Stock already there, per part key: subtracted. */
  have: Record<string, number>;
  /** What is crafted at the other end and not sent ready: nothing, or everything above a level. */
  level: 'items' | 'plates' | 'ores';
  /** Items switched by hand: true to craft, false to send. */
  craft: Record<string, boolean>;
}

export const NO_ORDER_CHANGES: OrderOptions = { copies: 1, excluded: [], extras: [], stored: true, have: {}, level: 'items', craft: {} };

export interface OrderLine {
  key: string;
  item: string;
  quality: string;
  /** For the copies and extras, before stock. */
  needed: number;
  /** What goes on the order. */
  count: number;
  excluded: boolean;
}

const MOST = 2 ** 31 - 1;
/** A constant combinator section holds this many signals in the game. */
export const SECTION_SIZE = 1000;

type Wanted = { item: string; quality: string; needed: number };

/** What the copies and the hand-made additions call for, before stock. */
function wantedOf(contents: Contents, options: OrderOptions): Map<string, Wanted> {
  const needed = new Map<string, { item: string; quality: string; needed: number }>();
  const add = (item: string, quality: string, count: number) => {
    const key = partKey(item, quality);
    const line = needed.get(key) ?? { item, quality, needed: 0 };
    line.needed += count;
    needed.set(key, line);
  };
  for (const r of contents.rows) {
    const count = r.count - (options.stored ? 0 : r.from.stored);
    if (count > 0) add(r.item, r.quality, count * Math.max(0, options.copies));
  }
  for (const x of options.extras) add(x.item, x.quality, x.count);
  return needed;
}

export function orderLines(contents: Contents, options: OrderOptions): OrderLine[] {
  const excluded = new Set(options.excluded);
  return [...wantedOf(contents, options)].map(([key, l]) => {
    const total = Math.min(MOST, Math.max(0, l.needed));
    return { key, ...l, needed: total, excluded: excluded.has(key), count: excluded.has(key) ? 0 : Math.max(0, total - (options.have[key] ?? 0)) };
  });
}

export interface CraftLine {
  key: string;
  item: string;
  quality: string;
  needed: number;
  /** Beyond the stock. */
  toCraft: number;
  crafts: number;
}

export interface OrderPlan {
  /** What goes on the order. */
  send: OrderLine[];
  /** What is made at the other end from what is sent. */
  craft: CraftLine[];
  /** Fluids the crafting takes, which no order combinator carries. */
  fluids: { item: string; amount: number }[];
}

/** Whether an item is crafted at the other end under these options. */
export function isCrafted(options: Pick<OrderOptions, 'level' | 'craft'>, item: string): boolean {
  if (isFluid(item) || !recipeFor(item)) return false;
  if (Object.hasOwn(options.craft, item)) return options.craft[item];
  return options.level !== 'items' && !(options.level === 'plates' ? PLATE_LEVEL : ORE_LEVEL).includes(item);
}

/** The order after deciding what to craft: each quality is made from parts of its own quality. */
export function orderPlan(contents: Contents, options: OrderOptions): OrderPlan {
  const excluded = new Set(options.excluded);
  const byQuality = new Map<string, Wanted[]>();
  for (const w of wantedOf(contents, options).values()) byQuality.set(w.quality, [...(byQuality.get(w.quality) ?? []), w]);
  const plan: OrderPlan = { send: [], craft: [], fluids: [] };
  const fluids = new Map<string, number>();
  for (const [quality, wanted] of byQuality) {
    const result = breakdown(
      // an item left out takes its ingredients with it
      wanted.map((w) => ({ item: w.item, amount: excluded.has(partKey(w.item, quality)) && isCrafted(options, w.item) ? 0 : w.needed })),
      (item) => !isCrafted(options, item) || excluded.has(partKey(item, quality)),
      (item) => options.have[partKey(item, quality)] ?? 0
    );
    for (const w of wanted) {
      const key = partKey(w.item, quality);
      // left out and crafted: no step shows it, yet it must stay listed to be put back
      if (excluded.has(key) && isCrafted(options, w.item)) plan.craft.push({ key, item: w.item, quality, needed: w.needed, toCraft: 0, crafts: 0 });
    }
    for (const i of result.inputs) {
      if (i.fluid) {
        fluids.set(i.item, (fluids.get(i.item) ?? 0) + i.amount);
        continue;
      }
      const key = partKey(i.item, quality);
      const needed = Math.min(MOST, Math.ceil(i.needed - 1e-9));
      const out = excluded.has(key);
      plan.send.push({ key, item: i.item, quality, needed, excluded: out, count: out ? 0 : Math.min(MOST, Math.max(0, Math.ceil(i.amount - 1e-9))) });
    }
    for (const step of result.steps) {
      const key = partKey(step.item, quality);
      const needed = Math.ceil(step.needed - 1e-9);
      plan.craft.push({ key, item: step.item, quality, needed, toCraft: Math.max(0, needed - (options.have[key] ?? 0)), crafts: step.crafts });
    }
  }
  plan.fluids = [...fluids].map(([item, amount]) => ({ item, amount: Math.ceil(amount - 1e-9) }));
  return plan;
}

export function orderBlueprint(lines: OrderLine[], label = 'Order'): BlueprintData {
  const wanted = lines.filter((l) => l.count > 0);
  const sections: ConstantSection[] = [];
  for (let at = 0; at < wanted.length; at += SECTION_SIZE) {
    sections.push({
      enabled: true,
      filters: wanted.slice(at, at + SECTION_SIZE).map((l) => ({
        signal: l.quality === 'normal' ? { type: 'item' as const, name: l.item } : { type: 'item' as const, name: l.item, quality: l.quality },
        count: l.count
      }))
    });
  }
  const combinator = new ConstantCombinator(1, { x: 0.5, y: 0.5 }, 0, sections);
  combinator.customName = label;
  return exportBlueprint([combinator], [], { label });
}

export const orderString = (lines: OrderLine[], label?: string): string => encodeBlueprintString({ blueprint: orderBlueprint(lines, label) });
