/**
 * What the app adds when it opens the CTS showcase: the board built in code, named probes on the
 * signals worth watching, and test cases that double as lessons, in the order a booking happens.
 */
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { BaseEntity } from '../../core/entities/base-entity.js';
import { Check, TestCase } from '../../core/engine/test-bench.js';
import { Probe, channelOf } from '../../core/probes.js';
import { SignalID } from '../../core/types/signal.js';
import { ensureFcpu } from '../../plugins/fcpu/builtin.js';
import { I, V } from '../builder.js';
import demo from '../../../showcases/cts/demo.txt?raw';
import { layTrack } from './showcase-track.js';
import { buildCts, Cts, STATION_NUMBER } from './cts.js';

/** Pins of an entity, as the simulator numbers them. */
const OUT_GREEN = 4;
const COLORS = ['#f59e0b', '#34d399', '#60a5fa', '#f472b6', '#a78bfa', '#facc15', '#22d3ee', '#fb7185', '#4ade80', '#c084fc'];

function probes({ stations }: Cts): Probe[] {
  const list: Probe[] = [];
  const add = (entity: BaseEntity, signal: SignalID, name: string) => {
    list.push({ id: `cts-${list.length}`, entityId: entity.id, connectorId: OUT_GREEN, signal, mode: 'output', color: COLORS[list.length % COLORS.length], names: { [channelOf(signal)]: name } });
  };
  const depot = stations[1];
  add(depot.main, V('grey'), 'depot polls requester no.');
  add(depot.main, V('yellow'), 'depot polls provider no.');
  add(depot.main, V('Z'), 'trains booked');
  add(depot.aux, V('P'), 'order: provider no.');
  add(depot.aux, V('info'), 'depot slot offered');
  add(depot.aux, V('black'), 'departure seen (memory cleared)');
  add(stations[4].aux, V('R'), 'provider 4: train may go to requester');
  add(stations[2].aux, V('D'), 'requester 2: expecting trains');
  return list;
}

function lessons({ stations }: Cts): TestCase[] {
  const cases: TestCase[] = [];
  const lesson = (name: string, duration: number) => {
    const tc: TestCase = { id: `cts-lesson-${cases.length + 1}`, name: `${cases.length + 1}. ${name}`, duration, stimuli: [], checks: [] };
    cases.push(tc);
    return (entity: BaseEntity, signal: SignalID, comparator: Check['comparator'], value: number, from: number, to: number, note: string) =>
      tc.checks.push({ id: `${tc.id}-c${tc.checks.length}`, enabled: true, target: { entityId: entity.id, connectorId: OUT_GREEN }, mode: 'output', signal, comparator, value, from, to, note });
  };
  const depot = stations[1];

  const poll = lesson('The depot polls the requesters, then the providers', 100);
  poll(depot.main, V('grey'), '=', 2, 16, 16, 'grey 1, then 2, go out in turn: requester 2 is the first that exists');
  poll(stations[2].main, STATION_NUMBER, '=', 2, 19, 19, 'requester 2 answers with its own number…');
  poll(stations[2].main, I('wood'), '=', 2000, 23, 23, '…then what it lacks: 2000 wood');
  poll(depot.main, V('yellow'), '=', 4, 77, 77, 'with an order in hand the depot polls the providers: yellow 1, 2, 3, 4');
  poll(stations[4].main, V('green'), '=', 4, 88, 88, 'provider 4 holds 6000 wood, so it answers green = its number');

  const book = lesson('The booking: three trains of wood', 200);
  book(depot.main, V('Z'), '=', 3, 95, 95, '2000 wood, 800 per train (wood stacks of 5 × 40 slots × 4 wagons): two trains and one more to round up');
  book(stations[4].main, V('Z'), '=', 3, 99, 99, 'the provider hears the number of trains…');
  book(stations[4].main, V('R'), '=', 2, 100, 100, '…and which requester they are for');
  book(stations[2].aux, V('D'), '=', 1, 103, 200, 'the requester’s aux fCPU starts saying D = 1: trains come, and go back to the depot afterwards');
  book(depot.aux, V('P'), '=', 4, 107, 200, 'the depot’s aux fCPU now holds the provider to send trains to');

  const slots = lesson('One train at a time, slot by slot', 260);
  slots(depot.aux, V('info'), '=', 10, 111, 133, 'it offers the order to depot slot 10; the train standing there is told [4] Provider and leaves');
  slots(depot.aux, V('black'), '=', 1, 135, 135, 'it saw the departure (the memory cell) and cleared it with black');
  slots(depot.aux, V('info'), '=', 20, 165, 189, 'the next train: slot 20 (that train must wait for provider 4’s stop, but it has been told)');

  const load = lesson('The provider releases a train only when it is loaded', 1400);
  load(stations[4].aux, V('R'), '=', 0, 340, 1340, 'while the wagons fill the aux fCPU says nothing');
  load(stations[4].aux, V('R'), '=', 2, 1344, 1353, 'a third of the order aboard (680 of 2000): it names requester 2, and the train goes');

  const done = lesson('Both orders are delivered and the trains are home', 9400);
  done(stations[2].aux, V('D'), '=', 1, 103, 5500, 'requester 2 keeps D = 1 until its last train has left');
  done(stations[2].aux, V('D'), '=', 0, 5530, 9400, 'then it stops: the order is done and the requester can ask again');
  done(stations[3].aux, V('D'), '=', 0, 9075, 9400, 'requester 3, served by one train of 2000 iron plates from provider 5, is done too');
  return cases;
}

/** Builds the showcase into an empty world and returns the probes to show. */
export function ctsBoard(world: SimulationWorld): Probe[] {
  ensureFcpu();
  const cts = buildCts(world);
  layTrack(world, demo);
  world.bench = { cases: lessons(cts), activeCaseId: null, live: true };
  return probes(cts);
}
