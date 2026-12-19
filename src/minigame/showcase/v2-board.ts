/**
 * What the app adds when it opens version 2 of the CTS and CTCS showcases: the board built in code,
 * the railway under it, probes on the switches' signals and the goods, and two lessons that turn a
 * switch on by themselves.
 */
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { BaseEntity } from '../../core/entities/base-entity.js';
import { StorageChest } from '../../core/entities/storage-chest.js';
import { Check, TestCase } from '../../core/engine/test-bench.js';
import { Probe, channelOf } from '../../core/probes.js';
import { SignalID } from '../../core/types/signal.js';
import { ensureFcpu } from '../../plugins/fcpu/builtin.js';
import { I, V } from '../builder.js';
import ctsDemo from '../../../showcases/cts-2/demo.txt?raw';
import ctcsDemo from '../../../showcases/ctcs-2/demo.txt?raw';
import { layTrack } from './showcase-track.js';
import { buildCts2, SETTINGS_CTS2 } from './cts-2.js';
import { buildCtcs2, SETTINGS_CTCS2 } from './ctcs-2.js';
import { Add, ctcsStory, ctsStory } from './v2-probes.js';
import { CONTROL_LANDMARK, DRAIN, ENABLE, SWITCHES } from './v2.js';

/** Pins of an entity, as the simulator numbers them. */
const RED = 1;
const GREEN = 2;
const OUT_GREEN = 4;
const COLORS = ['#f59e0b', '#34d399', '#60a5fa', '#f472b6', '#a78bfa', '#facc15', '#22d3ee', '#fb7185', '#4ade80', '#c084fc'];

interface Goods {
  providers: Record<number, { item: string; stock: number }>;
  requesters: Record<number, { item: string; want: number }>;
}

function dress(world: SimulationWorld, settings: Goods, chests: (n: number) => StorageChest[], demo: string, id: string, fill: number, story: (named: (start: string) => BaseEntity, add: Add) => void): Probe[] {
  layTrack(world, demo, CONTROL_LANDMARK);
  const named = (start: string): BaseEntity => {
    const found = [...world.entities.values()].find((e) => (e.notes ?? '').startsWith(start));
    if (!found) throw new Error(`no ${start}`);
    return found;
  };
  const enable = named('Control: may the requesters ask');
  const drain = named('Control: send the goods back');

  const probes: Probe[] = [];
  const probe = (entity: BaseEntity, connectorId: number, mode: Probe['mode'], signal: SignalID, name: string) =>
    probes.push({ id: `${id}-${probes.length}`, entityId: entity.id, connectorId, signal, mode, color: COLORS[probes.length % COLORS.length], names: { [channelOf(signal)]: name } });
  probe(enable, OUT_GREEN, 'output', ENABLE, 'the requesters may ask (E)');
  probe(drain, OUT_GREEN, 'output', DRAIN, 'robots take the goods back (D)');
  // the order's way through the system, step by step
  story(named, (entity, signal, name, pin) => probe(entity, pin === 'in' ? RED : OUT_GREEN, pin === 'in' ? 'network' : 'output', signal, name));
  for (const [n, p] of Object.entries(settings.providers)) probe(chests(Number(n))[0], RED, 'network', I(p.item), `provider ${n}: ${p.item} in stock`);
  for (const [n, r] of Object.entries(settings.requesters)) probe(chests(Number(n))[0], RED, 'network', I(r.item), `requester ${n}: ${r.item} received`);

  const cases: TestCase[] = [];
  const lesson = (name: string, duration: number, switched: string, signal: SignalID) => {
    const tc: TestCase = {
      id: `${id}-lesson-${cases.length + 1}`,
      name: `${cases.length + 1}. ${name}`,
      duration,
      stimuli: [{ id: `${id}-s${cases.length}`, enabled: true, target: { entityId: named(`${switched}\nSwitch`).id, connectorId: GREEN }, signals: [{ signal, count: 1 }], schedule: { from: 10 }, note: `the ${switched} switch` }],
      checks: []
    };
    cases.push(tc);
    return (entity: BaseEntity, connectorId: number, mode: Check['mode'], of: SignalID, comparator: Check['comparator'], value: number, from: number, to: number, note: string) =>
      tc.checks.push({ id: `${tc.id}-c${tc.checks.length}`, enabled: true, target: { entityId: entity.id, connectorId }, mode, signal: of, comparator, value, from, to, note });
  };

  const once = lesson('Run once: every requester is filled', fill, SWITCHES.once, V('O'));
  once(enable, OUT_GREEN, 'output', ENABLE, '=', 1, 20, 20, 'the switch lets the requesters ask');
  once(drain, OUT_GREEN, 'output', DRAIN, '=', 0, 20, fill, 'nothing is sent back');
  for (const [n, r] of Object.entries(settings.requesters)) once(chests(Number(n))[0], RED, 'network', I(r.item), '≥', r.want, fill, fill, `requester ${n} has its ${r.item}`);

  const reset = lesson('Reset: nothing is asked for, and the goods go back', 100, SWITCHES.reset, V('R'));
  reset(enable, OUT_GREEN, 'output', ENABLE, '=', 0, 20, 100, 'no requester may ask');
  reset(drain, OUT_GREEN, 'output', DRAIN, '=', 1, 20, 100, 'what they hold is handed to the robots');

  world.bench = { cases, activeCaseId: null, live: true };
  return probes;
}

export function cts2Board(world: SimulationWorld): Probe[] {
  ensureFcpu();
  const cts = buildCts2(world);
  return dress(world, SETTINGS_CTS2, (n) => cts.stations[n].chests, ctsDemo, 'cts2', 6000, (named, add) => ctsStory(cts, named, add, SETTINGS_CTS2));
}

export function ctcs2Board(world: SimulationWorld): Probe[] {
  ensureFcpu();
  const ctcs = buildCtcs2(world);
  return dress(world, SETTINGS_CTCS2, (n) => ctcs.chests[n], ctcsDemo, 'ctcs2', 6000, (named, add) => ctcsStory(ctcs, named, add, SETTINGS_CTCS2));
}
