import { SignalID, SignalType, signalKey } from './signal.js';
import { ITEM_DATA, SIGNAL_ORDER, HIDDEN_SIGNALS } from './game-data.js';

export interface SignalCatalogEntry {
  id: SignalID;
  label: string;
  category: 'wildcard' | 'virtual' | 'item' | 'fluid' | 'space-location' | 'quality' | 'asteroid-chunk';
  colorHex: string;
  iconText: string;
  /** The mod it comes from, when it was imported from one. */
  mod?: string;
}

const v = (name: string, label: string, colorHex: string, iconText: string): SignalCatalogEntry => ({
  id: { type: 'virtual', name },
  label,
  category: 'virtual',
  colorHex,
  iconText
});

/** Hand-picked badge text and colour for common items (shown when the game's icons are missing). */
const ITEMS: [string, string, string, string][] = [
  ['iron-ore', 'Iron ore', 'FeO', '#7c8a9c'],
  ['copper-ore', 'Copper ore', 'CuO', '#c2622d'],
  ['stone', 'Stone', 'Stn', '#a8a29e'],
  ['coal', 'Coal', 'C', '#3f3f46'],
  ['wood', 'Wood', 'Wd', '#a16207'],
  ['uranium-ore', 'Uranium ore', 'UO', '#65a30d'],
  ['iron-plate', 'Iron plate', 'Fe', '#94a3b8'],
  ['copper-plate', 'Copper plate', 'Cu', '#f97316'],
  ['steel-plate', 'Steel plate', 'St', '#cbd5e1'],
  ['stone-brick', 'Stone brick', 'Brk', '#d6d3d1'],
  ['plastic-bar', 'Plastic bar', 'Pl', '#f1f5f9'],
  ['sulfur', 'Sulfur', 'S', '#facc15'],
  ['battery', 'Battery', 'Bat', '#a3e635'],
  ['copper-cable', 'Copper cable', 'Cbl', '#fb923c'],
  ['iron-gear-wheel', 'Iron gear wheel', 'Gr', '#9ca3af'],
  ['iron-stick', 'Iron stick', 'Stk', '#9ca3af'],
  ['electronic-circuit', 'Electronic circuit', 'GC', '#22c55e'],
  ['advanced-circuit', 'Advanced circuit', 'RC', '#ef4444'],
  ['processing-unit', 'Processing unit', 'BC', '#3b82f6'],
  ['engine-unit', 'Engine unit', 'Eng', '#78716c'],
  ['electric-engine-unit', 'Electric engine unit', 'EEn', '#0ea5e9'],
  ['flying-robot-frame', 'Flying robot frame', 'Frm', '#64748b'],
  ['low-density-structure', 'Low density structure', 'LDS', '#eab308'],
  ['rocket-fuel', 'Rocket fuel', 'RF', '#f43f5e'],
  ['solid-fuel', 'Solid fuel', 'SF', '#57534e'],
  ['uranium-235', 'Uranium-235', '235', '#84cc16'],
  ['uranium-238', 'Uranium-238', '238', '#4d7c0f'],
  ['uranium-fuel-cell', 'Uranium fuel cell', 'UFC', '#a3e635'],
  ['automation-science-pack', 'Automation science pack', 'SP1', '#ef4444'],
  ['logistic-science-pack', 'Logistic science pack', 'SP2', '#22c55e'],
  ['military-science-pack', 'Military science pack', 'SPM', '#71717a'],
  ['chemical-science-pack', 'Chemical science pack', 'SP3', '#38bdf8'],
  ['production-science-pack', 'Production science pack', 'SP4', '#a855f7'],
  ['utility-science-pack', 'Utility science pack', 'SP5', '#facc15'],
  ['space-science-pack', 'Space science pack', 'SPS', '#f4f4f5'],
  ['transport-belt', 'Transport belt', 'Blt', '#eab308'],
  ['inserter', 'Inserter', 'Ins', '#eab308'],
  ['assembling-machine-1', 'Assembling machine 1', 'AM1', '#a1a1aa'],
  ['electric-mining-drill', 'Electric mining drill', 'Drl', '#3b82f6'],
  ['stone-furnace', 'Stone furnace', 'Fur', '#a8a29e'],
  ['pipe', 'Pipe', 'Pip', '#9ca3af'],
  ['rail', 'Rail', 'Rl', '#78716c'],
  ['firearm-magazine', 'Firearm magazine', 'Mag', '#eab308'],
  ['piercing-rounds-magazine', 'Piercing rounds magazine', 'PRM', '#ef4444'],
  ['grenade', 'Grenade', 'Gnd', '#4d7c0f'],
  ['repair-pack', 'Repair pack', 'Rep', '#ef4444'],
  ['construction-robot', 'Construction robot', 'CRb', '#f97316'],
  ['logistic-robot', 'Logistic robot', 'LRb', '#a855f7'],
  ['small-lamp', 'Small lamp', 'Lmp', '#fde68a'],
  ['constant-combinator', 'Constant combinator', 'CC', '#94a3b8'],
  ['arithmetic-combinator', 'Arithmetic combinator', 'AC', '#94a3b8'],
  ['decider-combinator', 'Decider combinator', 'DC', '#94a3b8'],
  ['selector-combinator', 'Selector combinator', 'SC', '#94a3b8'],
  ['red-wire', 'Red wire', 'RW', '#ef4444'],
  ['green-wire', 'Green wire', 'GW', '#22c55e']
];

