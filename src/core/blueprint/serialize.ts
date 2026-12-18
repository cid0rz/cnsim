/**
 * Conversion between blueprint JSON (Factorio 1.1 and 2.0) and simulator entities.
 *
 * 2.0 format: root `wires: [[from_entity_number, from_connector_id, to_entity_number, to_connector_id]]`,
 *             16-way directions, `constant` for decider/lamp right-hand constants, logistic sections.
 * 1.1 format: per-entity `connections: { "1": {red:[{entity_id, circuit_id}], green:[..]}, "2": {...} }`,
 *             8-way directions, constant combinator `filters`.
 */
import { BaseEntity, normalizeNetworks, exportNetworks } from '../entities/base-entity.js';
import { ConstantCombinator, ConstantSection } from '../entities/constant-combinator.js';
import { ArithmeticCombinator } from '../entities/arithmetic-combinator.js';
import { DeciderCombinator, DeciderCondition, DeciderOutput } from '../entities/decider-combinator.js';
import { SelectorCombinator, SelectorMode, SELECTOR_MODES } from '../entities/selector-combinator.js';
import { SmallLamp, LampColorMode } from '../entities/small-lamp.js';
import { StorageChest } from '../entities/storage-chest.js';
import { DisplayPanel, DisplayMessage } from '../entities/display-panel.js';
import { GenericEntity } from '../entities/passive.js';
import { enableBehavior, controlsFor, wireSelection } from '../entity-catalog.js';
import { createEntity } from '../entities/factory.js';
import { CircuitCondition, normalizeComparator } from '../math/conditions.js';
import { normalizeArithmeticOp } from '../math/int32.js';
import { SignalID, normalizeSignal } from '../types/signal.js';
import { ScriptedEntity } from '../mods/scripted.js';
import { WireColor, connectorColor } from '../graph/connector.js';
import { isCombinatorName } from '../geometry.js';

/** 2.0.28 encoded as major<<48 | minor<<32 | patch<<16 | build. */
export const BLUEPRINT_VERSION_2_0 = 562949955256320;

/** Lamp colour modes in the order of the game's numeric `color_mode`. */
const LAMP_COLOR_MODES: LampColorMode[] = ['color_mapping', 'components', 'packed_rgb'];

export interface BlueprintEntity {
  entity_number: number;
  name: string;
  position: { x: number; y: number };
  direction?: number;
  control_behavior?: any;
  connections?: any;
  [key: string]: any;
}

export interface BlueprintData {
  item?: string;
  label?: string;
  description?: string;
  version?: number;
  entities?: BlueprintEntity[];
  wires?: number[][];
  icons?: any[];
  [key: string]: any;
}

export interface ImportedWire {
  from: number;
  fromConnector: number;
  to: number;
  toConnector: number;
  color: WireColor;
}

export interface ImportResult {
  entities: BaseEntity[];
  wires: ImportedWire[];
  warnings: string[];
}

export function blueprintMajorVersion(bp: BlueprintData): number {
  if (typeof bp.version !== 'number') return bp.wires ? 2 : 1;
  return Math.floor(bp.version / 2 ** 48);
}

// ---------------------------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------------------------

/** Everything in a blueprint entity that the simulator does not rebuild from its own state. */
function unmodelledFields(bpe: BlueprintEntity): Record<string, any> {
  const { entity_number, name, position, direction, connections, player_description, cnsim, ...rest } = bpe;
  return rest;
}

/** The items a blueprint asks to have put into a container. */
function requestedItems(plans: any): { signal: SignalID; count: number }[] {
  if (!Array.isArray(plans)) return [];
  return plans.flatMap((plan) => {
    const signal = normalizeSignal({ ...plan.id, type: 'item' });
    const count = (plan.items?.in_inventory ?? []).reduce((sum: number, at: any) => sum + (at.count ?? 1), 0);
    return signal && count > 0 ? [{ signal, count }] : [];
  });
}

