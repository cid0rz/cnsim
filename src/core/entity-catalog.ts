/**
 * Catalogue of Factorio 2.0 (base game) entities the board can place.
 *
 * `cn` describes what the entity does on the circuit network. Only combinators, constant combinators,
 * chests, lamps, display panels, poles (junctions) and radars are simulated; every other entity with
 * a circuit connector is a wireable placeholder that keeps its blueprint settings and shows the
 * network it is attached to, so existing designs can be imported, inspected and re-exported.
 */
export type EntityCategory = 'logic' | 'logistics' | 'production' | 'power' | 'trains' | 'fluids' | 'defense' | 'decor';

export interface CatalogEntry {
  name: string;
  label: string;
  /** Size facing north, in tiles (swapped when rotated east/west). */
  w: number;
  h: number;
  category: EntityCategory;
  /** Short description of the circuit-network behaviour; undefined = cannot be wired. */
  cn?: string;
  /** Whether the entity rotates (affects footprint or the arrow overlay). */
  rotatable?: boolean;
  /** Overlay drawn on top of the icon. */
  style?: 'belt' | 'splitter' | 'inserter' | 'rail' | 'pipe' | 'wall' | 'machine' | 'pole' | 'tank' | 'turret';
  /** Simulated by the engine (not a placeholder). */
  simulated?: boolean;
  /** Recognised on import but not offered in the palette. */
  hidden?: boolean;
}

const E = (
  name: string,
  label: string,
  w: number,
  h: number,
  category: EntityCategory,
  cn?: string,
  extra: Partial<CatalogEntry> = {}
): CatalogEntry => ({ name, label, w, h, category, cn, ...extra });

const MACHINE_CN = 'Read contents / recipe · set recipe · enable';

