/**
 * CTS showcase, version 2: the same system and programs as cts.ts, with three goods, the depot's
 * fCPUs in a control room beside it, three switches (once, continuously, reset), robots that return
 * the goods, roboports, radar and big electric poles.
 */
import type { SimulationWorld } from '../../core/engine/simulation-world.js';
import { I } from '../builder.js';
import { input, output, io, when, copy } from './yard.js';
import { buildCts, Cts, CtsDesign, PROGRAMS_RUN, SETTINGS_CTS } from './cts.js';
import { ControlRoom, ENABLE, coverWithRobots, drainRow, refill } from './v2.js';

export const SETTINGS_CTS2 = {
  ...SETTINGS_CTS,
  providers: { 4: { item: 'wood', stock: 6000 }, 5: { item: 'iron-plate', stock: 4000 }, 6: { item: 'copper-plate', stock: 4000 } },
  /** Small orders, so that loading and unloading take seconds. */
  requesters: { 2: { item: 'wood', want: 400 }, 3: { item: 'iron-plate', want: 400 }, 7: { item: 'copper-plate', want: 400 } },
  /** Where the control room starts: inside the loop, beside the depot. */
  room: { x: 52, y: 92 }
};

export function buildCts2(world: SimulationWorld, settings = SETTINGS_CTS2): Cts {
  const room = new ControlRoom();
  const at = settings.room;
  const design: CtsDesign = {
    providers: settings.providers,
    requesters: settings.requesters,
    slots: settings.slots,
    servers: at,
    longRange: true,
    oneTrainPerProvider: true,
    // a requester looks at its stock every five seconds rather than every minute, to answer a switch
    // (and books from 100 items on, where the published program waits for 1000)
    requesterProgram: PROGRAMS_RUN.REQUESTER.replace('slp 3600', 'slp 300').replace('bge r2 1000', 'bge r2 100'),
    provider: ({ n, item, chests }) => {
      const total = settings.providers[n as keyof typeof settings.providers].stock;
      chests.forEach((c) => refill(c, item, Math.floor(total / chests.length)));
    },
    requester: ({ yard, id, item, want, chests }) => {
      const row = drainRow(yard, id, chests.length, (w) => -10.5 - 7 * w);
      room.bus.push(...row.inserters.map(io));
      const wanted = yard.constant({ x: -38.5 + 3 * 9, y: -6.5 }, `${id}: what it wants\nHow much ${item} it wants to keep in its chests. Edit me.`, [[I(item), want]]);
      const gate = yard.decider({ x: -38.5 + 3 * 10, y: -6 }, 0, `${id}: may it ask?\nWhat it wants is said only while the control wire has E.`, [when('green', ENABLE, '>', 0)], [copy(I(item), 'red')]);
      yard.net('red', io(wanted), input(gate));
      room.bus.push(input(gate));
      return output(gate);
    },
    finish: (yard) => {
      const start = room.panel(yard, { x: at.x + 6, y: at.y + 12 });
      room.wire(yard);
      coverWithRobots(yard, yard.world.entities.values());
      return start;
    }
  };
  return buildCts(world, design);
}
