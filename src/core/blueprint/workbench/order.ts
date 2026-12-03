/** An order: the items still wanted for a blueprint, as a constant combinator a factory can read. */
import { ConstantCombinator, ConstantSection } from '../../entities/constant-combinator.js';
import { encodeBlueprintString } from '../decoder.js';
import { BlueprintData, exportBlueprint } from '../serialize.js';
import { Contents, partKey } from './contents.js';

export interface OrderOptions {
  copies: number;
  excluded: string[];
  /** Added by hand, on top of the copies. */
  extras: { item: string; quality: string; count: number }[];
  /** Whether to order what the blueprint asks to have stored in chests, wagons and turrets. */
  stored: boolean;
  /** Stock already there, per part key: subtracted. */
  have: Record<string, number>;
}

export const NO_ORDER_CHANGES: OrderOptions = { copies: 1, excluded: [], extras: [], stored: true, have: {} };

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

export function orderLines(contents: Contents, options: OrderOptions): OrderLine[] {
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
  const excluded = new Set(options.excluded);
  return [...needed].map(([key, l]) => {
    const total = Math.min(MOST, Math.max(0, l.needed));
    return { key, ...l, needed: total, excluded: excluded.has(key), count: excluded.has(key) ? 0 : Math.max(0, total - (options.have[key] ?? 0)) };
  });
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