export const ENTITY_CATALOG: CatalogEntry[] = [
  // ---- logic
  E('constant-combinator', 'Constant combinator', 1, 1, 'logic', 'Outputs configured signals', { rotatable: true, simulated: true }),
  E('arithmetic-combinator', 'Arithmetic combinator', 1, 2, 'logic', 'Arithmetic on signals', { rotatable: true, simulated: true }),
  E('decider-combinator', 'Decider combinator', 1, 2, 'logic', 'Conditional output', { rotatable: true, simulated: true }),
  E('selector-combinator', 'Selector combinator', 1, 2, 'logic', 'Select / count / random / stack size', { rotatable: true, simulated: true }),
  E('small-lamp', 'Small lamp', 1, 1, 'logic', 'Lights up on a condition · colours', { simulated: true }),
  E('display-panel', 'Display panel', 1, 1, 'logic', 'Shows icon / text on a condition', { rotatable: true, simulated: true }),
  E('programmable-speaker', 'Programmable speaker', 1, 1, 'logic', 'Plays a sound on a condition'),
  E('radar', 'Radar', 3, 3, 'logic', 'Wireless channel shared by all radars', { simulated: true }),
  E('wooden-chest', 'Wooden chest', 1, 1, 'logistics', 'Contents as signals', { simulated: true }),
  E('iron-chest', 'Iron chest', 1, 1, 'logistics', 'Contents as signals', { simulated: true }),
  E('steel-chest', 'Steel chest', 1, 1, 'logistics', 'Contents as signals', { simulated: true }),
  E('passive-provider-chest', 'Passive provider chest', 1, 1, 'logistics', 'Contents as signals', { simulated: true }),
  E('active-provider-chest', 'Active provider chest', 1, 1, 'logistics', 'Contents as signals', { simulated: true }),
  E('storage-chest', 'Storage chest', 1, 1, 'logistics', 'Contents as signals', { simulated: true }),
  E('buffer-chest', 'Buffer chest', 1, 1, 'logistics', 'Contents as signals', { simulated: true }),
  E('requester-chest', 'Requester chest', 1, 1, 'logistics', 'Contents as signals', { simulated: true }),

  // ---- power
  E('small-electric-pole', 'Small electric pole', 1, 1, 'power', 'Wire junction', { style: 'pole', simulated: true }),
  E('medium-electric-pole', 'Medium electric pole', 1, 1, 'power', 'Wire junction', { style: 'pole', simulated: true }),
  E('big-electric-pole', 'Big electric pole', 2, 2, 'power', 'Wire junction', { style: 'pole', simulated: true }),
  E('substation', 'Substation', 2, 2, 'power', 'Wire junction', { style: 'pole', simulated: true }),
  E('accumulator', 'Accumulator', 2, 2, 'power', 'Read charge level'),
  E('power-switch', 'Power switch', 2, 2, 'power', 'Switch on a condition'),
  E('solar-panel', 'Solar panel', 3, 3, 'power'),
  E('steam-engine', 'Steam engine', 3, 5, 'power', undefined, { rotatable: true }),
  E('steam-turbine', 'Steam turbine', 3, 5, 'power', undefined, { rotatable: true }),
  E('boiler', 'Boiler', 3, 2, 'power', 'Wire connection (Factorio 2.1)', { rotatable: true }),
  E('heat-exchanger', 'Heat exchanger', 3, 2, 'power', 'Wire connection (Factorio 2.1)', { rotatable: true }),
  E('nuclear-reactor', 'Nuclear reactor', 5, 5, 'power', 'Read temperature / fuel', { style: 'machine' }),
  E('heat-pipe', 'Heat pipe', 1, 1, 'power', 'Wire connection (Factorio 2.1)'),

  // ---- belts and inserters
  E('transport-belt', 'Transport belt', 1, 1, 'logistics', 'Read belt contents · enable', { rotatable: true, style: 'belt' }),
  E('fast-transport-belt', 'Fast transport belt', 1, 1, 'logistics', 'Read belt contents · enable', { rotatable: true, style: 'belt' }),
  E('express-transport-belt', 'Express transport belt', 1, 1, 'logistics', 'Read belt contents · enable', { rotatable: true, style: 'belt' }),
  E('underground-belt', 'Underground belt', 1, 1, 'logistics', undefined, { rotatable: true, style: 'belt' }),
  E('fast-underground-belt', 'Fast underground belt', 1, 1, 'logistics', undefined, { rotatable: true, style: 'belt' }),
  E('express-underground-belt', 'Express underground belt', 1, 1, 'logistics', undefined, { rotatable: true, style: 'belt' }),
  E('splitter', 'Splitter', 2, 1, 'logistics', 'Wire connection (Factorio 2.1)', { rotatable: true, style: 'splitter' }),
  E('fast-splitter', 'Fast splitter', 2, 1, 'logistics', 'Wire connection (Factorio 2.1)', { rotatable: true, style: 'splitter' }),
  E('express-splitter', 'Express splitter', 2, 1, 'logistics', 'Wire connection (Factorio 2.1)', { rotatable: true, style: 'splitter' }),
  E('loader', 'Loader', 1, 2, 'logistics', 'Enable · set filters', { rotatable: true, style: 'belt' }),
  E('inserter', 'Inserter', 1, 1, 'logistics', 'Read hand · enable · set filter / stack size', { rotatable: true, style: 'inserter' }),
  E('long-handed-inserter', 'Long-handed inserter', 1, 1, 'logistics', 'Read hand · enable · set filter / stack size', { rotatable: true, style: 'inserter' }),
  E('fast-inserter', 'Fast inserter', 1, 1, 'logistics', 'Read hand · enable · set filter / stack size', { rotatable: true, style: 'inserter' }),
  E('bulk-inserter', 'Bulk inserter', 1, 1, 'logistics', 'Read hand · enable · set filter / stack size', { rotatable: true, style: 'inserter' }),
  E('burner-inserter', 'Burner inserter', 1, 1, 'logistics', 'Read hand · enable · set stack size', { rotatable: true, style: 'inserter' }),
  E('roboport', 'Roboport', 4, 4, 'logistics', 'Read logistic / robot network stats', { style: 'machine' }),

  // ---- production
  E('assembling-machine-1', 'Assembling machine 1', 3, 3, 'production', MACHINE_CN, { style: 'machine' }),
  E('assembling-machine-2', 'Assembling machine 2', 3, 3, 'production', MACHINE_CN, { style: 'machine' }),
  E('assembling-machine-3', 'Assembling machine 3', 3, 3, 'production', MACHINE_CN, { style: 'machine' }),
  E('chemical-plant', 'Chemical plant', 3, 3, 'production', MACHINE_CN, { rotatable: true, style: 'machine' }),
  E('oil-refinery', 'Oil refinery', 5, 5, 'production', MACHINE_CN, { rotatable: true, style: 'machine' }),
  E('centrifuge', 'Centrifuge', 3, 3, 'production', MACHINE_CN, { style: 'machine' }),
  E('stone-furnace', 'Stone furnace', 2, 2, 'production', 'Read contents · enable', { style: 'machine' }),
  E('steel-furnace', 'Steel furnace', 2, 2, 'production', 'Read contents · enable', { style: 'machine' }),
  E('electric-furnace', 'Electric furnace', 3, 3, 'production', MACHINE_CN, { style: 'machine' }),
  E('lab', 'Lab', 3, 3, 'production', 'Enable', { style: 'machine' }),
  E('beacon', 'Beacon', 3, 3, 'production', undefined, { style: 'machine' }),
  E('burner-mining-drill', 'Burner mining drill', 2, 2, 'production', 'Read resources · enable', { rotatable: true, style: 'machine' }),
  E('electric-mining-drill', 'Electric mining drill', 3, 3, 'production', 'Read resources · enable', { rotatable: true, style: 'machine' }),
  E('pumpjack', 'Pumpjack', 3, 3, 'production', 'Read resources · enable', { rotatable: true, style: 'machine' }),
  E('rocket-silo', 'Rocket silo', 9, 9, 'production', 'Read contents · launch on condition', { style: 'machine' }),

  // ---- trains
  E('train-stop', 'Train stop', 2, 2, 'trains', 'Enable · read train · set limit / priority', { rotatable: true }),
  E('rail-signal', 'Rail signal', 1, 1, 'trains', 'Read state · close on condition', { rotatable: true }),
  E('rail-chain-signal', 'Rail chain signal', 1, 1, 'trains', 'Read state · close on condition', { rotatable: true }),
  E('straight-rail', 'Straight rail', 2, 2, 'trains', undefined, { rotatable: true, style: 'rail' }),
  E('half-diagonal-rail', 'Half diagonal rail', 2, 2, 'trains', undefined, { rotatable: true, style: 'rail' }),
  E('curved-rail-a', 'Curved rail A', 4, 4, 'trains', undefined, { rotatable: true, style: 'rail' }),
  E('curved-rail-b', 'Curved rail B', 4, 4, 'trains', undefined, { rotatable: true, style: 'rail', hidden: true }),
  E('legacy-straight-rail', 'Legacy straight rail', 2, 2, 'trains', undefined, { rotatable: true, style: 'rail', hidden: true }),
  E('legacy-curved-rail', 'Legacy curved rail', 4, 4, 'trains', undefined, { rotatable: true, style: 'rail', hidden: true }),

  // ---- fluids
  E('pump', 'Pump', 1, 2, 'fluids', 'Enable', { rotatable: true, style: 'pipe' }),
  E('offshore-pump', 'Offshore pump', 1, 1, 'fluids', 'Enable', { rotatable: true, style: 'pipe' }),
  E('storage-tank', 'Storage tank', 3, 3, 'fluids', 'Read fluid level', { rotatable: true, style: 'tank' }),
  E('pipe', 'Pipe', 1, 1, 'fluids', 'Read contents · temperature', { style: 'pipe' }),
  E('pipe-to-ground', 'Pipe to ground', 1, 1, 'fluids', 'Read contents · temperature', { rotatable: true, style: 'pipe' }),

  // ---- defence
  E('gun-turret', 'Gun turret', 2, 2, 'defense', 'Read ammo · enable', { style: 'turret' }),
  E('laser-turret', 'Laser turret', 2, 2, 'defense', 'Read charge · enable', { style: 'turret' }),
  E('flamethrower-turret', 'Flamethrower turret', 2, 3, 'defense', 'Read ammo · enable', { rotatable: true, style: 'turret' }),
  E('artillery-turret', 'Artillery turret', 3, 3, 'defense', 'Read ammo · enable', { style: 'turret' }),
  E('stone-wall', 'Wall', 1, 1, 'defense', 'Open gate on a condition · read adjacent', { style: 'wall' }),
  E('gate', 'Gate', 1, 1, 'defense', undefined, { rotatable: true, style: 'wall' })
];