function cond(raw: any): CircuitCondition {
  return {
    first_signal: normalizeSignal(raw?.first_signal),
    second_signal: normalizeSignal(raw?.second_signal),
    constant: raw?.constant ?? 0,
    comparator: normalizeComparator(raw?.comparator)
  };
}

function deciderOutput(o: any): DeciderOutput {
  return {
    signal: normalizeSignal(o.signal),
    copy_count_from_input: o.copy_count_from_input !== false,
    constant: o.constant ?? 1,
    networks: normalizeNetworks(o.networks)
  };
}

/** Builds simulator entities from a blueprint. Entity ids are taken from `entity_number`. */
export function importBlueprint(bp: BlueprintData): ImportResult {
  const warnings: string[] = [];
  const legacy = blueprintMajorVersion(bp) < 2;
  const entities: BaseEntity[] = [];
  const unsupported = new Set<string>();

  for (const bpe of bp.entities ?? []) {
    const dir = ((bpe.direction ?? 0) * (legacy ? 2 : 1)) % 16;
    const pos = { x: bpe.position.x, y: bpe.position.y };
    const entity = createEntity(bpe.name, bpe.entity_number, pos, dir);
    const cb = bpe.control_behavior ?? {};
    if (bpe.player_description) {
      const description = String(bpe.player_description);
      entity.customName = description.split('\n')[0] || undefined;
      if (description.includes('\n')) entity.notes = description;
    }
    if (typeof bpe.quality === 'string' && bpe.quality !== 'normal') entity.quality = bpe.quality;

    if (entity instanceof ConstantCombinator) {
      const sections: ConstantSection[] = [];
      if (cb.sections?.sections) {
        for (const s of cb.sections.sections) {
          sections.push({
            enabled: s.active !== false,
            group: s.group,
            multiplier: s.multiplier,
            filters: (s.filters ?? [])
              .map((f: any) => ({ signal: normalizeSignal(f), count: f.count ?? 0 }))
              .filter((f: any) => f.signal)
          });
        }
      } else if (cb.filters) {
        sections.push({
          enabled: true,
          filters: cb.filters
            .map((f: any) => ({ signal: normalizeSignal(f.signal), count: f.count ?? 0 }))
            .filter((f: any) => f.signal)
        });
      }
      if (sections.length) entity.sections = sections;
      entity.enabled = cb.is_on !== false;
      entity.commitOutputs();
    } else if (entity instanceof ArithmeticCombinator) {
      const a = cb.arithmetic_conditions ?? {};
      entity.params = {
        first_signal: normalizeSignal(a.first_signal),
        first_constant: a.first_signal ? undefined : a.first_constant ?? 0,
        first_signal_networks: normalizeNetworks(a.first_signal_networks),
        operation: normalizeArithmeticOp(a.operation),
        second_signal: normalizeSignal(a.second_signal),
        // 1.1 used `constant` for the right-hand constant
        second_constant: a.second_signal ? undefined : a.second_constant ?? a.constant ?? 0,
        second_signal_networks: normalizeNetworks(a.second_signal_networks),
        output_signal: normalizeSignal(a.output_signal)
      };
    } else if (entity instanceof DeciderCombinator) {
      const d = cb.decider_conditions ?? {};
      const conditions: DeciderCondition[] = [];
      const outputs: DeciderOutput[] = [];
      if (Array.isArray(d.conditions)) {
        d.conditions.forEach((c: any, i: number) => {
          conditions.push({
            first_signal: normalizeSignal(c.first_signal),
            first_signal_networks: normalizeNetworks(c.first_signal_networks),
            comparator: normalizeComparator(c.comparator),
            second_signal: normalizeSignal(c.second_signal),
            second_signal_networks: normalizeNetworks(c.second_signal_networks),
            constant: c.constant ?? 0,
            compare_type: i === 0 ? undefined : c.compare_type === 'and' ? 'and' : 'or'
          });
        });
        outputs.push(...(d.outputs ?? []).map(deciderOutput));
      } else if (d.first_signal || d.output_signal) {
        // 1.1 single condition
        conditions.push({
          first_signal: normalizeSignal(d.first_signal),
          comparator: normalizeComparator(d.comparator),
          second_signal: normalizeSignal(d.second_signal),
          constant: d.constant ?? 0
        });
        if (d.output_signal) {
          outputs.push({ signal: normalizeSignal(d.output_signal), copy_count_from_input: d.copy_count_from_input !== false, constant: 1 });
        }
      }
      const else_outputs = Array.isArray(d.else_outputs) ? d.else_outputs.map(deciderOutput) : [];
      entity.params = { conditions, outputs, else_outputs };
    } else if (entity instanceof SelectorCombinator) {
      const s = cb.selector_conditions ?? cb.parameters ?? cb;
      entity.params = {
        operation: (s.operation ?? 'select') as SelectorMode,
        select_max: s.select_max !== false,
        index_constant: s.index_constant ?? 0,
        index_signal: normalizeSignal(s.index_signal),
        index_comparator: normalizeComparator(s.index_comparator ?? '='),
        count_signal: normalizeSignal(s.count_signal),
        random_update_interval: s.random_update_interval ?? 0,
        quality_destination_signal: normalizeSignal(s.quality_destination_signal),
        quality_source_static: typeof s.quality_source_static === 'string' ? s.quality_source_static : s.quality_source_static?.name,
        // the game takes the quality from a signal only when the flag is set
        quality_source_signal:
          s.select_quality_from_signal || (s.select_quality_from_signal === undefined && !s.quality_source_static)
            ? normalizeSignal(s.quality_source_signal)
            : undefined,
        // without a quality the filter lets every quality through
        quality_filter: s.quality_filter?.quality
          ? { quality: typeof s.quality_filter.quality === 'string' ? s.quality_filter.quality : s.quality_filter.quality.name, comparator: normalizeComparator(s.quality_filter.comparator) }
          : undefined,
        select_highest_quality: s.select_highest_quality !== false,
        time_game_tick_signal: normalizeSignal(s.game_tick_signal ?? s.time_game_tick_signal),
        time_day_tick_signal: normalizeSignal(s.day_tick_signal ?? s.time_day_tick_signal),
        time_day_length_signal: normalizeSignal(s.day_length_signal ?? s.time_day_length_signal)
      };
      if (!(SELECTOR_MODES as readonly string[]).includes(entity.params.operation)) {
        warnings.push(`Selector #${bpe.entity_number}: mode "${entity.params.operation}" is not simulated.`);
      }
    } else if (entity instanceof SmallLamp) {
      entity.condition = cond(cb.circuit_condition);
      // 1.1 lamps always follow their condition; `circuit_enable_disable` was written by older CNSim versions
      entity.circuitEnableDisable = !!(cb.circuit_enabled ?? cb.circuit_enable_disable ?? legacy);
      entity.useColors = !!cb.use_colors;
      if (typeof cb.color_mode === 'number') entity.colorMode = LAMP_COLOR_MODES[cb.color_mode] ?? 'color_mapping';
      else if (LAMP_COLOR_MODES.includes(cb.color_mode)) entity.colorMode = cb.color_mode;
      for (const k of ['red_signal', 'green_signal', 'blue_signal', 'rgb_signal'] as const) {
        const s = normalizeSignal(cb[k]);
        if (s) {
          const prop = ({ red_signal: 'redSignal', green_signal: 'greenSignal', blue_signal: 'blueSignal', rgb_signal: 'rgbSignal' } as const)[k];
          entity[prop] = s;
        }
      }
    } else if (entity instanceof DisplayPanel) {
      entity.staticText = bpe.text ?? '';
      entity.staticIcon = normalizeSignal(bpe.icon);
      entity.messages = (cb.parameters ?? []).map(
        (p: any): DisplayMessage => ({ text: p.text ?? '', icon: normalizeSignal(p.icon), condition: p.condition ? cond(p.condition) : undefined })
      );
    } else if (entity instanceof StorageChest) {
      // Blueprints do not store contents, but they keep logistic settings and the items a chest
      // should be given when built: those are what it starts with here.
      entity.raw = unmodelledFields(bpe);
      entity.inventory = requestedItems(bpe.items);
      if (typeof bpe.cnsim?.delivery === 'number') entity.deliveryTicks = Math.max(0, Math.round(bpe.cnsim.delivery));
      if (bpe.cnsim?.unlimited === true) entity.unlimited = true;
      entity.commitOutputs();
    } else if (entity instanceof GenericEntity) {
      entity.raw = unmodelledFields(bpe);
      // an entity that a plugin runs is not a placeholder
      if (!(entity instanceof ScriptedEntity)) unsupported.add(bpe.name);
      const eb = enableBehavior(bpe.name);
      if (eb) {
        // 2.0 uses explicit flags; 1.1 used circuit_mode_of_operation (1 = enable/disable, 3 = set filters...)
        const flag = cb[eb.flag] ?? (eb.flag === 'circuit_enabled' ? cb.circuit_enable_disable : undefined);
        entity.useCondition = !!(flag ?? (eb.onByDefault || (legacy && cb.circuit_mode_of_operation === 1)));
        entity.condition = cond(cb.circuit_condition);
      }
      for (const c of controlsFor(bpe.name)) {
        entity.controlFlags[c.field] = !!cb[c.flag];
        // the game leaves the signal out when it is the default one
        entity.controlSignals[c.field] = normalizeSignal(cb[c.field] ?? (cb[c.flag] ? c.defaultSignal : undefined));
      }
      if (bpe.cnsim?.readings) {
        entity.readings = bpe.cnsim.readings.map((r: any) => ({ signal: normalizeSignal(r.signal)!, count: r.count })).filter((r: any) => r.signal);
        entity.commitOutputs();
      }
    }
    const select = wireSelection(entity.name);
    if (select.input && cb.input_networks) entity.inputNetworks = normalizeNetworks(cb.input_networks);
    if (select.output && cb.output_networks) entity.outputNetworks = normalizeNetworks(cb.output_networks);
    if (entity.isStaticSource) entity.commitOutputs();
    entities.push(entity);
  }

  if (unsupported.size) {
    warnings.push(`Placed but not simulated (settings are preserved, wires are kept): ${Array.from(unsupported).join(', ')}`);
  }

  const byNumber = new Map(entities.map((e) => [e.id, e]));
  const wires: ImportedWire[] = [];

  if (Array.isArray(bp.wires)) {
    for (const w of bp.wires) {
      const [a, ca, b, cb2] = w;
      const color = connectorColor(ca);
      if (!color || connectorColor(cb2) !== color) continue; // copper / invalid
      if (!byNumber.has(a) || !byNumber.has(b)) continue;
      wires.push({ from: a, fromConnector: ca, to: b, toConnector: cb2, color });
    }
  }

  // 1.1 connections
  for (const bpe of bp.entities ?? []) {
    if (!bpe.connections) continue;
    // two-sided by what the entity is, not by its name: a mod's combinator has two sides too
    const isComb = (n: number) => byNumber.get(n)?.isCombinator ?? false;
    const connId = (entityNum: number, circuitId: number, color: WireColor) => {
      const base = isComb(entityNum) && circuitId === 2 ? 3 : 1;
      return color === 'red' ? base : base + 1;
    };
    for (const [circuitIdStr, data] of Object.entries<any>(bpe.connections)) {
      const circuitId = parseInt(circuitIdStr, 10);
      if (!(circuitId === 1 || circuitId === 2)) continue;
      for (const color of ['red', 'green'] as WireColor[]) {
        for (const t of data?.[color] ?? []) {
          if (!byNumber.has(t.entity_id)) continue;
          wires.push({
            from: bpe.entity_number,
            fromConnector: connId(bpe.entity_number, circuitId, color),
            to: t.entity_id,
            toConnector: connId(t.entity_id, t.circuit_id ?? 1, color),
            color
          });
        }
      }
    }
  }

  return { entities, wires, warnings };
}

