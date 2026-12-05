import type { SimulationWorld } from './simulation-world.js';
import type { TestCase } from './test-bench.js';

/** Changes what some fixtures hold as the run goes, as a challenge's own test program does. */
export interface Drive {
  /** The entities it sets. Their history is what they put out at the time, not their settings now. */
  ids: number[];
  /** Sets them as the run has them when it steps from `tick`; `reached` is false for the board shown at `tick`. */
  apply(world: SimulationWorld, tick: number, reached: boolean): void;
  /** Gives them back their own settings. */
  restore(world: SimulationWorld): void;
}

/**
 * A run shown on the board for a while, such as a challenge's test: its stimuli take the place of
 * the test bench's, and it may set the fixtures. Never saved with the board.
 */
export interface Script {
  testCase?: TestCase;
  drive?: Drive;
}
