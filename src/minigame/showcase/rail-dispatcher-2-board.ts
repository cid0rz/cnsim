/**
 * What the app adds when it opens the 2.0 demo: named probes on the signals worth watching and
 * test cases that double as lessons. The demo itself is the blueprint the game exported, so the
 * parts are found by where the generator puts them.
 */
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { BaseEntity } from '../../core/entities/base-entity.js';
import { Check, Stimulus, TestCase } from '../../core/engine/test-bench.js';
import { Probe, channelOf } from '../../core/probes.js';
import { SignalID } from '../../core/types/signal.js';
import { I, V } from '../builder.js';
import { buildDispatcher2, Dispatcher2, OFFICE_SIGNALS, RADIO, STATION } from './rail-dispatcher-2.js';

/** The generator's parts as they stand on a board built from the blueprint. */
export function findParts(world: SimulationWorld): Dispatcher2 {
  const made = buildDispatcher2(new SimulationWorld());
  const everything = [...world.entities.values()];
  const mark = made.office.landmark;
  const found = everything.find((e) => e.customName === mark.customName);
  if (!found) throw new Error('this board has no 2.0 dispatcher');
  const shift = { x: found.position.x - mark.position.x, y: found.position.y - mark.position.y };
  const at = new Map(everything.map((e) => [`${e.name}:${e.position.x},${e.position.y}`, e]));
  const here = <T extends BaseEntity>(e: T): T => {
    const there = at.get(`${e.name}:${e.position.x + shift.x},${e.position.y + shift.y}`);
    if (!there) throw new Error(`${e.customName ?? e.name} is not where the generator puts it`);
    return there as T;
  };
  // the same shape as the generator's, with this board's entities in it
  const move = (value: any): any => {
    if (value instanceof BaseEntity) return here(value);
    if (Array.isArray(value)) return value.map(move);
    if (value && Object.getPrototypeOf(value) === Object.prototype) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === 'station' || k === 'power' ? v : move(v)]));
    return value;
  };
  return { office: move(made.office), stations: move(made.stations), trains: world.trains.trains.map((t) => t.cars[0].id) };
}

/** Pins of an entity, as the simulator numbers them. */
const IN_RED = 1;
const GREEN_PIN = 2;
const OUT_RED = 3;
const OUT_GREEN = 4;

const COLORS = ['#f59e0b', '#34d399', '#60a5fa', '#f472b6', '#a78bfa', '#facc15', '#22d3ee', '#fb7185', '#4ade80', '#c084fc'];

function probes({ office, stations }: Dispatcher2): Probe[] {
  const list: Probe[] = [];
  const add = (entity: BaseEntity, connectorId: number, signal: SignalID, name: string) => {
    list.push({ id: `rail2-${list.length}`, entityId: entity.id, connectorId, signal, mode: 'output', color: COLORS[list.length % COLORS.length], names: { [channelOf(signal)]: name } });
  };
  const { watch } = office;
  add(watch.clock, OUT_RED, OFFICE_SIGNALS.clock, 'dispatcher clock');
  add(watch.offerView, OUT_RED, I('iron-plate'), 'best offer: iron');
  add(watch.demandView, OUT_RED, I('iron-plate'), 'largest demand: iron');
  add(watch.order, OUT_GREEN, RADIO.check, 'order sent');
  add(watch.order, OUT_GREEN, RADIO.amount, 'order amount');
  add(watch.order, OUT_GREEN, RADIO.depot, 'order: depot bit');
  add(stations.A.watch.job, OUT_RED, STATION.amount, 'A: job amount');
  add(stations.A.watch.loaded, OUT_GREEN, STATION.loaded, 'A: items aboard');
  add(stations.A.watch.job, OUT_RED, STATION.done, 'A: loading done');
  add(stations.W.watch.job, OUT_RED, STATION.lock, 'W: train ordered');
  return list;
}

