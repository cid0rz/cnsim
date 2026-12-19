/**
 * What version 2 of the fCPU showcases adds around a train system: a control room by the depot with
 * three switches, robots that bring the delivered goods back to the providers, roboports and radar
 * over the whole railway, and long wires on big electric poles.
 *
 * The switches drive two signals on one control wire: E lets the requesters ask for goods, D sends
 * what they received back through the logistic network.
 */
import { BaseEntity, Direction } from '../../core/entities/base-entity.js';
import { GenericEntity } from '../../core/entities/passive.js';
import { StorageChest } from '../../core/entities/storage-chest.js';
import { SignalID } from '../../core/types/signal.js';
import { I, V } from '../builder.js';
import { Yard, input, output, io, when, and, or, one, math } from './yard.js';
import type { Point } from './rail-layout.js';

export const CONTROL_LANDMARK = 'Control panel';
/** The signals of the control wire. */
export const ENABLE = V('E');
export const DRAIN = V('D');
export const SWITCHES = { once: 'Run once', cycle: 'Run continuously', reset: 'Reset' } as const;

type End = ReturnType<typeof io>;

export class ControlRoom {
  /** Everything on the control wire (green): the stations add theirs before `panel` is built. */
  readonly bus: End[] = [];

  /** A sign that names a part of the board, seen on the map. */
  private title(yard: Yard, p: Point, text: string, icon: SignalID) {
    yard.sign(p, text, icon);
  }

  /**
   * The panel, with its corner at `at`. Returns the ends whose white pulse boots the system: one
   * pulse, the first time either run switch goes on.
   */
  panel(yard: Yard, at: Point): End[] {
    const p = (col: number, row: number): Point => ({ x: at.x + 3 * col + 0.5, y: at.y + 3 * row });
    const c = (col: number, row: number): Point => ({ x: at.x + 3 * col + 0.5, y: at.y + 3 * row + 0.5 });
    const toggle = (col: number, name: string, signal: SignalID, what: string) => {
      const sw = yard.constant(c(col, 0), `${name}\nSwitch. ${what}`, [[signal, 1]]);
      sw.enabled = false;
      const lamp = yard.lamp(c(col, 1), `${name}: on`, signal);
      this.title(yard, c(col, -1), name, signal);
      return { sw, lamp };
    };
    yard.sign(c(-2, 0), `${CONTROL_LANDMARK}\nTurn on one of the three switches.`, V('info'));
    const marker = yard.constant(c(-2, 1), `${CONTROL_LANDMARK}\nTurn on one switch on the right. Run once: every requester is filled once. Run continuously: robots take the goods back to the providers, and it goes round for ever. Reset: nothing more is asked for, and the goods go back.`, []);
    void marker;
    const once = toggle(0, SWITCHES.once, V('O'), 'Fills every requester once: what it wants, from the providers’ stock.');
    const cycle = toggle(1, SWITCHES.cycle, V('C'), 'The goods delivered are flown back to the providers by robots, so it never runs out of work.');
    const reset = toggle(2, SWITCHES.reset, V('R'), 'Stops asking and returns the delivered goods to the providers: the starting point. Turn the other two off.');

    const enable = yard.decider(p(3, 0), 0, 'Control: may the requesters ask? (E)\nWhile a run switch is on and Reset is off.', [when('green', V('O'), '>', 0), and(when('green', V('R'), '=', 0)), or(when('green', V('C'), '>', 0)), and(when('green', V('R'), '=', 0))], [one(ENABLE)]);
    const drain = yard.decider(p(4, 0), 0, 'Control: send the goods back? (D)\nWhile running continuously or resetting.', [when('green', V('C'), '>', 0), or(when('green', V('R'), '>', 0))], [one(DRAIN)]);
    const latch = yard.decider(p(5, 0), 0, 'Control: booted\nRemembers that a run switch has been on: the start pulse is given once only.', [when('green', V('O'), '>', 0), or(when('green', V('C'), '>', 0)), or(when('red', V('B'), '>', 0))], [one(V('B'))]);
    const delay = yard.arithmetic(p(6, 0), 0, 'Control: booted, one tick later', math(V('B'), '*', 1, V('B'), 'red'));
    const pulse = yard.decider(p(7, 0), 0, 'Control: start pulse\nOne tick of white on the restart wire: the halted fCPUs begin.', [when('red', V('B'), '>', 0), and(when('green', V('B'), '=', 0))], [one(V('white'))]);

    yard.net('green', io(once.sw), io(once.lamp), input(enable), input(drain), input(latch), io(cycle.sw), io(cycle.lamp), io(reset.sw), io(reset.lamp));
    yard.net('red', output(latch), input(latch), input(delay), input(pulse));
    yard.net('green', output(delay), input(pulse));
    this.bus.push(output(enable), output(drain));
    return [output(pulse)];
  }

