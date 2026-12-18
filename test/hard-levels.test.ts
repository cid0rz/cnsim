import { describe, expect, it } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { PUZZLE_LEVELS, setupLevel, runLevelTest, measureLevel } from '../src/minigame/puzzle-definitions.js';
import { HARD_LEVELS } from '../src/minigame/hard-levels.js';
import { SOLUTIONS } from '../src/minigame/solutions.js';
import { Builder } from '../src/minigame/builder.js';

describe('the harder challenges', () => {
  for (const level of HARD_LEVELS) {
    it(`${level.title}: the reference solution passes, and an empty board does not`, () => {
      const empty = new SimulationWorld();
      setupLevel(empty, level);
      expect(runLevelTest(empty, level).passed).toBe(false);

      const w = new SimulationWorld();
      setupLevel(w, level);
      SOLUTIONS[level.id](new Builder(w));
      w.resetSimulation();
      const report = runLevelTest(w, level);
      expect(report.log.filter((l) => !l.ok).map((l) => l.text)).toEqual([]);
      expect(report.passed).toBe(true);
      const stats = measureLevel(w, level, report);
      expect(stats.robust).toMatchObject({ passed: true });
    });
  }

  it('are listed after the built-in ones, once each', () => {
    const ids = PUZZLE_LEVELS.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const level of HARD_LEVELS) expect(ids).toContain(level.id);
  });
});