function lessons({ office, stations }: Dispatcher2): TestCase[] {
  const cases: TestCase[] = [];
  const lesson = (name: string, duration: number) => {
    const tc: TestCase = { id: `rail2-lesson-${cases.length + 1}`, name: `${cases.length + 1}. ${name}`, duration, stimuli: [], checks: [] };
    cases.push(tc);
    return {
      check: (entity: BaseEntity, connectorId: number, signal: SignalID, comparator: Check['comparator'], value: number, from: number, to: number, note: string, mode: Check['mode'] = 'output') =>
        tc.checks.push({ id: `${tc.id}-c${tc.checks.length}`, enabled: true, target: { entityId: entity.id, connectorId }, mode, signal, comparator, value, from, to, note }),
      inject: (entity: BaseEntity, signal: SignalID, count: number, from: number, to: number | undefined, note: string, connectorId = GREEN_PIN) => {
        const stimulus: Stimulus = { id: `${tc.id}-s${tc.stimuli.length}`, enabled: true, target: { entityId: entity.id, connectorId }, signals: [{ signal, count }], schedule: { from, to }, note };
        tc.stimuli.push(stimulus);
      }
    };
  };
  const { watch, settings } = office;

  const boards = lesson('Polling fills the two boards', 150);
  boards.check(watch.offerView, OUT_RED, I('iron-plate'), '=', 240, 20, 150, 'A is polled first: its 240 iron plates are the best offer');
  boards.check(watch.offerView, OUT_RED, I('iron-gear-wheel'), '=', 240, 70, 150, 'D is polled fourth');
  boards.check(watch.demandView, OUT_RED, I('iron-plate'), '=', 120, 85, 150, 'then the requesters: W misses 120 iron plates');
  boards.check(watch.demandView, OUT_RED, I('iron-gear-wheel'), '=', 100, 135, 150, 'Z is polled last');

  const first = lesson('The first order: A to W, 80 plates', 160);
  first.check(watch.order, OUT_GREEN, RADIO.check, '=', 0, 0, 145, 'no order while polling and matching');
  first.check(watch.order, OUT_GREEN, V('A'), '=', 1, 146, 146, 'provider A, marked 1');
  first.check(watch.order, OUT_GREEN, V('W'), '=', 2, 146, 146, 'requester W, marked 2');
  first.check(watch.order, OUT_GREEN, RADIO.amount, '=', 80, 146, 146, 'W wants 120, but the load limit is 80');
  first.check(watch.order, OUT_GREEN, RADIO.depot, '=', 1, 146, 146, 'depot 1 takes it');
  first.check(watch.order, OUT_GREEN, RADIO.check, '=', 0, 147, 160, 'an order lasts one tick');

  const exact = lesson('The train loads exactly what was ordered', 1200);
  exact.check(stations.A.watch.loaded, OUT_GREEN, STATION.loaded, '≤', 80, 0, 1200, 'never more than the order');
  exact.check(stations.A.watch.job, OUT_RED, STATION.amount, '=', 80, 170, 1080, 'A remembers its job until the train leaves');
  exact.check(stations.A.watch.job, OUT_RED, STATION.amount, '=', 0, 1130, 1200, 'and forgets it afterwards');

  const supplied = lesson('W ends up with the 120 plates it wants', 4900);
  supplied.check(stations.W.watch.need, IN_RED, I('iron-plate'), '=', 120, 4700, 4900, 'two trips: 80 and then 40', 'network');

  const priority = lesson('Priority: raise Z and it goes first', 160);
  priority.inject(settings.requesterPriority, V('Z'), 2, 0, undefined, 'adds 2 to the priority of Z, as editing the constant would');
  priority.check(watch.order, OUT_GREEN, V('Z'), '=', 2, 146, 146, 'Z is served first although it is polled last');
  priority.check(watch.order, OUT_GREEN, V('D'), '=', 1, 146, 146, 'D has the gear wheels');

  const allow = lesson('Allow list: trade copper only', 160);
  // a constant puts its list on both wire colors: one is counted, the other is matched
  allow.inject(settings.allow, I('copper-plate'), 1, 0, undefined, 'as writing copper plate into the allow list (green wire)');
  allow.inject(settings.allow, I('copper-plate'), 1, 0, undefined, 'the same on the red wire, which counts the list', IN_RED);
  allow.check(watch.order, OUT_GREEN, V('X'), '=', 2, 146, 146, 'only the copper request counts');
  allow.check(watch.order, OUT_GREEN, V('B'), '=', 1, 146, 146, 'B has the copper');

  const pause = lesson('Pause the orders, then let them go', 460);
  pause.inject(settings.enabled, OFFICE_SIGNALS.enabled, -1, 0, 400, 'cancels the "orders on" signal until tick 400');
  pause.check(watch.order, OUT_GREEN, RADIO.check, '=', 0, 0, 449, 'cycles pass without an order');
  pause.check(watch.order, OUT_GREEN, RADIO.check, '=', 1, 450, 450, 'the first cycle after tick 400 sends one');
  return cases;
}

/** Gives a freshly loaded demo its test cases; returns the probes to show. */
export function lessonBoard(world: SimulationWorld): Probe[] {
  const parts = findParts(world);
  world.bench = { cases: lessons(parts), activeCaseId: null, live: true };
  return probes(parts);
}
