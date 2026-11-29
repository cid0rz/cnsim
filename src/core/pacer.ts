/**
 * Runs a simulation in real time at a chosen number of ticks per second, one animation frame at a
 * time. A frame never takes longer than its budget: on a board too large for the speed asked, the
 * simulation runs as fast as it can and the app stays responsive.
 */
import type { SimulationWorld, Breakpoint } from './engine/simulation-world.js';

/** Longest a frame spends simulating, in milliseconds. */
export const FRAME_BUDGET = 40;
/** Most ticks a frame catches up on after a long gap. */
const MAX_DUE = 5000;
/** How often the speed actually reached is measured, in milliseconds. */
const MEASURE_EVERY = 1000;

export interface FrameResult {
  ran: number;
  breakpoint?: Breakpoint;
}

export class Pacer {
  /** Ticks owed, fractions included. */
  private due = 0;
  private measured = { ms: 0, ran: 0, behind: false };
  /** Ticks per second reached lately while the board could not keep up; undefined while it does. */
  public reached?: number;

  constructor(private now: () => number = () => performance.now()) {}

  /** Runs what `elapsed` milliseconds at `speed` ticks per second ask for, up to the tick `until`. */
  frame(world: SimulationWorld, elapsed: number, speed: number, until = Infinity): FrameResult {
    this.due = Math.min(MAX_DUE, this.due + (Math.max(0, elapsed) / 1000) * speed);
    const wanted = Math.min(Math.floor(this.due), until - world.currentTick);
    const start = this.now();
    let ran = 0;
    let breakpoint: Breakpoint | undefined;
    while (ran < wanted && !breakpoint) {
      breakpoint = world.step().breakpoint;
      ran++;
      if (this.now() - start >= FRAME_BUDGET) break;
    }
    this.due -= ran;
    // ticks that did not fit are dropped, not saved up for later
    const behind = ran < wanted && !breakpoint;
    if (behind) this.due = 0;

    const m = this.measured;
    m.ms += Math.max(0, elapsed);
    m.ran += ran;
    m.behind ||= behind;
    if (m.ms >= MEASURE_EVERY) {
      this.reached = m.behind ? Math.round((m.ran * 1000) / m.ms) : undefined;
      this.measured = { ms: 0, ran: 0, behind: false };
    }
    return { ran, breakpoint };
  }
}
