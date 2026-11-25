import { SignalID, SignalType, signalKey } from './signal.js';

export interface SignalCatalogEntry {
  id: SignalID;
  label: string;
  category: 'wildcard' | 'virtual' | 'item' | 'fluid';
  colorHex: string;
  iconText: string;
}

const v = (name: string, label: string, colorHex: string, iconText: string): SignalCatalogEntry => ({
  id: { type: 'virtual', name },
  label,
  category: 'virtual',
  colorHex,
  iconText
});

/** [name, label, icon, color, stack size] */
const ITEMS: [string, string, string, string, number][] = [
  ['iron-ore', 'Iron ore', 'FeO', '#7c8a9c', 50],
  ['copper-ore', 'Copper ore', 'CuO', '#c2622d', 50],
  ['stone', 'Stone', 'Stn', '#a8a29e', 50],
  ['coal', 'Coal', 'C', '#3f3f46', 50],
  ['wood', 'Wood', 'Wd', '#a16207', 100],
  ['uranium-ore', 'Uranium ore', 'UO', '#65a30d', 50],
  ['iron-plate', 'Iron plate', 'Fe', '#94a3b8', 100],
  ['copper-plate', 'Copper plate', 'Cu', '#f97316', 100],
  ['steel-plate', 'Steel plate', 'St', '#cbd5e1', 100],
  ['stone-brick', 'Stone brick', 'Brk', '#d6d3d1', 100],
  ['plastic-bar', 'Plastic bar', 'Pl', '#f1f5f9', 100],
  ['sulfur', 'Sulfur', 'S', '#facc15', 50],
  ['battery', 'Battery', 'Bat', '#a3e635', 200],
  ['copper-cable', 'Copper cable', 'Cbl', '#fb923c', 200],
  ['iron-gear-wheel', 'Iron gear wheel', 'Gr', '#9ca3af', 100],
  ['iron-stick', 'Iron stick', 'Stk', '#9ca3af', 100],
  ['electronic-circuit', 'Electronic circuit', 'GC', '#22c55e', 200],
  ['advanced-circuit', 'Advanced circuit', 'RC', '#ef4444', 200],
  ['processing-unit', 'Processing unit', 'BC', '#3b82f6', 100],
  ['engine-unit', 'Engine unit', 'Eng', '#78716c', 50],
  ['electric-engine-unit', 'Electric engine unit', 'EEn', '#0ea5e9', 50],
  ['flying-robot-frame', 'Flying robot frame', 'Frm', '#64748b', 50],
  ['low-density-structure', 'Low density structure', 'LDS', '#eab308', 50],
  ['rocket-fuel', 'Rocket fuel', 'RF', '#f43f5e', 20],
  ['solid-fuel', 'Solid fuel', 'SF', '#57534e', 50],
  ['uranium-235', 'Uranium-235', '235', '#84cc16', 100],
  ['uranium-238', 'Uranium-238', '238', '#4d7c0f', 100],
  ['uranium-fuel-cell', 'Uranium fuel cell', 'UFC', '#a3e635', 50],
  ['automation-science-pack', 'Automation science pack', 'SP1', '#ef4444', 200],
  ['logistic-science-pack', 'Logistic science pack', 'SP2', '#22c55e', 200],
  ['military-science-pack', 'Military science pack', 'SPM', '#71717a', 200],
  ['chemical-science-pack', 'Chemical science pack', 'SP3', '#38bdf8', 200],
  ['production-science-pack', 'Production science pack', 'SP4', '#a855f7', 200],
  ['utility-science-pack', 'Utility science pack', 'SP5', '#facc15', 200],
  ['space-science-pack', 'Space science pack', 'SPS', '#f4f4f5', 2000],
  ['transport-belt', 'Transport belt', 'Blt', '#eab308', 100],
  ['inserter', 'Inserter', 'Ins', '#eab308', 50],
  ['assembling-machine-1', 'Assembling machine 1', 'AM1', '#a1a1aa', 50],
  ['electric-mining-drill', 'Electric mining drill', 'Drl', '#3b82f6', 50],
  ['stone-furnace', 'Stone furnace', 'Fur', '#a8a29e', 50],
  ['pipe', 'Pipe', 'Pip', '#9ca3af', 100],
  ['rail', 'Rail', 'Rl', '#78716c', 100],
  ['firearm-magazine', 'Firearm magazine', 'Mag', '#eab308', 200],
  ['piercing-rounds-magazine', 'Piercing rounds magazine', 'PRM', '#ef4444', 200],
  ['grenade', 'Grenade', 'Gnd', '#4d7c0f', 100],
  ['repair-pack', 'Repair pack', 'Rep', '#ef4444', 100],
  ['construction-robot', 'Construction robot', 'CRb', '#f97316', 50],
  ['logistic-robot', 'Logistic robot', 'LRb', '#a855f7', 50],
  ['small-lamp', 'Small lamp', 'Lmp', '#fde68a', 50],
  ['constant-combinator', 'Constant combinator', 'CC', '#94a3b8', 50],
  ['arithmetic-combinator', 'Arithmetic combinator', 'AC', '#94a3b8', 50],
  ['decider-combinator', 'Decider combinator', 'DC', '#94a3b8', 50],
  ['selector-combinator', 'Selector combinator', 'SC', '#94a3b8', 50],
  ['red-wire', 'Red wire', 'RW', '#ef4444', 200],
  ['green-wire', 'Green wire', 'GW', '#22c55e', 200],
  ['satellite', 'Satellite', 'Sat', '#e5e7eb', 1]
];

