import { modEntityFactory } from '../mods/registry.js';
import { BaseEntity, Direction } from './base-entity.js';
import { ConstantCombinator } from './constant-combinator.js';
import { ArithmeticCombinator } from './arithmetic-combinator.js';
import { DeciderCombinator } from './decider-combinator.js';
import { SelectorCombinator } from './selector-combinator.js';
import { SmallLamp } from './small-lamp.js';
import { StorageChest, CHEST_NAMES } from './storage-chest.js';
import { PowerPole, Radar, GenericEntity, POLE_NAMES } from './passive.js';
import { DisplayPanel } from './display-panel.js';

export interface PaletteEntry {
  name: string;
  label: string;
  short: string;
  hotkey?: string;
}

/** Entities that can be placed from the toolbar. */
export const PALETTE: PaletteEntry[] = [
  { name: 'constant-combinator', label: 'Constant combinator', short: 'CC', hotkey: '3' },
  { name: 'arithmetic-combinator', label: 'Arithmetic combinator', short: 'AC', hotkey: '4' },
  { name: 'decider-combinator', label: 'Decider combinator', short: 'DC', hotkey: '5' },
  { name: 'selector-combinator', label: 'Selector combinator', short: 'SC', hotkey: '6' },
  { name: 'small-lamp', label: 'Small lamp', short: 'L', hotkey: '7' },
  { name: 'display-panel', label: 'Display panel', short: 'DP', hotkey: '8' },
  { name: 'steel-chest', label: 'Chest (contents as signals)', short: 'Ch', hotkey: '9' },
  { name: 'medium-electric-pole', label: 'Medium electric pole (wire junction)', short: 'P', hotkey: '0' },
  { name: 'radar', label: 'Radar (wireless channel)', short: 'R' }
];

export function createEntity(name: string, id: number, position: { x: number; y: number }, direction: Direction = 0): BaseEntity {
  // an entity of an imported mod
  const fromMod = modEntityFactory(name);
  if (fromMod) return fromMod(id, position, direction);
  switch (name) {
    case 'constant-combinator':
      return new ConstantCombinator(id, position, direction);
    case 'arithmetic-combinator':
      return new ArithmeticCombinator(id, position, direction);
    case 'decider-combinator':
      return new DeciderCombinator(id, position, direction);
    case 'selector-combinator':
      return new SelectorCombinator(id, position, direction);
    case 'small-lamp':
      return new SmallLamp(id, position, direction);
    case 'display-panel':
      return new DisplayPanel(id, position, direction);
    case 'radar':
      return new Radar(id, position, direction);
  }
  if (CHEST_NAMES.includes(name)) return new StorageChest(id, position, direction, [], name);
  if (POLE_NAMES.includes(name)) return new PowerPole(id, position, direction, name);
  return new GenericEntity(id, name, position, direction);
}
