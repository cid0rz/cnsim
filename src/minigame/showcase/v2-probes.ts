/**
 * The probes version 2 opens with, in the order an order goes through the system, so that one can be
 * followed from the switch to the goods arriving.
 */
import { BaseEntity } from '../../core/entities/base-entity.js';
import { SignalID } from '../../core/types/signal.js';
import { I, V } from '../builder.js';
import type { Cts } from './cts.js';
import type { Ctcs } from './ctcs.js';

export type Add = (entity: BaseEntity, signal: SignalID, name: string, pin?: 'in' | 'out') => void;

export function ctsStory(c: Cts, named: (start: string) => BaseEntity, add: Add, settings: { providers: Record<number, { item: string }>; requesters: Record<number, { item: string }> }) {
  const depot = c.stations[1];
  const requesters = Object.keys(settings.requesters).map(Number);
  const providers = Object.keys(settings.providers).map(Number);
  for (const n of requesters) add(named(`Requester ${n}: may it ask`), I(settings.requesters[n].item), `1 · requester ${n} wants ${settings.requesters[n].item}`);
  add(depot.main, V('grey'), '2 · depot asks requester no.');
  add(depot.main, V('yellow'), '3 · depot asks provider no.');
  add(depot.main, V('Z'), '4 · trains booked');
  add(depot.aux, V('P'), '5 · send trains to provider no.');
  add(depot.aux, V('info'), '5 · depot slot being offered');
  for (const n of providers) add(c.stations[n].stop, V('T'), `6 · provider ${n}: train here (its number)`, 'in');
  for (const n of providers) add(c.stations[n].aux, V('R'), `7 · provider ${n}: loaded, go to requester`);
  for (const n of requesters) add(c.stations[n].stop, V('T'), `8 · requester ${n}: train here`, 'in');
  for (const n of requesters) add(c.stations[n].aux, V('D'), `8 · requester ${n}: expecting trains (D)`);
}

export function ctcsStory(c: Ctcs, named: (start: string) => BaseEntity, add: Add, settings: { providers: Record<number, { item: string }>; requesters: Record<number, { item: string }> }) {
  const requesters = Object.keys(settings.requesters).map(Number);
  const providers = Object.keys(settings.providers).map(Number);
  for (const n of requesters) add(named(`Requester ${n}: what it asks for`), I(settings.requesters[n].item), `1 · requester ${n} asks: ${settings.requesters[n].item}`);
  add(c.main, V('grey'), '2 · server: a new round');
  add(c.key, V('pink'), '3 · requesters, bid for a channel');
  add(c.key, V('yellow'), '4 · send the requests');
  add(c.key, V('cyan'), '5 · providers, bid');
  add(c.key, V('green'), '6 · the booking is over');
  for (const n of providers) add(named(`Provider ${n}: trains on the way`), V('N'), `7 · provider ${n}: trains booked (N)`);
  for (const n of providers) add(named(`Provider ${n}: requester (R)\n`), V('R'), `7 · provider ${n}: for requester (R)`);
  for (const n of providers) add(named(`Provider ${n}: load of a train (Q)\n`), V('Q'), `7 · provider ${n}: items per train (Q)`);
  c.slots.forEach((s, k) => add(s.fcpu, V('P'), `8 · depot station ${k + 1}: send a train to provider`));
  for (const n of providers) add(named(`Provider ${n}: load\n`), V('H'), `9 · provider ${n}: loading (H)`);
  for (const n of requesters) add(c.requesterStops[n], V('T'), `10 · requester ${n}: train here`, 'in');
  for (const n of requesters) add(named(`Requester ${n}: trains on the way`), V('N'), `10 · requester ${n}: trains still to come`);
}
