import { SimulationWorld } from '../../src/core/engine/simulation-world.js';
import { BaseEntity } from '../../src/core/entities/base-entity.js';
import { SmallLamp, LAMP_COLOR_SIGNALS } from '../../src/core/entities/small-lamp.js';
import { DisplayPanel } from '../../src/core/entities/display-panel.js';
import { StorageChest } from '../../src/core/entities/storage-chest.js';
import { SelectorCombinator } from '../../src/core/entities/selector-combinator.js';
import { GenericEntity } from '../../src/core/entities/passive.js';
import { decodeBlueprintString } from '../../src/core/blueprint/decoder.js';
import { BlueprintEntity, exportEntityControl, importBlueprint } from '../../src/core/blueprint/serialize.js';
import { enableBehavior } from '../../src/core/entity-catalog.js';
import { footprintFor } from '../../src/core/geometry.js';
import { SignalID, SignalMap, signalKey } from '../../src/core/types/signal.js';
import { GameServer } from './server.js';

export interface CompareOptions {
  /** Ticks to compare, starting at tick 0. 0 checks only layout, wires and settings. */
  ticks: number;
  /** Signals that depend on the map's clock: only their change over time is compared. */
  relative?: SignalID[];
}

/** Colours the game gives to the lamp's colour-mapping signals. */
const GAME_COLORS: Record<string, [number, number, number]> = {
  'signal-red': [1, 0, 0],
  'signal-green': [0, 1, 0],
  'signal-blue': [0, 0, 1],
  'signal-yellow': [1, 1, 0],
  'signal-pink': [1, 0, 1],
  'signal-cyan': [0, 1, 1],
  'signal-white': [1, 1, 1],
  'signal-grey': [0.5, 0.5, 0.5],
  'signal-black': [0, 0, 0]
};

/** The mod serialises empty Lua tables as {}. */
const list = <T>(v: T[] | Record<string, never> | undefined): T[] => (Array.isArray(v) ? v : []);

const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, x) =>
    x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x
  );

/**
 * The configuration of an entity, as far as the simulator models it. `sent` is the original, used to
 * ignore what the game fills in or drops by itself.
 */
function settingsOf(e: BaseEntity, sent: BaseEntity = e): string {
  // of a chest's settings only the wire selection is modelled
  if (e instanceof StorageChest) return stable({ inputNetworks: e.inputNetworks, outputNetworks: e.outputNetworks });
  if (e instanceof GenericEntity) {
    const controls = Object.fromEntries(Object.entries(e.controlSignals).filter(([k]) => e.controlFlags[k]));
    // unnamed train stops get a random name from the game
    const station = (sent as GenericEntity).raw.station ? e.raw.station : undefined;
    const { inputNetworks, outputNetworks } = e;
    return stable({ useCondition: e.useCondition, condition: e.useCondition ? e.condition : undefined, controls, station, inputNetworks, outputNetworks });
  }
  const bpe: BlueprintEntity = { entity_number: 0, name: e.name, position: { x: 0, y: 0 } };
  exportEntityControl(e, bpe);
  // a panel with messages ignores its static text and icon, and the game discards them
  const messages = sent instanceof DisplayPanel && sent.messages.length > 0;
  return stable({ control: bpe.control_behavior, text: messages ? undefined : bpe.text, icon: messages ? undefined : bpe.icon });
}

const wireKey = (a: number, ca: number, b: number, cb: number) => [`${a}:${ca}`, `${b}:${cb}`].sort().join(' - ');

/** `m`, showing only the signals whose value differs from `other` (long lists stay readable). */
function describe(m: SignalMap, other: SignalMap): string {
  const parts = Object.keys(m)
    .filter((k) => m[k] !== other[k])
    .sort()
    .map((k) => `${k.replace(/^virtual:signal-|^item:/, '')}=${m[k]}`);
  const same = Object.keys(m).length - parts.length;
  return `{${parts.join(', ')}}${same ? ` + ${same} matching` : ''}`;
}

/**
 * Builds the circuit in the game, runs it and reports every way the game disagrees with the
 * simulator: placement, wires, settings, and the value on every wired connector at every tick.
 * An empty list means they agree.
 */