  /** Joins the control wire: after everything that listens to it has been added. */
  wire(yard: Yard) {
    yard.net('green', ...this.bus);
  }
}

/** Robots take what a requester received back to the providers: an inserter and an active provider chest behind every chest. */
export function drainRow(yard: Yard, id: string, wagons: number, chestAt: (wagon: number) => number): { inserters: GenericEntity[]; chests: StorageChest[] } {
  const inserters: GenericEntity[] = [];
  const chests: StorageChest[] = [];
  for (let w = 0; w < wagons; w++) {
    const a = chestAt(w);
    inserters.push(
      yard.generic('stack-inserter', { x: a, y: -3.5 }, 8 as Direction, `${id}: send back ${w + 1}\nWorks while D: empties the chest into the robots' one.`, (g) => {
        g.useCondition = true;
        g.condition = { first_signal: DRAIN, comparator: '>', constant: 0 };
      })
    );
    chests.push(yard.chest({ x: a, y: -4.5 }, `${id}: return chest ${w + 1}`, 'active-provider-chest'));
  }
  return { inserters, chests };
}

/** Turns a station chest into one the robots keep filled up to what it starts with. */
export function refill(chest: StorageChest, item: string, count: number) {
  chest.name = 'requester-chest';
  // fast robots, as the game saves have them: a second, not the simulator's usual ten
  chest.deliveryTicks = 60;
  chest.addRequest(I(item), count);
}

/** Tiles between roboports: their supply areas (50 wide) must touch. */
const PORT_SPACING = 48;
/** A radar keeps 7 chunks square in view. */
const RADAR_SPACING = 200;

/** Roboports over the whole board (so one network), radar over all of it, and spares for the construction robots. */
export function coverWithRobots(yard: Yard, entities: Iterable<BaseEntity>) {
  const all = [...entities];
  const xs = all.map((e) => e.position.x);
  const ys = all.map((e) => e.position.y);
  const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  const free = (p: Point, size: number) => {
    for (let dx = 0; dx < size; dx++) for (let dy = 0; dy < size; dy++) if (yard.occupied({ x: Math.floor(p.x - size / 2) + dx, y: Math.floor(p.y - size / 2) + dy })) return false;
    return true;
  };
  const near = (p: Point, size: number): Point => {
    for (let r = 0; r <= 20; r++)
      for (let dx = -r; dx <= r; dx++)
        for (let dy = -r; dy <= r; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const q = { x: Math.round(p.x) + dx + (size % 2) / 2, y: Math.round(p.y) + dy + (size % 2) / 2 };
          if (free(q, size)) return q;
        }
    throw new Error(`no room near ${p.x},${p.y}`);
  };
  const grid = (lo: number, hi: number, step: number) => {
    const n = Math.max(1, Math.ceil((hi - lo) / step));
    return Array.from({ length: n }, (_, i) => lo + ((i + 0.5) * (hi - lo)) / n);
  };
  let k = 0;
  for (const y of grid(box.y0 - 2, box.y1 + 2, PORT_SPACING))
    for (const x of grid(box.x0 - 2, box.x1 + 2, PORT_SPACING)) yard.generic('roboport', near({ x, y }, 4), 0, `Roboport ${++k}`, () => {});
  for (const y of grid(box.y0, box.y1, RADAR_SPACING))
    for (const x of grid(box.x0, box.x1, RADAR_SPACING)) yard.radar(near({ x: x + 6, y: y + 6 }, 3), 'Radar\nKeeps the whole railway in view.');
  const spares = near({ x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 }, 1);
  yard.chest(spares, 'Spare parts\nPut combinators, poles and fCPUs here: construction robots rebuild from it what is broken or newly planned.', 'storage-chest');
}
