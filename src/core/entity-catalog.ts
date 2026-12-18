/**
 * Catalogue of Factorio 2.x (base game and Space Age) entities the board can place.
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
  /** The mod this entity comes from, when it was imported from one. */
  mod?: string;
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
  E('boiler', 'Boiler', 3, 2, 'power', 'Enable', { rotatable: true }),
  E('heat-exchanger', 'Heat exchanger', 3, 2, 'power', 'Enable', { rotatable: true }),
  E('nuclear-reactor', 'Nuclear reactor', 5, 5, 'power', 'Read temperature / fuel', { style: 'machine' }),
  E('heat-pipe', 'Heat pipe', 1, 1, 'power', 'Read temperature'),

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
  E('turbo-splitter', 'Turbo splitter', 2, 1, 'logistics', 'Wire connection (Factorio 2.1)', { rotatable: true, style: 'splitter' }),
  E('turbo-transport-belt', 'Turbo belt', 1, 1, 'logistics', 'Enable · read contents', { rotatable: true, style: 'belt' }),
  E('turbo-underground-belt', 'Turbo underground belt', 1, 1, 'logistics', undefined, { rotatable: true, style: 'belt' }),
  E('fast-loader', 'Fast loader', 1, 2, 'logistics', 'Enable', { rotatable: true, style: 'belt', hidden: true }),
  E('express-loader', 'Express loader', 1, 2, 'logistics', 'Enable', { rotatable: true, style: 'belt', hidden: true }),
  E('turbo-loader', 'Turbo loader', 1, 2, 'logistics', 'Enable', { rotatable: true, style: 'belt', hidden: true }),
  E('stack-inserter', 'Stack inserter', 1, 1, 'logistics', 'Read hand · enable · set stack size', { rotatable: true, style: 'inserter' }),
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
  E('lab', 'Lab', 3, 3, 'production', 'Read contents / research', { style: 'machine' }),
  E('beacon', 'Beacon', 3, 3, 'production', undefined, { style: 'machine' }),
  E('burner-mining-drill', 'Burner mining drill', 2, 2, 'production', 'Read resources · enable', { rotatable: true, style: 'machine' }),
  E('electric-mining-drill', 'Electric mining drill', 3, 3, 'production', 'Read resources · enable', { rotatable: true, style: 'machine' }),
  E('pumpjack', 'Pumpjack', 3, 3, 'production', 'Read resources · enable', { rotatable: true, style: 'machine' }),
  E('rocket-silo', 'Rocket silo', 9, 9, 'production', 'Read contents · launch on condition', { style: 'machine' }),
  E('big-mining-drill', 'Big mining drill', 5, 5, 'production', 'Read resources · enable', { rotatable: true, style: 'machine' }),
  E('foundry', 'Foundry', 5, 5, 'production', MACHINE_CN, { style: 'machine' }),
  E('recycler', 'Recycler', 2, 4, 'production', 'Read contents · enable', { rotatable: true, style: 'machine' }),
  E('crusher', 'Crusher', 2, 3, 'production', MACHINE_CN, { rotatable: true, style: 'machine' }),
  E('biochamber', 'Biochamber', 3, 3, 'production', MACHINE_CN, { style: 'machine' }),
  E('electromagnetic-plant', 'Electromagnetic plant', 4, 4, 'production', MACHINE_CN, { style: 'machine' }),
  E('cryogenic-plant', 'Cryogenic plant', 5, 5, 'production', MACHINE_CN, { style: 'machine' }),
  E('biolab', 'Biolab', 5, 5, 'production', 'Read contents / research', { style: 'machine' }),
  E('agricultural-tower', 'Agricultural tower', 3, 3, 'production', 'Read contents · enable', { style: 'machine' }),
  E('captive-biter-spawner', 'Captive biter spawner', 5, 5, 'production', undefined, { style: 'machine' }),
  E('asteroid-collector', 'Asteroid collector', 3, 3, 'production', 'Read contents · set filters', { rotatable: true, style: 'machine' }),
  E('thruster', 'Thruster', 4, 5, 'production', undefined, { style: 'machine' }),
  E('space-platform-hub', 'Space platform hub', 8, 8, 'logistics', 'Read contents / orbit · set requests'),
  E('cargo-landing-pad', 'Cargo landing pad', 8, 8, 'logistics', 'Read contents · set requests'),
  E('cargo-bay', 'Cargo bay', 4, 4, 'logistics'),
  E('landing-pad-unloading-bay', 'Unloading bay', 4, 4, 'logistics', undefined, { hidden: true }),
  E('heating-tower', 'Heating tower', 3, 3, 'power', 'Read fuel / temperature', { style: 'machine' }),
  E('fusion-reactor', 'Fusion reactor', 6, 6, 'power', undefined, { rotatable: true, style: 'machine' }),
  E('fusion-generator', 'Fusion generator', 3, 5, 'power', undefined, { rotatable: true, style: 'machine' }),
  E('lightning-rod', 'Lightning rod', 1, 1, 'power'),
  E('lightning-collector', 'Lightning collector', 2, 2, 'power'),
  E('rail-ramp', 'Rail ramp', 2, 16, 'trains', undefined, { rotatable: true, style: 'rail' }),
  E('rail-support', 'Rail support', 3, 3, 'trains', undefined, { rotatable: true, style: 'rail' }),
  E('elevated-straight-rail', 'Elevated straight rail', 2, 2, 'trains', undefined, { rotatable: true, style: 'rail', hidden: true }),
  E('elevated-half-diagonal-rail', 'Elevated half diagonal rail', 2, 2, 'trains', undefined, { rotatable: true, style: 'rail', hidden: true }),
  E('elevated-curved-rail-a', 'Elevated curved rail A', 4, 4, 'trains', undefined, { rotatable: true, style: 'rail', hidden: true }),
  E('elevated-curved-rail-b', 'Elevated curved rail B', 4, 4, 'trains', undefined, { rotatable: true, style: 'rail', hidden: true }),
  E('rocket-turret', 'Rocket turret', 3, 3, 'defense', 'Read ammo · enable', { style: 'turret' }),
  E('tesla-turret', 'Tesla turret', 4, 4, 'defense', 'Read charge · enable', { style: 'turret' }),
  E('railgun-turret', 'Railgun turret', 3, 5, 'defense', 'Read ammo · enable', { rotatable: true, style: 'turret' }),
  E('land-mine', 'Land mine', 1, 1, 'defense', 'Enable'),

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