const BY_NAME = new Map(ENTITY_CATALOG.map((e) => [e.name, e]));

export function catalogEntry(name: string): CatalogEntry | undefined {
  return BY_NAME.get(name);
}

/** Entities that can be attached to wires. Unknown (modded) entities are assumed wireable. */
export function isWireable(name: string): boolean {
  const c = BY_NAME.get(name);
  return c ? c.cn !== undefined : true;
}

export const CATEGORY_LABELS: Record<EntityCategory, string> = {
  logic: 'Circuit',
  logistics: 'Logistics',
  production: 'Production',
  power: 'Power',
  trains: 'Trains',
  fluids: 'Fluids',
  defense: 'Defence',
  decor: 'Other'
};

// ---------------------------------------------------------------------------------------------
// Circuit behaviours of the placeholder entities
// ---------------------------------------------------------------------------------------------

export type EnableKind = 'enable' | 'close' | 'open' | 'switch';

export interface ControlDef {
  /** control_behavior field holding the signal. */
  field: string;
  /** control_behavior flag that turns the control on. */
  flag: string;
  label: string;
  /** Signal the game assumes (and omits from blueprints) when none is chosen. */
  defaultSignal?: { type: 'virtual'; name: string };
}

/** What the circuit condition of an entity means. */
const ENABLE: Record<string, { kind: EnableKind; flag: string; label: string }> = {};
const setEnable = (names: string[], kind: EnableKind, label: string, flag = 'circuit_enabled') =>
  names.forEach((n) => (ENABLE[n] = { kind, flag, label }));

