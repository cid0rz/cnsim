import { SignalID } from './signal.js';

export interface SignalCatalogEntry {
  id: SignalID;
  label: string;
  category: 'virtual' | 'item' | 'fluid';
  colorHex?: string;
  iconText?: string;
}

export const SIGNAL_CATALOG: SignalCatalogEntry[] = [
  // Special wildcards
  { id: { type: 'virtual', name: 'signal-each' }, label: 'Each (Wildcard)', category: 'virtual', colorHex: '#eab308', iconText: '★' },
  { id: { type: 'virtual', name: 'signal-anything' }, label: 'Anything (Wildcard)', category: 'virtual', colorHex: '#22c55e', iconText: '●' },
  { id: { type: 'virtual', name: 'signal-everything' }, label: 'Everything (Wildcard)', category: 'virtual', colorHex: '#ef4444', iconText: '■' },

  // Virtual Letters A-Z
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(letter => ({
    id: { type: 'virtual' as const, name: `signal-${letter}` },
    label: `Signal ${letter}`,
    category: 'virtual' as const,
    colorHex: '#38bdf8',
    iconText: letter
  })),

  // Virtual Numbers 0-9
  ...'0123456789'.split('').map(digit => ({
    id: { type: 'virtual' as const, name: `signal-${digit}` },
    label: `Signal ${digit}`,
    category: 'virtual' as const,
    colorHex: '#f59e0b',
    iconText: digit
  })),

  // Virtual Colors & Symbols
  { id: { type: 'virtual', name: 'signal-red' }, label: 'Red Signal', category: 'virtual', colorHex: '#ef4444', iconText: 'R' },
  { id: { type: 'virtual', name: 'signal-green' }, label: 'Green Signal', category: 'virtual', colorHex: '#22c55e', iconText: 'G' },
  { id: { type: 'virtual', name: 'signal-blue' }, label: 'Blue Signal', category: 'virtual', colorHex: '#3b82f6', iconText: 'B' },
  { id: { type: 'virtual', name: 'signal-yellow' }, label: 'Yellow Signal', category: 'virtual', colorHex: '#eab308', iconText: 'Y' },
  { id: { type: 'virtual', name: 'signal-pink' }, label: 'Pink Signal', category: 'virtual', colorHex: '#ec4899', iconText: 'P' },
  { id: { type: 'virtual', name: 'signal-cyan' }, label: 'Cyan Signal', category: 'virtual', colorHex: '#06b6d4', iconText: 'C' },
  { id: { type: 'virtual', name: 'signal-white' }, label: 'White Signal', category: 'virtual', colorHex: '#f4f4f5', iconText: 'W' },
  { id: { type: 'virtual', name: 'signal-check' }, label: 'Checkmark Signal', category: 'virtual', colorHex: '#10b981', iconText: '✓' },
  { id: { type: 'virtual', name: 'signal-dot' }, label: 'Dot Signal', category: 'virtual', colorHex: '#a1a1aa', iconText: '•' },

  // Common Factorio Items
  { id: { type: 'item', name: 'iron-plate' }, label: 'Iron Plate', category: 'item', colorHex: '#94a3b8', iconText: 'Fe' },
  { id: { type: 'item', name: 'copper-plate' }, label: 'Copper Plate', category: 'item', colorHex: '#f97316', iconText: 'Cu' },
  { id: { type: 'item', name: 'steel-plate' }, label: 'Steel Plate', category: 'item', colorHex: '#64748b', iconText: 'St' },
  { id: { type: 'item', name: 'electronic-circuit' }, label: 'Electronic Circuit (Green)', category: 'item', colorHex: '#16a34a', iconText: 'GC' },
  { id: { type: 'item', name: 'advanced-circuit' }, label: 'Advanced Circuit (Red)', category: 'item', colorHex: '#dc2626', iconText: 'RC' },
  { id: { type: 'item', name: 'processing-unit' }, label: 'Processing Unit (Blue)', category: 'item', colorHex: '#2563eb', iconText: 'BC' },
  { id: { type: 'item', name: 'iron-ore' }, label: 'Iron Ore', category: 'item', colorHex: '#71717a', iconText: 'Ore' },
  { id: { type: 'item', name: 'copper-ore' }, label: 'Copper Ore', category: 'item', colorHex: '#ea580c', iconText: 'Ore' },
  { id: { type: 'item', name: 'coal' }, label: 'Coal', category: 'item', colorHex: '#27272a', iconText: 'C' },
  { id: { type: 'item', name: 'stone' }, label: 'Stone', category: 'item', colorHex: '#a1a1aa', iconText: 'Stn' },
  { id: { type: 'item', name: 'uranium-235' }, label: 'Uranium 235', category: 'item', colorHex: '#84cc16', iconText: '235' },
  { id: { type: 'item', name: 'uranium-238' }, label: 'Uranium 238', category: 'item', colorHex: '#4d7c0f', iconText: '238' },

  // Common Fluids
  { id: { type: 'fluid', name: 'water' }, label: 'Water', category: 'fluid', colorHex: '#0284c7', iconText: '💧' },
  { id: { type: 'fluid', name: 'steam' }, label: 'Steam', category: 'fluid', colorHex: '#cbd5e1', iconText: '♨' },
  { id: { type: 'fluid', name: 'crude-oil' }, label: 'Crude Oil', category: 'fluid', colorHex: '#18181b', iconText: '🛢' },
  { id: { type: 'fluid', name: 'petroleum-gas' }, label: 'Petroleum Gas', category: 'fluid', colorHex: '#8b5cf6', iconText: 'Gas' },
  { id: { type: 'fluid', name: 'heavy-oil' }, label: 'Heavy Oil', category: 'fluid', colorHex: '#d97706', iconText: 'HO' },
  { id: { type: 'fluid', name: 'light-oil' }, label: 'Light Oil', category: 'fluid', colorHex: '#f59e0b', iconText: 'LO' }
];

export function findSignalCatalogEntry(id?: SignalID): SignalCatalogEntry | undefined {
  if (!id) return undefined;
  return SIGNAL_CATALOG.find(entry => entry.id.type === id.type && entry.id.name === id.name);
}