/** Adds entities, from a mod, to what the board knows; an entity of the same name is replaced. */
export function registerCatalogEntries(entries: CatalogEntry[]): void {
  for (const e of entries) {
    const at = ENTITY_CATALOG.findIndex((x) => x.name === e.name);
    if (at >= 0) ENTITY_CATALOG.splice(at, 1);
    ENTITY_CATALOG.push(e);
    BY_NAME.set(e.name, e);
  }
}

/** Takes away the entities of one mod. */
export function unregisterCatalogEntries(mod: string): void {
  for (let i = ENTITY_CATALOG.length - 1; i >= 0; i--) {
    if (ENTITY_CATALOG[i].mod === mod) {
      BY_NAME.delete(ENTITY_CATALOG[i].name);
      ENTITY_CATALOG.splice(i, 1);
    }
  }
}

/** Entities that can be attached to wires. Unknown (modded) entities are assumed wireable. */
/** Locomotives and wagons, which the catalogue does not list. */
const TRAIN_CARS = new Set(['locomotive', 'cargo-wagon', 'fluid-wagon', 'artillery-wagon']);

export function isWireable(name: string): boolean {
  if (TRAIN_CARS.has(name)) return false; // trains take no wires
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
const ENABLE: Record<string, { kind: EnableKind; flag: string; label: string; onByDefault?: boolean }> = {};
const setEnable = (names: string[], kind: EnableKind, label: string, flag = 'circuit_enabled', onByDefault = false) =>
  names.forEach((n) => (ENABLE[n] = { kind, flag, label, onByDefault }));

setEnable(
  [
    'transport-belt', 'fast-transport-belt', 'express-transport-belt', 'turbo-transport-belt',
    'loader', 'fast-loader', 'express-loader', 'turbo-loader',
    'inserter', 'burner-inserter', 'long-handed-inserter', 'stack-inserter', 'fast-inserter', 'bulk-inserter',
    'pump', 'offshore-pump', 'boiler', 'heat-exchanger', 'land-mine', 'stone-furnace', 'steel-furnace', 'electric-furnace',
    'assembling-machine-1', 'assembling-machine-2', 'assembling-machine-3', 'chemical-plant', 'oil-refinery', 'centrifuge',
    'foundry', 'recycler', 'crusher', 'biochamber', 'electromagnetic-plant', 'cryogenic-plant', 'agricultural-tower',
    'electric-mining-drill', 'burner-mining-drill', 'big-mining-drill', 'pumpjack',
    'rocket-turret', 'tesla-turret', 'railgun-turret', 'gun-turret', 'laser-turret', 'flamethrower-turret', 'artillery-turret', 'train-stop'
  ],
  'enable',
  'Enabled'
);
setEnable(['rail-signal', 'rail-chain-signal'], 'close', 'Signal closed', 'circuit_close_signal');
// unlike every other entity, a wall uses its condition unless the blueprint says otherwise
setEnable(['stone-wall'], 'open', 'Gate open', 'circuit_open_gate', true);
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
  'stack-inserter': INSERTER_CONTROLS,
  'train-stop': [
    { field: 'trains_limit_signal', flag: 'set_trains_limit', label: 'Train limit' },
    { field: 'priority_signal', flag: 'set_priority', label: 'Priority' }
  ]
};