/** Used for items the base game does not have (mods). */
export const DEFAULT_ITEM_WEIGHT = 100;
/** Weight a rocket can lift, in grams. */
export const ROCKET_LIFT_WEIGHT = 1_000_000;
export const ITEM_STACK_SIZES: Record<string, number> = Object.fromEntries(Object.entries(ITEM_DATA).map(([n, d]) => [n, d[0]]));
export const ITEM_WEIGHTS: Record<string, number> = Object.fromEntries(Object.entries(ITEM_DATA).map(([n, d]) => [n, d[1]]));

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

const prettyName = (name: string) => name.charAt(0).toUpperCase() + name.slice(1).replace(/-/g, ' ');

function gameSignals(type: 'item' | 'fluid' | 'space-location' | 'quality' | 'asteroid-chunk'): SignalCatalogEntry[] {
  const known = new Map((type === 'fluid' ? FLUIDS : type === 'item' ? ITEMS : []).map((row) => [row[0], row]));
  const hidden = new Set(HIDDEN_SIGNALS);
  // parameter-0..9 are blueprint placeholders, not signals a circuit carries
  return SIGNAL_ORDER.filter((key) => key.startsWith(`${type}:`) && !hidden.has(key) && !/:parameter-\d$/.test(key)).map((key) => {
    const name = key.slice(type.length + 1);
    const [, label, iconText, colorHex] = known.get(name) ?? [name, prettyName(name), prettyName(name).slice(0, 3), '#a1a1aa'];
    return { id: { type, name }, label, category: type, colorHex, iconText };
  });
}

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
  // every item, fluid, planet, quality and asteroid chunk of the game, in its menu order
  ...(['item', 'fluid', 'space-location', 'quality', 'asteroid-chunk'] as const).flatMap(gameSignals)
];

const BY_KEY = new Map(SIGNAL_CATALOG.map((e) => [signalKey(e.id), e]));

/** Adds signals, items and fluids from a mod to what can be picked. */
export function registerSignalEntries(entries: SignalCatalogEntry[]): void {
  for (const e of entries) {
    const key = signalKey(e.id);
    const old = BY_KEY.get(key);
    if (old) SIGNAL_CATALOG.splice(SIGNAL_CATALOG.indexOf(old), 1);
    SIGNAL_CATALOG.push(e);
    BY_KEY.set(key, e);
  }
}

/** Takes away the signals of one mod. */
export function unregisterSignalEntries(mod: string): void {
  for (let i = SIGNAL_CATALOG.length - 1; i >= 0; i--) {
    if (SIGNAL_CATALOG[i].mod === mod) {
      BY_KEY.delete(signalKey(SIGNAL_CATALOG[i].id));
      SIGNAL_CATALOG.splice(i, 1);
    }
  }
}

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