// ---------------------------------------------------------------------------------------------
// Export (always Factorio 2.0)
// ---------------------------------------------------------------------------------------------

function sig(s?: SignalID): any {
  if (!s) return undefined;
  const o: any = { name: s.name };
  if (s.type !== 'item') o.type = s.type;
  if (s.quality) o.quality = s.quality;
  return o;
}

function condOut(c?: CircuitCondition): any {
  if (!c) return undefined;
  const o: any = { comparator: c.comparator };
  if (c.first_signal) o.first_signal = sig(c.first_signal);
  if (c.second_signal) o.second_signal = sig(c.second_signal);
  else o.constant = c.constant ?? 0;
  return o;
}

function clean<T extends Record<string, any>>(o: T): T {
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  return o;
}

export function exportEntityControl(entity: BaseEntity, bpe: BlueprintEntity): void {
  exportSettings(entity, bpe);
  const select = wireSelection(entity.name);
  if (!select.input && !select.output) return;
  const cb: any = { ...(bpe.control_behavior ?? {}) };
  delete cb.input_networks;
  delete cb.output_networks;
  const input = select.input ? exportNetworks(entity.inputNetworks) : undefined;
  const output = select.output ? exportNetworks(entity.outputNetworks) : undefined;
  if (input) cb.input_networks = input;
  if (output) cb.output_networks = output;
  if (Object.keys(cb).length) bpe.control_behavior = cb;
  else delete bpe.control_behavior;
}