export async function compareWithGame(game: GameServer, world: SimulationWorld, options: CompareOptions): Promise<string[]> {
  const problems: string[] = [];
  world.resetSimulation();
  // exportBlueprint numbers entities 1..n in id order
  const ordered = [...world.entities.values()].sort((a, b) => a.id - b.id);
  const entityOf = (n: number) => ordered[n - 1];
  const numberOf = new Map(ordered.map((e, i) => [e.id, i + 1]));
  const label = (n: number) => `#${n} ${entityOf(n).customName ? `"${entityOf(n).customName}" ` : ''}${entityOf(n).name}`;

  const contents: Record<string, { name: string; count: number; quality: string }[]> = {};
  for (const e of ordered) {
    if (e instanceof StorageChest && e.inventory.length) {
      contents[String(numberOf.get(e.id))] = e.inventory
        .filter((i) => i.count > 0)
        .map((i) => ({ name: i.signal.name, count: i.count, quality: i.signal.quality ?? 'normal' }));
    }
  }

  const loaded = await game.call('load', { bp: world.exportBlueprint('cnsim test'), contents });

  // ---- placement
  for (const f of list<any>(loaded.failed)) problems.push(`${label(f.n)}: the game could not place it`);
  const built = list<any>(loaded.entities);
  // entities the game refuses to even ghost (surface conditions, missing resources) are not in `failed`
  const accounted = new Set([...built, ...list<any>(loaded.failed)].map((g) => g.n));
  ordered.forEach((_, i) => {
    if (!accounted.has(i + 1)) problems.push(`${label(i + 1)}: the game did not place it`);
  });
  let offset: string | undefined;
  for (const g of built) {
    const e = entityOf(g.n);
    const here = `${g.x - e.position.x},${g.y - e.position.y}`;
    offset ??= here;
    if (here !== offset) problems.push(`${label(g.n)}: placed at offset ${here}, others at ${offset} (footprint or position differs)`);
    const f = footprintFor(e.name, e.direction);
    if (g.tile_width !== f.w || g.tile_height !== f.h) problems.push(`${label(g.n)}: size ${g.tile_width}x${g.tile_height} in game, ${f.w}x${f.h} in the simulator`);
  }

  // ---- wires and settings, from the game's own blueprint of what it built
  const back = importBlueprint(decodeBlueprintString(loaded.bp).blueprint!);
  const ours = (exported: number) => loaded.numbers[String(exported)] as number;
  const gameWires = new Set(back.wires.map((w) => wireKey(ours(w.from), w.fromConnector, ours(w.to), w.toConnector)));
  const simWires = new Set(world.getAllWires().map((w) => wireKey(numberOf.get(w.fromEntityId)!, w.fromConnectorId, numberOf.get(w.toEntityId)!, w.toConnectorId)));
  for (const w of simWires) if (!gameWires.has(w)) problems.push(`wire ${w} is missing in the game`);
  for (const w of gameWires) if (!simWires.has(w)) problems.push(`wire ${w} exists only in the game`);
  for (const theirs of back.entities) {
    const n = ours(theirs.id);
    if (!n) continue;
    const sent = settingsOf(entityOf(n));
    const kept = settingsOf(theirs, entityOf(n));
    if (sent !== kept) problems.push(`${label(n)}: settings changed on import\n      sent ${sent}\n      game ${kept}`);
  }

  if (options.ticks <= 0 || built.length === 0) return problems;

  // ---- behaviour, tick by tick
  await game.call('start', { ticks: options.ticks + 1 });
  const deadline = Date.now() + 30000;
  while ((await game.call('status')).state !== 'done') {
    if (Date.now() > deadline) throw new Error('the game did not finish the recording');
    await new Promise((r) => setTimeout(r, 25));
  }
  // sample 0 is the moment the circuit is switched on; sample t+1 corresponds to simulator tick t
  const samples = list<any>((await game.call('result')).samples).slice(1);

  const wiredPins = new Map<number, Set<number>>();
  for (const w of world.getAllWires()) {
    for (const [id, c] of [[w.fromEntityId, w.fromConnectorId], [w.toEntityId, w.toConnectorId]] as const) {
      const n = numberOf.get(id)!;
      if (!wiredPins.has(n)) wiredPins.set(n, new Set());
      wiredPins.get(n)!.add(c);
    }
  }
  const random = ordered.some((e) => e instanceof SelectorCombinator && e.params.operation === 'random');
  // the game links a freshly built radar during its first tick, after the values of tick 0 are read
  const radar = ordered.some((e) => e.name === 'radar');
  const relative = new Set((options.relative ?? []).map(signalKey));
  const offsets = new Map<string, number>();
  const reported = new Set<string>(); // report each entity once, at its first differing tick
  const differ = (n: number, what: string, tick: number, sim: string, real: string) => {
    if (reported.has(`${n}:${what}`)) return;
    reported.add(`${n}:${what}`);
    problems.push(`tick ${tick}, ${label(n)}, ${what}: simulator ${sim}, game ${real}`);
  };

  if (samples.length < options.ticks) problems.push(`only ${samples.length} of ${options.ticks} ticks were recorded`);
  for (let tick = 0; tick < Math.min(options.ticks, samples.length); tick++) {
    for (const row of list<any>(samples[tick].entities)) {
      const e = entityOf(row.n);
      // the random selector uses the game's own generator: values cannot be compared
      if (!random && !(radar && tick === 0)) {
        for (const pin of wiredPins.get(row.n) ?? []) {
          const sim = { ...world.getNetworkSignals(e.id, pin) };
          const real: SignalMap = {};
          for (const [type, name, quality, count] of list<any>(row.connectors?.[String(pin)])) {
            real[signalKey({ type, name, quality })] = count;
          }
          for (const key of relative) {
            if (sim[key] === undefined && real[key] === undefined) continue;
            const delta = (real[key] ?? 0) - (sim[key] ?? 0);
            // tick 0 is skipped: nothing has been computed yet
            if (tick === 0) continue;
            const id = `${row.n}:${pin}:${key}`;
            if (!offsets.has(id)) offsets.set(id, delta);
            // the day tick comes from a fraction of the day, so rounding can shift it by one
            if (Math.abs(offsets.get(id)! - delta) <= 1) {
              delete sim[key];
              delete real[key];
            }
          }
          if (stable(sim) !== stable(real)) differ(row.n, `connector ${pin}`, tick, describe(sim, real), describe(real, sim));
        }
      }
      if (random) continue;
      if (e instanceof SmallLamp) {
        const lit = row.disabled !== true;
        if (lit !== e.isActive) differ(row.n, 'lamp', tick, e.isActive ? 'on' : 'off', lit ? 'on' : 'off');
        else if (lit && e.useColors && row.color) {
          const real: number[] = [row.color.r, row.color.g, row.color.b];
          const mapped = LAMP_COLOR_SIGNALS.find((c) => c.css === e.activeColor);
          const rgb = /rgb\((\d+),(\d+),(\d+)\)/.exec(e.activeColor);
          const sim = mapped ? GAME_COLORS[mapped.name] : rgb ? rgb.slice(1).map((v) => Number(v) / 255) : undefined;
          if (sim && sim.some((v, i) => Math.abs(v - real[i]) > 2 / 255)) {
            differ(row.n, 'colour', tick, sim.map((v) => v.toFixed(2)).join('/'), real.map((v) => v.toFixed(2)).join('/'));
          }
        }
      } else if (e instanceof DisplayPanel && wiredPins.has(row.n)) {
        const real = `"${row.text ?? ''}" ${row.icon ?? ''}`.trim();
        const sim = `"${e.shownText}" ${e.shownIcon?.name ?? ''}`.trim();
        if (real !== sim) differ(row.n, 'display', tick, sim, real);
      } else if (e instanceof GenericEntity && e.useCondition && wiredPins.has(row.n)) {
        if (enableBehavior(e.name)?.kind === 'enable' && typeof row.disabled === 'boolean' && row.disabled === e.conditionMet) {
          differ(row.n, 'enable condition', tick, e.conditionMet ? 'met' : 'not met', row.disabled ? 'disabled' : 'enabled');
        }
      }
    }
    world.step();
  }
  return problems;
}
