/**
 * What the app adds when it opens the CTCS showcase: the board built in code, named probes on the
 * signals worth watching, and test cases that double as lessons, in the order a round happens
 * (the run is the same every time: the stations' dice are seeded).
 */
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { BaseEntity } from '../../core/entities/base-entity.js';
import { Check, TestCase } from '../../core/engine/test-bench.js';
import { Probe, channelOf } from '../../core/probes.js';
import { SignalID } from '../../core/types/signal.js';
import { ensureFcpu } from '../../plugins/fcpu/builtin.js';
import { I, V } from '../builder.js';
import demo from '../../../showcases/ctcs/demo.txt?raw';
import { layTrack } from './showcase-track.js';
import { buildCtcs, Ctcs } from './ctcs.js';

/** Pins of an entity, as the simulator numbers them. */
const IN_RED = 1;
const OUT_RED = 3;
const OUT_GREEN = 4;
const COLORS = ['#f59e0b', '#34d399', '#60a5fa', '#f472b6', '#a78bfa', '#facc15', '#22d3ee', '#fb7185', '#4ade80', '#c084fc'];

function probes(c: Ctcs): Probe[] {
  const list: Probe[] = [];
  const add = (entity: BaseEntity, connectorId: number, mode: Probe['mode'], signal: SignalID | undefined, name: string) => {
    list.push({ id: `ctcs-${list.length}`, entityId: entity.id, connectorId, signal, mode, color: COLORS[list.length % COLORS.length], ...(signal ? { names: { [channelOf(signal)]: name } } : {}) });
  };
  add(c.main, OUT_RED, 'output', V('grey'), 'server: a new round');
  for (let n = 1; n <= 4; n++) add(c.key, IN_RED, 'network', V(String(n)), `channel ${n} on the common wire (1 bid, 2 collision, large number: a request)`);
  add(c.key, OUT_RED, 'output', V('pink'), 'server: bid for a channel now');
  add(c.key, OUT_RED, 'output', V('yellow'), 'server: send the request now');
  add(c.key, OUT_RED, 'output', V('cyan'), 'server: providers, bid now');
  add(c.key, OUT_RED, 'output', V('green'), 'server: the booking is over');
  add(c.slots[2].fcpu, OUT_GREEN, 'output', V('P'), 'depot station 3: send a train to provider');
  add(c.slots[3].fcpu, OUT_GREEN, 'output', V('P'), 'depot station 4: send a train to provider');
  add(c.depot, OUT_GREEN, 'output', V('white'), 'depot: every train has left, next round');
  return list;
}

