/** The showcase blueprints, as the app offers them beside its examples. */
import railDispatcher from '../../../showcases/rail-dispatcher/blueprint.txt?raw';
import railDispatcher2 from '../../../showcases/rail-dispatcher-2/demo.txt?raw';
import type { SimulationWorld } from '../../core/engine/simulation-world.js';
import type { Probe } from '../../core/probes.js';
import { lessonBoard } from './rail-dispatcher-2-board.js';
import { ctsBoard } from './cts-board.js';
import { ctcsBoard } from './ctcs-board.js';
import { cts2Board, ctcs2Board } from './v2-board.js';

export interface Showcase {
  id: string;
  title: string;
  /** An earlier version, kept at the bottom of the menu. */
  archive?: boolean;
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
    id: 'cts-2',
    title: 'CTS 2: the polling train system (fCPU)',
    description:
      'The CTS of cid0rz, where the depot polls each station in turn, with the same control room, switches, goods and robots as the CTCS 2, to compare the two. Needs the fCPU mod for the real thing.',
    build: cts2Board
  },
  {
    id: 'ctcs-2',
    title: 'CTCS 2: the concurrent train system (fCPU)',
    description:
      'Start with the CTS 2. The CTCS of cid0rz with a control room by the depot and three switches: run once fills every requester, run continuously has robots take the goods back to the providers so it goes round for ever, reset returns to the starting point. Wood, iron and copper; roboports, radar and big electric poles. Needs the fCPU mod for the real thing.',
    build: ctcs2Board
  },
  {
    id: 'rail-dispatcher',
    archive: true,
    title: 'Rail dispatcher 1.0 (with trains)',
    description:
      'Depots, providers and requesters polled over radar: a dispatcher matches them and sends four-wagon trains to load, deliver and come home. Run it at a high speed and watch the Trains tab. About 740 entities.',
    blueprint: railDispatcher.trim()
  },
  {
    id: 'cts',
    archive: true,
    title: 'CTS 1 by cid0rz (fCPU, with trains)',
    description:
      'A depot polls requesters and providers, books the order and sends the trains one by one, all in fCPU assembly. The author’s own programs run as published; Smarter Trains’ smart stops are replaced by vanilla stops and Factorio 2.0 interrupts. Stands on the rail dispatcher’s loop of track, so that it can be built in the game (showcases/cts/demo.txt). Needs the fCPU mod for the real thing; a stand-in lets the board run without it. Five stations, three trains, five lessons.',
    build: ctsBoard
  },
  {
    id: 'ctcs',
    archive: true,
    title: 'CTCS 1 by cid0rz (fCPU, with trains)',
    description:
      'The sequel to the CTS: no one is polled in turn. Requesters pick a channel at random, collisions are settled by trying again, all the requests go out at once, providers bid for them and the depot sends the trains from the station that listens to the order’s channel. Goods make the whole trip: loaded from the providers’ chests, delivered into the requesters’. The author’s programs, in fCPU assembly, with a few lines changed or added. Stands on the rail dispatcher’s loop of track, so that it can be built in the game (showcases/ctcs/demo.txt). Needs the fCPU mod for the real thing; a stand-in lets the board run without it. Eight stations and four trains, with seven lessons.',
    build: ctcsBoard
  }
];