function exportSettings(entity: BaseEntity, bpe: BlueprintEntity): void {
  if (entity instanceof ConstantCombinator) {
    bpe.control_behavior = clean({
      sections: {
        sections: entity.sections.map((s, si) =>
          clean({
            index: si + 1,
            filters: s.filters
              .filter((f) => f.signal)
              .map((f, i) =>
                clean({
                  index: i + 1,
                  type: f.signal.type !== 'item' ? f.signal.type : undefined,
                  name: f.signal.name,
                  quality: f.signal.quality ?? 'normal',
                  comparator: '=',
                  count: f.count
                })
              ),
            group: s.group,
            multiplier: s.multiplier,
            active: s.enabled ? undefined : false
          })
        )
      },
      is_on: entity.enabled ? undefined : false
    });
  } else if (entity instanceof ArithmeticCombinator) {
    const p = entity.params;
    bpe.control_behavior = {
      arithmetic_conditions: clean({
        first_signal: sig(p.first_signal),
        first_constant: p.first_signal ? undefined : p.first_constant ?? 0,
        first_signal_networks: p.first_signal ? exportNetworks(p.first_signal_networks) : undefined,
        operation: p.operation,
        second_signal: sig(p.second_signal),
        second_constant: p.second_signal ? undefined : p.second_constant ?? 0,
        second_signal_networks: p.second_signal ? exportNetworks(p.second_signal_networks) : undefined,
        output_signal: sig(p.output_signal)
      })
    };
  } else if (entity instanceof DeciderCombinator) {
    const outputOut = (o: DeciderOutput) =>
      clean({
        signal: sig(o.signal),
        copy_count_from_input: o.copy_count_from_input ? undefined : false,
        constant: o.copy_count_from_input || (o.constant ?? 1) === 1 ? undefined : o.constant,
        networks: o.copy_count_from_input ? exportNetworks(o.networks) : undefined
      });
    const elseOutputs = (entity.params.else_outputs ?? []).filter((o) => o.signal);
    bpe.control_behavior = {
      decider_conditions: clean({
        conditions: entity.params.conditions.map((c, i) =>
          clean({
            first_signal: sig(c.first_signal),
            first_signal_networks: exportNetworks(c.first_signal_networks),
            second_signal: sig(c.second_signal),
            second_signal_networks: c.second_signal ? exportNetworks(c.second_signal_networks) : undefined,
            constant: c.second_signal ? undefined : c.constant ?? 0,
            comparator: c.comparator,
            compare_type: i === 0 ? undefined : c.compare_type ?? 'or'
          })
        ),
        outputs: entity.params.outputs.filter((o) => o.signal).map(outputOut),
        else_outputs: elseOutputs.length ? elseOutputs.map(outputOut) : undefined
      })
    };
  } else if (entity instanceof SelectorCombinator) {
    const p = entity.params;
    const o: any = { operation: p.operation };
    if (p.operation === 'select') {
      o.select_max = p.select_max ?? true;
      if (p.index_signal) o.index_signal = sig(p.index_signal);
      else o.index_constant = p.index_constant ?? 0;
      if (p.index_comparator && p.index_comparator !== '=') o.index_comparator = p.index_comparator;
    } else if (p.operation === 'count') {
      o.count_signal = sig(p.count_signal);
    } else if (p.operation === 'random') {
      o.random_update_interval = p.random_update_interval ?? 0;
    } else if (p.operation === 'quality-transfer') {
      o.quality_destination_signal = sig(p.quality_destination_signal);
      if (p.quality_source_signal) {
        o.select_quality_from_signal = true;
        o.quality_source_signal = sig(p.quality_source_signal);
      } else if (p.quality_source_static && p.quality_source_static !== 'normal') o.quality_source_static = { name: p.quality_source_static };
    } else if (p.operation === 'quality-filter') {
      if (p.quality_filter) o.quality_filter = { quality: p.quality_filter.quality, comparator: p.quality_filter.comparator };
    } else if (p.operation === 'quality-select') {
      o.select_highest_quality = p.select_highest_quality ?? true;
    } else if (p.operation === 'time') {
      o.game_tick_signal = p.time_game_tick_signal ? sig(p.time_game_tick_signal) : undefined;
      o.day_tick_signal = p.time_day_tick_signal ? sig(p.time_day_tick_signal) : undefined;
      o.day_length_signal = p.time_day_length_signal ? sig(p.time_day_length_signal) : undefined;
    }
    bpe.control_behavior = clean(o);
  } else if (entity instanceof SmallLamp) {
    const mode = LAMP_COLOR_MODES.indexOf(entity.colorMode);
    // colour signals are only written when they differ from the game's defaults
    const custom = (s: SignalID, fallback: string) => (s.type === 'virtual' && s.name === fallback && !s.quality ? undefined : sig(s));
    bpe.control_behavior = clean({
      circuit_enabled: entity.circuitEnableDisable || undefined,
      circuit_condition: condOut(entity.condition),
      use_colors: entity.useColors || undefined,
      color_mode: entity.useColors && mode > 0 ? mode : undefined,
      red_signal: custom(entity.redSignal, 'signal-red'),
      green_signal: custom(entity.greenSignal, 'signal-green'),
      blue_signal: custom(entity.blueSignal, 'signal-blue'),
      rgb_signal: custom(entity.rgbSignal, 'signal-white')
    });
  } else if (entity instanceof DisplayPanel) {
    if (entity.staticText) bpe.text = entity.staticText;
    if (entity.staticIcon) bpe.icon = sig(entity.staticIcon);
    if (entity.messages.length) {
      bpe.control_behavior = {
        parameters: entity.messages.map((m) => clean({ text: m.text || undefined, icon: sig(m.icon), condition: condOut(m.condition) }))
      };
    }
  } else if (entity instanceof StorageChest) {
    Object.assign(bpe, entity.raw);
  } else if (entity instanceof GenericEntity) {
    Object.assign(bpe, entity.raw);
    const eb = enableBehavior(entity.name);
    const ctl = controlsFor(entity.name);
    if (eb || ctl.length) {
      const cb: any = { ...(entity.raw.control_behavior ?? {}) };
      delete cb.circuit_enable_disable; // the old, ignored spelling of circuit_enabled
      if (eb) {
        if (entity.useCondition) {
          cb[eb.flag] = true;
          cb.circuit_condition = condOut(entity.condition);
        } else {
          if (eb.onByDefault) cb[eb.flag] = false;
          else delete cb[eb.flag];
          delete cb.circuit_condition;
          delete cb.circuit_mode_of_operation;
        }
      }
      for (const c of ctl) {
        const s = entity.controlSignals[c.field];
        if (entity.controlFlags[c.field] && s) {
          cb[c.flag] = true;
          cb[c.field] = sig(s);
        } else {
          delete cb[c.flag];
          delete cb[c.field];
        }
      }
      if (Object.keys(cb).length) bpe.control_behavior = cb;
      else delete bpe.control_behavior;
    }
  }
}