function lessons(c: Ctcs): TestCase[] {
  const cases: TestCase[] = [];
  const lesson = (name: string, duration: number) => {
    const tc: TestCase = { id: `ctcs-lesson-${cases.length + 1}`, name: `${cases.length + 1}. ${name}`, duration, stimuli: [], checks: [] };
    cases.push(tc);
    return (entity: BaseEntity, connectorId: number, mode: Check['mode'], signal: SignalID, comparator: Check['comparator'], value: number, from: number, to: number, note: string) =>
      tc.checks.push({ id: `${tc.id}-c${tc.checks.length}`, enabled: true, target: { entityId: entity.id, connectorId }, mode, signal, comparator, value, from, to, note });
  };
  /** What the common wire carries, read where the channel server reads it. */
  const bus = (check: ReturnType<typeof lesson>) => (signal: SignalID, comparator: Check['comparator'], value: number, from: number, to: number, note: string) => check(c.key, IN_RED, 'network', signal, comparator, value, from, to, note);

  const start = bus(lesson('A round begins: grey, the dictionary, the channels', 40));
  start(V('grey'), '=', 1, 14, 14, 'one tick of grey: a new round, from the server’s main fCPU');
  start(I('wood'), '=', 10, 18, 21, 'then, four ticks long, the dictionary: how many of an item fit in a stack (wood: 10)');
  start(V('1'), '=', 1, 22, 25, 'then the list of channels the requesters may use: signals 1 to 4');

  const bids = bus(lesson('Each requester bids for a channel at random, and collisions are tried again', 100));
  bids(V('pink'), '=', 1, 32, 32, 'pink: bid now');
  bids(V('4'), '=', 2, 33, 37, 'both requesters picked channel 4: a 2 on the wire, a collision');
  bids(V('pink'), '=', 1, 60, 60, 'so pink again: each tries once more with the channels that are left…');
  bids(V('3'), '=', 1, 61, 65, '…and now each has a channel of its own (3 and 4): every value is 1');
  bids(V('4'), '=', 1, 61, 65, 'they may speak');

  const requests = bus(lesson('All the requests, at once', 200));
  requests(V('yellow'), '=', 1, 71, 71, 'yellow: speak now');
  requests(V('3'), '=', 1004001005, 81, 81, 'each requester puts a number on its own channel: wagons 004, locomotives 001, goods 005 (wood’s place in the dictionary)');
  requests(V('yellow'), '=', 1, 167, 167, 'yellow again, for the second half');
  requests(V('3'), '=', 2000001001, 168, 168, 'requester 1, on channel 3, asks for 1 thousand (the second number: its station, 001, and the thousands, 001)');
  requests(V('4'), '=', 2000002002, 168, 168, 'requester 2 asks for 2 thousand');

  const providers = bus(lesson('Providers bid for a request', 290));
  providers(V('cyan'), '=', 1, 205, 205, 'cyan: providers, bid now');
  providers(V('cyan'), '=', 1, 225, 225, 'the providers have filtered the two requests (goods, trains, amount) and each picks one at random…');
  providers(V('3'), '=', 1, 227, 231, '…one on channel 3, the other on channel 4: no collision, the orders are booked');
  providers(V('4'), '=', 1, 227, 231, 'a 2 on a channel would be two providers after the same request');

  const booked = bus(lesson('The booking: trains per channel', 300));
  booked(V('green'), '=', 1, 250, 250, 'green: the booking is over, the providers tell the depot');
  booked(V('3'), '=', 2, 251, 251, 'two trains on channel 3 (the 1 thousand)…');
  booked(V('4'), '=', 3, 251, 251, '…and three on channel 4 (the 2 thousand)');
  booked(V('3'), '=', 7, 252, 252, 'then who delivers: provider 7 on channel 3…');
  booked(V('4'), '=', 8, 252, 252, '…provider 8 on channel 4');

  const go = lesson('The depot stations send the trains, one by one', 2900);
  go(c.slots[2].fcpu, OUT_GREEN, 'output', V('P'), '=', 7, 258, 261, 'the station that listens to channel 3 asks for a train to provider 7; the train standing at its stop leaves');
  go(c.slots[2].fcpu, OUT_GREEN, 'output', V('P'), '=', 7, 265, 1430, 'and asks again for the second train, which has to come back first');
  go(c.slots[3].fcpu, OUT_GREEN, 'output', V('P'), '=', 8, 258, 261, 'the station of channel 4 does the same for provider 8');
  go(c.depot, OUT_GREEN, 'output', V('white'), '=', 1, 2846, 2846, 'when every train has left the depot sends white: the next round begins');

  const again = bus(lesson('The next round: collisions of requesters and of providers', 3200));
  again(V('grey'), '=', 1, 2859, 2859, 'grey: the second round');
  again(V('2'), '=', 2, 2878, 2882, 'two requesters on channel 2: a collision, as in the first round');
  again(V('cyan'), '=', 1, 3050, 3050, 'cyan: providers, bid now');
  again(V('4'), '=', 2, 3072, 3076, 'both providers picked the request on channel 4: a collision between providers');
  again(V('1'), '=', 2, 3092, 3096, 'one drops it and picks the other, but so does the other: a collision again');
  again(V('1'), '=', 1, 3112, 3116, '…until each has a request of its own');
  return cases;
}

/** Builds the showcase into an empty world and returns the probes to show. */
export function ctcsBoard(world: SimulationWorld): Probe[] {
  ensureFcpu();
  const c = buildCtcs(world);
  layTrack(world, demo);
  world.bench = { cases: lessons(c), activeCaseId: null, live: true };
  return probes(c);
}
