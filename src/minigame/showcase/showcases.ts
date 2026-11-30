/** The showcase blueprints, as the app offers them beside its examples. */
import railDispatcher from '../../../showcases/rail-dispatcher/blueprint.txt?raw';
import railDispatcher2 from '../../../showcases/rail-dispatcher-2/demo.txt?raw';
import type { SimulationWorld } from '../../core/engine/simulation-world.js';
import type { Probe } from '../../core/probes.js';
import { lessonBoard } from './rail-dispatcher-2-board.js';

export interface Showcase {
  id: string;
  title: string;
  description: string;
  blueprint: string;
  /** Adds test cases to the loaded board and returns the probes to show. */
  setUp?: (world: SimulationWorld) => Probe[];
}

export const SHOWCASES: Showcase[] = [
  {
    id: 'rail-dispatcher-2',
    title: 'Rail dispatcher 2.0 (learning demo)',
    description:
      'Start here: any item, exact loads, priorities and fault lamps, laid out one step per row. Opens with named probes in the logic analyzer and seven lessons in the Test tab. Three trains; most of its 1400 entities are rail.',
    blueprint: railDispatcher2.trim(),
    setUp: lessonBoard
  },
  {
    id: 'rail-dispatcher',
    title: 'Rail dispatcher 1.0 (with trains)',
    description:
      'Depots, providers and requesters polled over radar: a dispatcher matches them and sends four-wagon trains to load, deliver and come home. Run it at a high speed and watch the Trains tab. About 740 entities.',
    blueprint: railDispatcher.trim()
  }
];