export interface ExportOptions {
  label?: string;
  /** Keep simulator ids as entity_number (used for internal save/undo, not for the game). */
  preserveIds?: boolean;
  /** Include simulator-only data (chest contents, names, locks). */
  includeSimState?: boolean;
}

export function exportBlueprint(
  entities: BaseEntity[],
  wires: { fromEntityId: number; fromConnectorId: number; toEntityId: number; toConnectorId: number }[],
  opts: ExportOptions = {}
): BlueprintData {
  const numberOf = new Map<number, number>();
  const sorted = [...entities].sort((a, b) => a.id - b.id);
  sorted.forEach((e, i) => numberOf.set(e.id, opts.preserveIds ? e.id : i + 1));

  const bpEntities: BlueprintEntity[] = sorted.map((e) => {
    const bpe: BlueprintEntity = {
      entity_number: numberOf.get(e.id)!,
      name: e.name,
      position: { x: e.position.x, y: e.position.y }
    };
    if (e.direction) bpe.direction = e.direction;
    exportEntityControl(e, bpe);
    // the explanation stays with the entity for as long as its first line is still the name
    const description = e.notes?.split('\n')[0] === (e.customName ?? '') ? e.notes : e.customName;
    if (description) bpe.player_description = description;
    if (e.quality) bpe.quality = e.quality;
    if (opts.includeSimState) {
      const sim: any = {};
      if (e.locked) sim.locked = true;
      if (e instanceof GenericEntity && e.readings.length) sim.readings = e.readings.map((r) => ({ signal: r.signal, count: r.count }));
      // also when emptied, or the items the blueprint asks for would come back
      if (e instanceof StorageChest && (e.inventory.length || e.raw.items)) {
        sim.inventory = e.inventory.map((i) => ({ signal: i.signal, count: i.count }));
      }
      if (e instanceof StorageChest && e.deliveryTicks !== undefined) sim.delivery = e.deliveryTicks;
      if (e instanceof StorageChest && e.unlimited) sim.unlimited = true;
      if (Object.keys(sim).length) bpe.cnsim = sim;
    }
    return bpe;
  });

  const bpWires: number[][] = [];
  for (const w of wires) {
    const a = numberOf.get(w.fromEntityId);
    const b = numberOf.get(w.toEntityId);
    if (a && b) bpWires.push([a, w.fromConnectorId, b, w.toConnectorId]);
  }

  const data: BlueprintData = {
    item: 'blueprint',
    label: opts.label ?? 'CNSim circuit',
    icons: [{ index: 1, signal: { name: 'decider-combinator' } }],
    entities: bpEntities,
    version: BLUEPRINT_VERSION_2_0
  };
  if (bpWires.length) data.wires = bpWires;
  return data;
}
