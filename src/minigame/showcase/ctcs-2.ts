/**
 * CTCS showcase, version 2: the same system and programs as ctcs.ts, with three goods, the servers
 * in a control room by the depot, three switches (once, continuously, reset), robots that return
 * the goods, roboports, radar and big electric poles.
 */
import type { SimulationWorld } from '../../core/engine/simulation-world.js';
import { V } from '../builder.js';
import { Yard, input, output, io, when, and, math } from './yard.js';
import { buildCtcs, Ctcs, CtcsDesign, PROGRAMS_RUN, SETTINGS_CTCS } from './ctcs.js';
import { ControlRoom, ENABLE, coverWithRobots, drainRow, refill } from './v2.js';

export const SETTINGS_CTCS2 = {
  providers: { 7: { item: 'wood', stock: 6000 }, 8: { item: 'iron-plate', stock: 4000 }, 9: { item: 'copper-plate', stock: 4000 } },
  /** Small orders, so that loading and unloading take seconds. */
  requesters: { 1: { item: 'wood', want: 400 }, 2: { item: 'iron-plate', want: 400 }, 3: { item: 'copper-plate', want: 400 } },
  /** The plates are given a stack of 10, as wood has, so that a few thousand make whole trains. */
  dictionary: { ...SETTINGS_CTCS.dictionary, 'iron-plate': 10, 'copper-plate': 10 },
  seed: 15,
  numbers: { wood: 1, 'iron-plate': 2, 'copper-plate': 3 },
  /** Where the control room starts: inside the loop, beside the depot. */
  room: { x: 52, y: 92 }
};

/** A requester looks at its stock this often (the author's program waits a minute: too long after a switch). */
const LOOK_EVERY = 'slp 300';

/** A change version 2 makes to a program, on top of those of the first version. */
const change = (program: string, from: string, to: string) => {
  if (!program.includes(from)) throw new Error(`the program has no ${JSON.stringify(from)}`);
  return program.replace(from, to);
};

/**
 * Orders are counted in hundreds rather than thousands, so that a train can be a small one; a
 * provider whose stock is exactly what is asked serves it; and an order of less than a wagon still
 * books a train (the published program rounds the wagons down, to no train at all).
 */
export const PROGRAMS_V2 = {
  ...PROGRAMS_RUN,
  REQUESTER: change(change(change(PROGRAMS_RUN.REQUESTER, 'slp 3600', LOOK_EVERY), 'bge r6 1000 :make_req', 'bge r6 100 :make_req'), 'div r6 1000', 'div r6 100'),
  PROVIDER: change(change(change(change(PROGRAMS_RUN.PROVIDER, 'xmul mem3 1000', 'xmul mem3 100'), 'mul r2 1000\n', 'mul r2 100\n'), 'xclt mem3 mem3 r8', 'xcle mem3 mem3 r8'), 'floor r1\ndiv r1 r5', 'ceil r1\ndiv r1 r5')
};

export function buildCtcs2(world: SimulationWorld, seed = SETTINGS_CTCS2.seed, settings = SETTINGS_CTCS2): Ctcs {
  const room = new ControlRoom();
  const at = settings.room;
  const design: CtcsDesign = {
    providers: settings.providers,
    requesters: settings.requesters,
    dictionary: settings.dictionary,
    seed: settings.seed,
    numbers: settings.numbers,
    servers: at,
    longRange: true,
    provider: ({ chests, item, n }) => {
      const total = settings.providers[n as keyof typeof settings.providers].stock;
      chests.forEach((c) => refill(c, item, Math.floor(total / chests.length)));
    },
    requester: ({ yard, id, chests, ask }) => {
      const row = drainRow(yard, id, chests.length, (w) => -10.5 - 7 * w);
      room.bus.push(...row.inserters.map(io));
      // the switches' E opens what the requester asks for
      ask.params.conditions.push(and(when('red', ENABLE, '>', 0)));
      const gate = yard.arithmetic({ x: -38.5 + 3 * 10, y: -6 }, 0, `${id}: may it ask?\nE from the control wire, handed to the decider that says what is missing.`, math(ENABLE, '+', 0, ENABLE, 'green'));
      room.bus.push(input(gate));
      const lamp = yard.lamp({ x: -38.5 + 3 * 11, y: -5.5 }, `${id}: trains on the way`, V('N'));
      return [output(gate), io(lamp)];
    },
    finish: (yard: Yard) => {
      const start = room.panel(yard, { x: at.x + 6, y: at.y + 12 });
      room.wire(yard);
      coverWithRobots(yard, yard.world.entities.values());
      return start;
    }
  };
  return buildCtcs(world, seed, PROGRAMS_V2, design);
}

