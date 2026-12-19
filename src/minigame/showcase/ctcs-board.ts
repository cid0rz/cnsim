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
  for (let n = 1; n <= 6; n++) add(c.key, IN_RED, 'network', V(String(n)), `channel ${n} on the common wire (1 bid, 2 collision, large number: a request)`);
  add(c.key, OUT_RED, 'output', V('pink'), 'server: bid for a channel now');
  add(c.key, OUT_RED, 'output', V('yellow'), 'server: send the request now');
  add(c.key, OUT_RED, 'output', V('cyan'), 'server: providers, bid now');
  add(c.key, OUT_RED, 'output', V('green'), 'server: the booking is over');
  add(c.slots[1].fcpu, OUT_GREEN, 'output', V('P'), 'depot station 2: send a train to provider');
  add(c.slots[4].fcpu, OUT_GREEN, 'output', V('P'), 'depot station 5: send a train to provider');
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
  start(V('grey'), '=', 1, 10, 10, 'one tick of grey: a new round, from the server’s main fCPU');
  start(I('wood'), '=', 10, 14, 17, 'then, four ticks long, the dictionary: how many of an item fit in a stack (wood: 10)');
  start(V('1'), '=', 1, 18, 21, 'then the list of channels the requesters may use: signals 1 to 6');

  const bids = bus(lesson('Each requester bids for a channel at random', 50));
  bids(V('pink'), '=', 1, 28, 28, 'pink: bid now');
  bids(V('2'), '=', 1, 29, 33, 'three requesters, three different channels (2, 5 and 6): every value is 1, nobody collided…');
  bids(V('5'), '=', 1, 29, 33, '…so they may speak');
  bids(V('6'), '=', 1, 29, 33, 'on a collision a channel would carry 2, and the two would try again with the others');

  const requests = bus(lesson('All the requests, at once', 150));
  requests(V('yellow'), '=', 1, 36, 36, 'yellow: speak now');
  requests(V('2'), '=', 1004001005, 46, 46, 'each requester puts a number on its own channel: wagons 004, locomotives 001, goods 005 (wood’s place in the dictionary)');
  requests(V('yellow'), '=', 1, 132, 132, 'yellow again, for the second half');
  requests(V('2'), '=', 2000003001, 133, 133, 'requester 3 asks for 1 thousand (the second number: its station, 003, and the thousands, 001)');
  requests(V('6'), '=', 2000002002, 133, 133, 'requester 2 asks for 2 thousand');

  const providers = bus(lesson('Providers bid for a request; two for the same one collide', 260));
  providers(V('cyan'), '=', 1, 170, 170, 'cyan: providers, bid now');
  providers(V('6'), '=', 2, 189, 193, 'both providers picked the request on channel 6: a 2 on the wire, a collision');
  providers(V('cyan'), '=', 1, 221, 221, 'again, after one of them dropped…');
  providers(V('2'), '=', 1, 223, 227, '…they have one request each (channels 2 and 5)');
  providers(V('5'), '=', 1, 223, 227, 'and no collision: the orders are booked');

  const booked = bus(lesson('The booking: trains per channel', 260));
  booked(V('green'), '=', 1, 243, 243, 'green: the booking is over, the providers tell the depot');
  booked(V('2'), '=', 2, 244, 244, 'two trains on channel 2…');
  booked(V('5'), '=', 2, 244, 244, '…and two on channel 5');
  booked(V('2'), '=', 8, 245, 245, 'then who delivers: provider 8 on channel 2…');
  booked(V('5'), '=', 7, 245, 245, '…provider 7 on channel 5');

  const go = lesson('The depot stations send the trains, one by one', 940);
  go(c.slots[1].fcpu, OUT_GREEN, 'output', V('P'), '=', 8, 251, 254, 'station 2 (the one that listens to channel 2) asks for a train to provider 8; the train standing at its stop leaves');
  go(c.slots[1].fcpu, OUT_GREEN, 'output', V('P'), '=', 8, 258, 543, 'and asks again for the second train, which has to come back first');
  go(c.slots[4].fcpu, OUT_GREEN, 'output', V('P'), '=', 7, 251, 254, 'station 5 does the same for provider 7');
  go(c.depot, OUT_GREEN, 'output', V('white'), '=', 1, 919, 919, 'when every train has left the depot sends white: the next round begins');

  const again = bus(lesson('The next round: a collision between requesters', 1000));
  again(V('grey'), '=', 1, 928, 928, 'grey: the second round');
  again(V('pink'), '=', 1, 946, 946, 'pink: bid for a channel');
  again(V('3'), '=', 2, 947, 951, 'two requesters picked channel 3: a 2 on the wire…');
  again(V('pink'), '=', 1, 971, 971, '…so the server asks for bids again');
  return cases;
}

/** Builds the showcase into an empty world and returns the probes to show. */
export function ctcsBoard(world: SimulationWorld): Probe[] {
  ensureFcpu();
  const c = buildCtcs(world);
  world.bench = { cases: lessons(c), activeCaseId: null, live: true };
  return probes(c);
}