/**
 * Item weights in game units (1 kg = 1000, a rocket lifts 1 000 000), read from the base game's
 * item prototypes. Items without an explicit weight use the default; crafted items whose weight
 * the game derives from their recipe are approximated here.
 */
export const DEFAULT_ITEM_WEIGHT = 100;
export const ROCKET_LIFT_WEIGHT = 1_000_000;
export const ITEM_WEIGHTS: Record<string, number> = {
  wood: 2000, coal: 2000, stone: 2000, 'iron-ore': 2000, 'copper-ore': 2000, 'uranium-ore': 5000,
  'iron-plate': 1000, 'copper-plate': 1000, 'stone-brick': 2000, 'steel-plate': 2500,
  'copper-cable': 250, 'iron-stick': 500, pipe: 5000, 'engine-unit': 2500, 'solid-fuel': 1000, 'rocket-fuel': 10000,
  grenade: 10000, sulfur: 1000, 'plastic-bar': 500, explosives: 2000, 'low-density-structure': 5000,
  'uranium-235': 50000, 'uranium-238': 50000, 'uranium-fuel-cell': 100000, 'firearm-magazine': 10000,
  'piercing-rounds-magazine': 20000, 'automation-science-pack': 1000, 'logistic-science-pack': 1000,
  'military-science-pack': 1000, 'chemical-science-pack': 1000, 'production-science-pack': 1000,
  'utility-science-pack': 1000, 'space-science-pack': 1000, satellite: 1_000_000, roboport: 100000,
  'selector-combinator': 20000, 'electric-furnace': 20000, 'bulk-inserter': 20000, 'express-transport-belt': 10000
};

export const ITEM_STACK_SIZES: Record<string, number> = Object.fromEntries(ITEMS.map((i) => [i[0], i[4]]));

const FLUIDS: [string, string, string, string][] = [
  ['water', 'Water', 'H₂O', '#0ea5e9'],
  ['steam', 'Steam', 'Stm', '#e2e8f0'],
  ['crude-oil', 'Crude oil', 'Oil', '#52525b'],
  ['heavy-oil', 'Heavy oil', 'HO', '#d97706'],
  ['light-oil', 'Light oil', 'LO', '#fbbf24'],
  ['petroleum-gas', 'Petroleum gas', 'PG', '#a855f7'],
  ['lubricant', 'Lubricant', 'Lub', '#22c55e'],
  ['sulfuric-acid', 'Sulfuric acid', 'Acd', '#facc15']
];

/** Remaining virtual signals of the base game: [name, label, fallback glyph]. */
const EXTRA_VIRTUAL: [string, string, string][] = [
  ['signal-no-entry', 'No entry', '⛔'], ['signal-heart', 'Heart', '♥'], ['signal-star', 'Star', '★'],
  ['signal-lightning', 'Lightning', '⚡'], ['signal-fire', 'Fire', '🔥'], ['signal-snowflake', 'Snowflake', '❄'],
  ['signal-sun', 'Sun', '☀'], ['signal-moon', 'Moon', '☾'], ['signal-hourglass', 'Hourglass', '⌛'],
  ['signal-clock', 'Clock', '◷'], ['signal-alarm', 'Alarm', '⏰'], ['signal-lock', 'Lock', '🔒'],
  ['signal-unlock', 'Unlock', '🔓'], ['signal-skull', 'Skull', '☠'], ['signal-ghost', 'Ghost', '👻'],
  ['signal-battery-full', 'Battery full', '▮'], ['signal-battery-mid-level', 'Battery half', '▯'], ['signal-battery-low', 'Battery low', '▫'],
  ['signal-thermometer-blue', 'Cold', '🌡'], ['signal-thermometer-red', 'Hot', '🌡'], ['signal-radioactivity', 'Radioactivity', '☢'],
  ['signal-explosion', 'Explosion', '✸'], ['signal-damage', 'Damage', '✚'], ['signal-weapon', 'Weapon', '⚔'],
  ['signal-speed', 'Speed', '»'], ['signal-fuel', 'Fuel', '⛽'], ['signal-liquid', 'Liquid', '💧'],
  ['signal-science-pack', 'Science', '⚗'], ['signal-mining', 'Mining', '⛏'], ['signal-recycle', 'Recycle', '♻'],
  ['signal-trash-bin', 'Trash bin', '🗑'], ['signal-white-flag', 'White flag', '⚐'], ['signal-map-marker', 'Map marker', '⚑'],
  ['signal-plus', 'Plus', '+'], ['signal-minus', 'Minus', '−'], ['signal-multiplication', 'Multiply', '×'],
  ['signal-division', 'Divide', '÷'], ['signal-percent', 'Percent', '%'], ['signal-equal', 'Equal', '='],
  ['signal-not-equal', 'Not equal', '≠'], ['signal-less-than', 'Less than', '<'], ['signal-greater-than', 'Greater than', '>'],
  ['signal-less-than-or-equal-to', 'Less or equal', '≤'], ['signal-greater-than-or-equal-to', 'Greater or equal', '≥'],
  ['signal-exclamation-mark', 'Exclamation', '!'], ['signal-question-mark', 'Question', '?'], ['signal-comma', 'Comma', ','],
  ['signal-colon', 'Colon', ':'], ['signal-slash', 'Slash', '/'], ['signal-ampersand', 'Ampersand', '&'],
  ['signal-number-sign', 'Number sign', '#'], ['signal-left-parenthesis', 'Left parenthesis', '('], ['signal-right-parenthesis', 'Right parenthesis', ')'],
  ['signal-left-square-bracket', 'Left bracket', '['], ['signal-right-square-bracket', 'Right bracket', ']'],
  ['signal-apostrophe', 'Apostrophe', "'"], ['signal-quotation-mark', 'Quotation mark', '"'], ['signal-circumflex-accent', 'Circumflex', '^'],
  ['signal-letter-dot', 'Letter dot', '.'], ['signal-input', 'Input', '⇥'], ['signal-output', 'Output', '⇤'],
  ['signal-item-parameter', 'Item parameter', 'P'], ['signal-fluid-parameter', 'Fluid parameter', 'P'],
  ['signal-fuel-parameter', 'Fuel parameter', 'P'], ['signal-signal-parameter', 'Signal parameter', 'P']
];