setEnable(
  [
    'transport-belt', 'fast-transport-belt', 'express-transport-belt', 'loader',
    'inserter', 'burner-inserter', 'long-handed-inserter', 'fast-inserter', 'bulk-inserter',
    'pump', 'offshore-pump', 'lab', 'stone-furnace', 'steel-furnace', 'electric-furnace',
    'assembling-machine-1', 'assembling-machine-2', 'assembling-machine-3', 'chemical-plant', 'oil-refinery', 'centrifuge',
    'electric-mining-drill', 'burner-mining-drill', 'pumpjack', 'gun-turret', 'laser-turret', 'flamethrower-turret', 'artillery-turret', 'train-stop'
  ],
  'enable',
  'Enabled'
);
setEnable(['rail-signal', 'rail-chain-signal'], 'close', 'Signal closed', 'circuit_close_signal');
setEnable(['stone-wall'], 'open', 'Gate open', 'circuit_open_gate');
setEnable(['power-switch'], 'switch', 'Switch on');

export function enableBehavior(name: string) {
  return ENABLE[name];
}

const INSERTER_CONTROLS: ControlDef[] = [
  { field: 'stack_control_input_signal', flag: 'circuit_set_stack_size', label: 'Stack size', defaultSignal: { type: 'virtual', name: 'signal-S' } }
];
const CONTROLS: Record<string, ControlDef[]> = {
  inserter: INSERTER_CONTROLS,
  'burner-inserter': INSERTER_CONTROLS,
  'long-handed-inserter': INSERTER_CONTROLS,
  'fast-inserter': INSERTER_CONTROLS,
  'bulk-inserter': INSERTER_CONTROLS,
  'train-stop': [
    { field: 'trains_limit_signal', flag: 'set_trains_limit', label: 'Train limit' },
    { field: 'priority_signal', flag: 'set_priority', label: 'Priority' }
  ]
};

/** Values that the entity reads from the network (signal chosen by the player). */
export function controlsFor(name: string): ControlDef[] {
  return CONTROLS[name] ?? [];
}

/** Whether the entity can report values onto the wires (hand / belt / train / tank contents...). */
export function canRead(name: string): boolean {
  const c = catalogEntry(name);
  return !!c && !c.simulated && /read/i.test(c.cn ?? '');
}

export function readLabel(name: string): string {
  if (name === 'train-stop') return 'Stopped train contents / counts (stand-in values)';
  if (/inserter/.test(name)) return 'Hand contents (stand-in values)';
  if (/belt/.test(name)) return 'Belt contents (stand-in values)';
  if (name === 'storage-tank') return 'Fluid level (stand-in values)';
  if (name === 'accumulator') return 'Charge (stand-in values)';
  return 'Reported values (stand-in values)';
}
