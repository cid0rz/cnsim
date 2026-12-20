/**
 * Plugins players write themselves: one JavaScript file that says what the entities of a mod put on
 * their wires, added in the Mods window and kept in the browser. A plugin is a program that runs
 * with the app's own rights, so it only ever comes from a file the player chose to add: never from a
 * board, a blueprint or a link.
 *
 *   export default {
 *     mod: 'the-mod',
 *     entities: {
 *       'the-entity': {
 *         state: () => ({ count: 0 }),                       // optional
 *         tick({ red, green, state, tick, settings, data }) { // once a tick
 *           return { 'virtual:signal-A': 1 };                // what goes on the output wires
 *         }
 *       }
 *     }
 *   };
 */
import type { Store } from '../board-store.js';
import { Direction, SimulationContext } from '../entities/base-entity.js';
import { parseSignalKey, SIGNAL_TYPE_ORDER, SignalMap } from '../types/signal.js';
import { pluginData, PluginData } from './plugin-data.js';
import { registerUserDriver, unregisterUserDriver, Driver, EntityFactory } from './registry.js';
import { Inputs, ScriptedEntity } from './scripted.js';

export const PLUGINS_KEY = 'cnsim.plugins.v1';
/** A plugin is a short text: this is far more than one needs, and keeps the browser's storage safe. */
export const MAX_PLUGIN_SIZE = 200_000;

export interface PluginTick {
  /** What the red and the green input wire carry, by "type:name". Copies: changing them does nothing. */
  red: SignalMap;
  green: SignalMap;
  /** What `state()` made, kept from tick to tick. */
  state: any;
  /** The simulator's tick. */
  tick: number;
  /** The entity's settings as blueprints keep them (tags and whatever else the mod stores). */
  settings: Record<string, any>;
  /** Stack sizes and recipes of the game and of the imported mods. */
  data: PluginData;
}

export interface PluginEntity {
  state?: () => unknown;
  tick: (input: PluginTick) => Record<string, number> | void;
}

export interface UserPlugin {
  mod: string;
  entities: Record<string, PluginEntity>;
}

export interface StoredPlugin {
  mod: string;
  file: string;
  source: string;
}

/** Only what the game could put on a wire: known signal types, whole 32-bit numbers, no zeros. */
export function cleanSignals(out: unknown): SignalMap {
  const map: SignalMap = {};
  if (out === undefined || out === null) return map;
  if (typeof out !== 'object') throw new Error('tick() must return an object of signals, or nothing');
  for (const [key, value] of Object.entries(out as Record<string, unknown>)) {
    const id = parseSignalKey(key);
    if (!SIGNAL_TYPE_ORDER.includes(id.type) || !id.name) throw new Error(`"${key}" is not a signal: write it as type:name, such as item:iron-plate or virtual:signal-A`);
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`the count of "${key}" is not a number`);
    const count = Math.trunc(value) | 0;
    if (count) map[key] = count;
  }
  return map;
}

class PluginDriven extends ScriptedEntity {
  private state: unknown;
  private started = false;
  /** What went wrong the last time the plugin ran: it stays quiet until the simulation restarts. */
  private error: string | undefined;

  constructor(
    private plugin: PluginEntity,
    id: number,
    name: string,
    position: { x: number; y: number },
    direction: Direction
  ) {
    super(id, name, position, direction, false);
  }

  protected run(inputs: Inputs, ctx: SimulationContext): SignalMap {
    if (this.error) return {};
    try {
      if (!this.started) {
        this.state = this.plugin.state?.();
        this.started = true;
      }
      return cleanSignals(this.plugin.tick({ red: { ...inputs.red }, green: { ...inputs.green }, state: this.state, tick: ctx.tick, settings: structuredClone(this.raw), data: pluginData }));
    } catch (e) {
      this.error = (e as Error)?.message ?? String(e);
      return {};
    }
  }

  protected reset(): void {
    this.state = undefined;
    this.started = false;
    this.error = undefined;
  }

  saveState(): unknown {
    try {
      return structuredClone({ state: this.state, started: this.started, error: this.error, out: this.scriptOutput });
    } catch {
      // a state that cannot be copied (functions, for one) is not kept for stepping back
      return undefined;
    }
  }
  loadState(saved: any): void {
    if (!saved) return;
    const s = structuredClone(saved);
    this.state = s.state;
    this.started = s.started;
    this.error = s.error;
    this.scriptOutput = s.out;
  }

  public summary(): string {
    return this.error ? `plugin error: ${this.error}` : 'run by your plugin';
  }
}

/** What a plugin module exports, checked, as a driver of the registry. */
export function driverOf(plugin: unknown): Driver {
  const p = plugin as UserPlugin | undefined;
  if (!p || typeof p !== 'object') throw new Error('The file has no "export default { mod, entities }".');
  if (typeof p.mod !== 'string' || !p.mod) throw new Error('"mod" must be the name of the mod, as in its info.json.');
  const list = p.entities && typeof p.entities === 'object' ? Object.entries(p.entities) : [];
  if (!list.length) throw new Error('"entities" is empty: give at least one entity a tick() function.');
  const entities: Record<string, EntityFactory> = {};
  for (const [name, e] of list) {
    if (typeof e?.tick !== 'function') throw new Error(`"${name}" has no tick() function.`);
    entities[name] = (id, position, direction) => new PluginDriven(e, id, name, position, direction);
  }
  return { mod: p.mod, entities };
}

/** Runs a plugin's text and gives back what it exports. */
export async function evaluatePlugin(source: string): Promise<unknown> {
  if (source.length > MAX_PLUGIN_SIZE) throw new Error('The file is too large to be a plugin.');
  try {
    const module = await import(/* @vite-ignore */ `data:text/javascript;charset=utf-8,${encodeURIComponent(source)}`);
    return module.default;
  } catch (e) {
    throw new Error(`The plugin does not run: ${(e as Error).message}. It must be plain JavaScript (not TypeScript) and import nothing.`);
  }
}

export function listPlugins(store: Store): StoredPlugin[] {
  try {
    const raw = JSON.parse(store.getItem(PLUGINS_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((p) => typeof p?.mod === 'string' && typeof p.source === 'string').map((p) => ({ mod: p.mod, file: String(p.file ?? p.mod), source: p.source })) : [];
  } catch {
    return [];
  }
}

/** Checks a plugin, keeps it in place of the one for the same mod and puts it to work. */
export async function addPlugin(store: Store, file: string, source: string): Promise<string> {
  const driver = driverOf(await evaluatePlugin(source));
  const all = listPlugins(store).filter((p) => p.mod !== driver.mod);
  all.push({ mod: driver.mod, file, source });
  store.setItem(PLUGINS_KEY, JSON.stringify(all));
  registerUserDriver(driver);
  return driver.mod;
}

export function removePlugin(store: Store, mod: string): void {
  store.setItem(PLUGINS_KEY, JSON.stringify(listPlugins(store).filter((p) => p.mod !== mod)));
  unregisterUserDriver(mod);
}

/** Starts every kept plugin, before any board is opened. One that fails does not stop the others. */
export async function restorePlugins(store: Store): Promise<void> {
  for (const p of listPlugins(store)) {
    try {
      registerUserDriver(driverOf(await evaluatePlugin(p.source)));
    } catch (e) {
      console.warn(`Plugin ${p.file} was not loaded: ${(e as Error).message}`);
    }
  }
}
