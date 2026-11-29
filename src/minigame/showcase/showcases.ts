/** The showcase blueprints, as the app offers them beside its examples. */
import railDispatcher from '../../../showcases/rail-dispatcher/blueprint.txt?raw';

export interface Showcase {
  id: string;
  title: string;
  description: string;
  blueprint: string;
}

export const SHOWCASES: Showcase[] = [
  {
    id: 'rail-dispatcher',
    title: 'Rail dispatcher (with trains)',
    description:
      'Depots, providers and requesters polled over radar: a dispatcher matches them and sends four-wagon trains to load, deliver and come home. Run it at a high speed and watch the Trains tab. About 740 entities.',
    blueprint: railDispatcher.trim()
  }
];
