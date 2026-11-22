import { SignalID } from '../core/types/signal.js';
import { SimulationWorld } from '../core/engine/simulation-world.js';
import { ConstantCombinator } from '../core/entities/constant-combinator.js';
import { SmallLamp } from '../core/entities/small-lamp.js';

export interface PuzzleTestStep {
  tick: number;
  inputSetup?: (world: SimulationWorld) => void;
  verify: (world: SimulationWorld) => { passed: boolean; message: string };
}

export interface PuzzleLevel {
  id: string;
  title: string;
  difficulty: 'Beginner' | 'Intermediate' | 'Advanced' | 'Expert';
  description: string;
  objective: string;
  hint: string;
  setupWorld: (world: SimulationWorld) => void;
  runValidation: (world: SimulationWorld) => Promise<{ passed: boolean; error?: string }>;
}

export const PUZZLE_LEVELS: PuzzleLevel[] = [
  {
    id: 'not-gate',
    title: 'Level 1: The Logical Inverter (NOT Gate)',
    difficulty: 'Beginner',
    description: 'In industrial factories, you often need an action to trigger when a container is EMPTY, not full.',
    objective: 'Make the Small Lamp turn ON when the Iron Chest is empty (0 Iron), and turn OFF when the Chest contains Iron (Iron > 0).',
    hint: 'Connect a wire from the chest to a Decider Combinator with condition "Iron Plate = 0", and output "Signal Red = 1" to the lamp.',
    setupWorld: (world) => {
      world.reset();
      // Add a test chest at x=2, y=4
      const chest = new ConstantCombinator(101, { x: 2, y: 4 }, 0, [
        { enabled: true, filters: [{ signal: { type: 'item', name: 'iron-plate' }, count: 0 }] }
      ]);
      chest.customName = 'Input Resource Chest';

      // Add target lamp at x=8, y=4
      const lamp = new SmallLamp(102, { x: 8, y: 4 }, 0, {
        first_signal: { type: 'virtual', name: 'signal-red' },
        comparator: '>',
        second_constant: 0
      });
      lamp.customName = 'Status Indicator Lamp';

      world.addEntity(chest);
      world.addEntity(lamp);
    },
    runValidation: async (world) => {
      const chest = world.getEntity(101) as ConstantCombinator;
      const lamp = world.getEntity(102) as SmallLamp;
      if (!chest || !lamp) return { passed: false, error: 'Required challenge entities were deleted!' };

      // Test Case A: Chest empty -> Lamp should turn ON
      chest.sections[0].filters = [];
      chest.commitOutputs();
      world.step();
      world.step();
      if (!lamp.isActive) {
        return { passed: false, error: 'Lamp failed to turn ON when chest was empty.' };
      }

      // Test Case B: Chest has 500 Iron -> Lamp should turn OFF
      chest.sections[0].filters = [{ signal: { type: 'item', name: 'iron-plate' }, count: 500 }];
      chest.commitOutputs();
      world.step();
      world.step();
      if (lamp.isActive) {
        return { passed: false, error: 'Lamp remained ON even though chest had 500 Iron Plates.' };
      }

      return { passed: true };
    }
  },
  {
    id: 'clock-60',
    title: 'Level 2: The 60-Tick Clock (1 Hz Oscillator)',
    difficulty: 'Intermediate',
    description: 'Factorio runs at 60 updates/sec. A 60-tick clock is the heartbeat for timers, sequenced production, and multiplexing.',
    objective: 'Create a clock circuit that outputs Signal "T" on the provided Power Pole (Entity #202). "T" must count up 1..60 continuously, wrapping back to 1 every 60 ticks.',
    hint: 'Use a Combinator whose output loops back to its input. A Decider combinator checking "T < 60" -> Output "T" (Input count), plus a Constant Combinator emitting T = 1.',
    setupWorld: (world) => {
      world.reset();
      const outputPole = new SmallLamp(202, { x: 8, y: 4 }, 0);
      outputPole.customName = 'Target Output (Connect Signal T here)';
      world.addEntity(outputPole);
    },
    runValidation: async (world) => {
      // Run for 120 ticks and track values on entity 202
      let prevT = 0;
      let resetsSeen = 0;
      let maxT = 0;

      for (let i = 0; i < 130; i++) {
        world.step();
        const signals = world.getSignalsOnPin(202, 1);
        const tVal = signals['virtual:signal-T'] ?? signals['virtual:signal-t'] ?? 0;

        if (tVal > maxT) maxT = tVal;
        if (prevT >= 59 && tVal <= 2) {
          resetsSeen++;
        }
        prevT = tVal;
      }

      if (maxT === 0) {
        return { passed: false, error: 'No Signal "T" detected on the target entity (pin 1).' };
      }
      if (resetsSeen < 1) {
        return { passed: false, error: `Signal T did not reset cleanly after 60 ticks. Peak reached: ${maxT}` };
      }

      return { passed: true };
    }
  },
  {
    id: 'edge-detector',
    title: 'Level 3: The 1-Tick Pulse Generator (Edge Detector)',
    difficulty: 'Advanced',
    description: 'Inserters and belt gates often need a single 1-tick pulse when a signal rises, without staying high indefinitely.',
    objective: 'When Input Signal "S" goes from 0 to 1, emit Signal "P = 1" on the target pole for EXACTLY ONE TICK, then return to 0.',
    hint: 'Exploit the 1-tick delay of combinators! Subtract a 1-tick delayed copy of S from the live wire S, or use an Arithmetic Combinator (S * -1).',
    setupWorld: (world) => {
      world.reset();
      const inputSource = new ConstantCombinator(301, { x: 2, y: 4 }, 0, [
        { enabled: true, filters: [] }
      ]);
      inputSource.customName = 'Input Trigger "S"';

      const target = new SmallLamp(302, { x: 8, y: 4 }, 0);
      target.customName = 'Target Output (Signal P)';

      world.addEntity(inputSource);
      world.addEntity(target);
    },
    runValidation: async (world) => {
      const inputSource = world.getEntity(301) as ConstantCombinator;
      if (!inputSource) return { passed: false, error: 'Input source entity was removed!' };

      // Ensure stable 0
      inputSource.sections[0].filters = [];
      inputSource.commitOutputs();
      world.step();
      world.step();

      // Trigger S = 1
      inputSource.sections[0].filters = [{ signal: { type: 'virtual', name: 'signal-S' }, count: 1 }];
      inputSource.commitOutputs();

      let pulseTicks = 0;
      for (let i = 0; i < 5; i++) {
        world.step();
        const sigs = world.getSignalsOnPin(302, 1);
        const p = sigs['virtual:signal-P'] ?? 0;
        if (p === 1) {
          pulseTicks++;
        }
      }

      if (pulseTicks === 0) {
        return { passed: false, error: 'No Signal "P = 1" was detected on target.' };
      }
      if (pulseTicks > 1) {
        return { passed: false, error: `Signal "P" stayed high for ${pulseTicks} ticks. It must last exactly 1 tick!` };
      }

      return { passed: true };
    }
  },
  {
    id: 'selector-20',
    title: 'Level 4: Space Age Selector (Find Highest Chest)',
    difficulty: 'Expert',
    description: 'In Factorio 2.0 / Space Age, the Selector Combinator can effortlessly find the largest or smallest signal in an array.',
    objective: 'Using the Factorio 2.0 Selector Combinator, output the maximum value among the 3 input chests to Signal "M".',
    hint: 'Connect the 3 chests to the input of a Selector Combinator in "select" mode, sorted descending, index 1.',
    setupWorld: (world) => {
      world.reset();
      const c1 = new ConstantCombinator(401, { x: 2, y: 2 }, 0, [
        { enabled: true, filters: [{ signal: { type: 'item', name: 'iron-plate' }, count: 320 }] }
      ]);
      c1.customName = 'Chest A (320 Iron)';

      const c2 = new ConstantCombinator(402, { x: 2, y: 4 }, 0, [
        { enabled: true, filters: [{ signal: { type: 'item', name: 'copper-plate' }, count: 850 }] }
      ]);
      c2.customName = 'Chest B (850 Copper)';

      const c3 = new ConstantCombinator(403, { x: 2, y: 6 }, 0, [
        { enabled: true, filters: [{ signal: { type: 'item', name: 'steel-plate' }, count: 190 }] }
      ]);
      c3.customName = 'Chest C (190 Steel)';

      const outLamp = new SmallLamp(404, { x: 8, y: 4 }, 0);
      outLamp.customName = 'Target (Receive Max to Signal M)';

      world.addEntity(c1);
      world.addEntity(c2);
      world.addEntity(c3);
      world.addEntity(outLamp);
    },
    runValidation: async (world) => {
      world.step();
      world.step();
      const sigs = world.getSignalsOnPin(404, 1);
      const m = sigs['virtual:signal-M'] ?? 0;

      if (m === 850) {
        return { passed: true };
      }
      return {
        passed: false,
        error: `Expected Signal "M" = 850 (highest was Copper Plate), but received M = ${m}.`
      };
    }
  }
];