export const SIGNAL_CATALOG: SignalCatalogEntry[] = [
  { id: { type: 'virtual', name: 'signal-each' }, label: 'Each', category: 'wildcard', colorHex: '#eab308', iconText: '✱' },
  { id: { type: 'virtual', name: 'signal-anything' }, label: 'Anything', category: 'wildcard', colorHex: '#22c55e', iconText: '∃' },
  { id: { type: 'virtual', name: 'signal-everything' }, label: 'Everything', category: 'wildcard', colorHex: '#ef4444', iconText: '∀' },
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => v(`signal-${l}`, `Signal ${l}`, '#38bdf8', l)),
  ...'0123456789'.split('').map((d) => v(`signal-${d}`, `Signal ${d}`, '#f59e0b', d)),
  v('signal-red', 'Red', '#ef4444', '●'),
  v('signal-green', 'Green', '#22c55e', '●'),
  v('signal-blue', 'Blue', '#3b82f6', '●'),
  v('signal-yellow', 'Yellow', '#eab308', '●'),
  v('signal-pink', 'Pink', '#ec4899', '●'),
  v('signal-cyan', 'Cyan', '#06b6d4', '●'),
  v('signal-white', 'White', '#f4f4f5', '●'),
  v('signal-grey', 'Grey', '#9ca3af', '●'),
  v('signal-black', 'Black', '#52525b', '●'),
  v('signal-check', 'Check mark', '#10b981', '✓'),
  v('signal-info', 'Info', '#38bdf8', 'i'),
  v('signal-dot', 'Dot', '#a1a1aa', '•'),
  v('signal-deny', 'Deny', '#ef4444', '⊘'),
  v('signal-alert', 'Alert', '#f59e0b', '⚠'),
  v('signal-stack-size', 'Stack size', '#a1a1aa', '▤'),
  ...EXTRA_VIRTUAL.map(([n, l, g]) => v(n, l, '#cbd5e1', g)),
  ...ITEMS.map(([name, label, icon, color]) => ({
    id: { type: 'item' as SignalType, name },
    label,
    category: 'item' as const,
    colorHex: color,
    iconText: icon
  })),
  ...FLUIDS.map(([name, label, icon, color]) => ({
    id: { type: 'fluid' as SignalType, name },
    label,
    category: 'fluid' as const,
    colorHex: color,
    iconText: icon
  }))
];

const BY_KEY = new Map(SIGNAL_CATALOG.map((e) => [signalKey(e.id), e]));

export function findSignalCatalogEntry(id?: SignalID): SignalCatalogEntry | undefined {
  if (!id) return undefined;
  return BY_KEY.get(signalKey({ type: id.type, name: id.name }));
}

/** Display info for any signal, including ones missing from the catalog (e.g. from imported blueprints). */
export function signalDisplay(id?: SignalID): { label: string; icon: string; color: string } {
  if (!id) return { label: '(none)', icon: '·', color: '#52525b' };
  const e = findSignalCatalogEntry(id);
  const q = id.quality ? ` (${id.quality})` : '';
  if (e) return { label: e.label + q, icon: e.iconText, color: e.colorHex };
  const pretty = id.name.replace(/^signal-/, '').replace(/-/g, ' ');
  return { label: pretty + q, icon: pretty.slice(0, 3), color: '#a1a1aa' };
}
