/** The showcase blueprints, as the app offers them beside its examples. */
import railDispatcher from '../../../showcases/rail-dispatcher/blueprint.txt?raw';
import railDispatcher2 from '../../../showcases/rail-dispatcher-2/demo.txt?raw';
import type { SimulationWorld } from '../../core/engine/simulation-world.js';
import type { Probe } from '../../core/probes.js';
import { lessonBoard } from './rail-dispatcher-2-board.js';
import { ctsBoard } from './cts-board.js';
import { ctcsBoard } from './ctcs-board.js';

export interface Showcase {
  id: string;
  title: string;
  description: string;
  /** The board as a blueprint string; or built in code by `build`. */
  blueprint?: string;
  /** Adds test cases to the loaded board and returns the probes to show. */
  setUp?: (world: SimulationWorld) => Probe[];
  /** Builds the board into the (empty) world, adds its test cases and returns the probes to show. */
  build?: (world: SimulationWorld) => Probe[];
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
    id: 'cts',
    title: 'CTS train system by cid0rz (fCPU, with trains)',
    description:
      'A depot polls requesters and providers, books the order and sends the trains one by one, all in fCPU assembly. The author’s own programs run as published; Smarter Trains’ smart stops are replaced by vanilla stops and Factorio 2.0 interrupts. Stands on the rail dispatcher’s loop of track, so that it can be built in the game (showcases/cts/demo.txt). Needs the fCPU mod for the real thing; a stand-in lets the board run without it. Five stations, three trains, five lessons.',
    build: ctsBoard
  },
  {
    id: 'ctcs',
    title: 'CTCS concurrent train system by cid0rz (fCPU, with trains)',
    description:
      'The sequel to the CTS: no one is polled in turn. Requesters pick a channel at random, collisions are settled by trying again, all the requests go out at once, providers bid for them and the depot sends the trains from the station that listens to the order’s channel. The author’s programs, in fCPU assembly, with four timing lines changed. Stands on the rail dispatcher’s loop of track, so that it can be built in the game (showcases/ctcs/demo.txt). Needs the fCPU mod for the real thing; a stand-in lets the board run without it. Eight stations and four trains, with seven lessons.',
    build: ctcsBoard
  },
  {
    id: 'rail-dispatcher',
    title: 'Rail dispatcher 1.0 (with trains)',
    description:
      'Depots, providers and requesters polled over radar: a dispatcher matches them and sends four-wagon trains to load, deliver and come home. Run it at a high speed and watch the Trains tab. About 740 entities.',
    blueprint: railDispatcher.trim()
  }
];