// ---------------------------------------------------------------------------------------------
// Per-entity red / green selection (Factorio 2.1), as the game keeps it in blueprints.
// Entities that need special ground (drills, offshore pump, platform machines) follow their kind.
// ---------------------------------------------------------------------------------------------

const words = (s: string) => s.split(/\s+/).filter(Boolean);
const SELECT_BOTH = words(`
  passive-provider-chest active-provider-chest storage-chest buffer-chest requester-chest boiler
  transport-belt fast-transport-belt express-transport-belt turbo-transport-belt loader fast-loader express-loader turbo-loader
  inserter long-handed-inserter fast-inserter bulk-inserter burner-inserter stack-inserter
  assembling-machine-1 assembling-machine-2 assembling-machine-3 chemical-plant oil-refinery centrifuge
  stone-furnace steel-furnace electric-furnace lab biolab foundry recycler crusher biochamber electromagnetic-plant cryogenic-plant
  agricultural-tower cargo-landing-pad space-platform-hub asteroid-collector
  burner-mining-drill electric-mining-drill big-mining-drill pumpjack
  rocket-turret railgun-turret gun-turret flamethrower-turret artillery-turret train-stop rail-signal rail-chain-signal stone-wall
`);
const SELECT_INPUT = words(`
  small-lamp power-switch heat-exchanger splitter fast-splitter express-splitter turbo-splitter tesla-turret laser-turret land-mine pump offshore-pump
`);
const SELECT_OUTPUT = words(`
  wooden-chest iron-chest steel-chest accumulator nuclear-reactor heating-tower heat-pipe roboport rocket-silo storage-tank pipe pipe-to-ground
`);
const READ_SELECT = new Set([...SELECT_BOTH, ...SELECT_INPUT]);
const WRITE_SELECT = new Set([...SELECT_BOTH, ...SELECT_OUTPUT]);

/** Which sides of the entity let the player choose the wire colours. */
export function wireSelection(name: string): { input: boolean; output: boolean } {
  return { input: READ_SELECT.has(name), output: WRITE_SELECT.has(name) };
}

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
  if (name === 'heat-pipe') return 'Temperature (stand-in value)';
  return 'Reported values (stand-in values)';
}
