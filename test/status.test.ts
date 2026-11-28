import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { Builder, V } from '../src/minigame/builder.js';
import { PUZZLE_LEVELS, setupLevel } from '../src/minigame/puzzle-definitions.js';
import { openBoard, packBoard } from '../src/core/board.js';
import { probeRows, sampleRow } from '../src/debugger/probe-rows.js';
import { Recording } from '../src/debugger/recorder.js';
import type { Probe } from '../src/core/probes.js';

/** A constant feeding a lamp (A > 0), an inserter (A > 5), a train stop (limit A) and a panel. */
function setup() {
  const w = new SimulationWorld();
  const b = new Builder(w);
  const source = b.constant(0, 0, []);
  const lamp = b.lamp(2, 0, { first_signal: V('A'), comparator: '>', constant: 0 });
  const inserter = b.generic(3, 0, 'inserter', {
    setup: (g) => {
      g.useCondition = true;
      g.condition = { first_signal: V('A'), comparator: '>', constant: 5 };
    }
  });
  const stop = b.generic(4, 0, 'train-stop', {
    setup: (g) => {
      g.controlFlags.trains_limit_signal = true;
      g.controlSignals.trains_limit_signal = V('A');
    }
  });
  const panel = b.display(7, 0);
  panel.messages = [
    { text: 'low', condition: { first_signal: V('A'), comparator: '<', constant: 5 } },
    { text: 'high', condition: { first_signal: V('A'), comparator: '≥', constant: 5 } }
  ];
  b.wire('red', source, lamp).wire('red', lamp, inserter).wire('red', inserter, stop).wire('red', stop, panel);
  w.resetSimulation();
  /** Sets A and runs until the sinks have reacted. */
  const set = (count: number) => {
    source.sections[0].filters = count ? [{ signal: V('A'), count }] : [];
    w.touch();
    w.run(2);
  };
  const status = (entityId: number, key: string, id = `${entityId}.${key}`): Probe => ({ id, entityId, connectorId: 0, mode: 'status', status: key, color: '#fff' });
  return { w, source, lamp, inserter, stop, panel, set, status };
}

describe('status of circuit-driven entities', () => {
  it('names the states each entity takes from the network', () => {
    const { lamp, inserter, stop, panel, source } = setup();
    expect(lamp.statusAspects()).toEqual([{ key: 'lit', label: 'Lamp', digital: true }]);
    expect(inserter.statusAspects()).toEqual([{ key: 'enabled', label: 'Enabled', digital: true }]);
    expect(stop.statusAspects()).toEqual([{ key: 'trains_limit_signal', label: 'Train limit' }]);
    expect(panel.statusAspects()).toEqual([{ key: 'message', label: 'Shown message' }]);
    expect(source.statusAspects()).toEqual([]);
    inserter.useCondition = false;
    expect(inserter.statusAspects()).toEqual([]);
  });

  it('is offered by every lamp, panel and conditional machine fixed in a challenge', () => {
    let fixtures = 0;
    for (const level of PUZZLE_LEVELS) {
      const w = new SimulationWorld();
      setupLevel(w, level);
      for (const e of w.entities.values()) {
        if (!e.locked || !['lamp', 'display', 'generic'].includes(e.kind)) continue;
        fixtures++;
        expect(e.statusAspects(), `${level.id}: ${e.name}`).not.toEqual([]);
      }
    }
    expect(fixtures).toBeGreaterThan(0);
  });

  it('is read tick by tick from the history, and survives a step back', () => {
    const { w, lamp, inserter, stop, panel, set, status } = setup();
    set(0);
    set(3);
    set(9);
    const read = (p: Probe) => {
      const [row] = probeRows(w, [p], w.getHistory());
      return w.getHistory().map((s) => sampleRow(w, row, s));
    };
    expect(read(status(lamp.id, 'lit')).slice(-5)).toEqual([0, 1, 1, 1, 1]);
    expect(read(status(inserter.id, 'enabled')).slice(-3)).toEqual([0, 1, 1]);
    expect(read(status(stop.id, 'trains_limit_signal')).slice(-5)).toEqual([0, 3, 3, 9, 9]);
    const message = () => w.getHistory().map((s) => w.sampleStatus(s, panel.id, 'message')!.text);
    expect(message().slice(-4)).toEqual(['low', 'low', 'high', 'high']);
    w.stepBackward();
    w.stepBackward();
    expect(inserter.currentStatus('enabled')).toEqual({ value: 0, text: 'no' });
    expect(panel.currentStatus('message')).toEqual({ value: 1, text: 'low' });
  });

  it('gives a lamp that shows colours the name and the colour', () => {
    const { w, lamp, source } = setup();
    lamp.useColors = true;
    source.sections[0].filters = [
      { signal: V('A'), count: 1 },
      { signal: V('green'), count: 1 }
    ];
    w.touch();
    w.run(2);
    expect(lamp.currentStatus('lit')).toEqual({ value: 1, text: 'green', color: '#34d399' });
  });

  it('can pause the simulation', () => {
    const { w, lamp, inserter, source } = setup();
    w.breakpoints = [{ id: 'b', entityId: inserter.id, connectorId: 0, mode: 'status', status: 'enabled', comparator: '=', value: 1, enabled: true }];
    expect(w.run(5).breakpoint).toBeUndefined();
    source.sections[0].filters = [{ signal: V('A'), count: 9 }];
    w.touch();
    const hit = w.run(5).breakpoint!;
    expect(hit.id).toBe('b');
    expect(w.currentTick).toBe(6);
    expect(w.describeBreakpoint(hit)).toBe(`Enabled of #${inserter.id} = 1`);
    expect(lamp.currentStatus('nothing')).toBeUndefined();
  });

  it('follows the game in the live view', () => {
    const { w, inserter } = setup();
    for (const [tick, disabled] of [[100, true], [101, false]] as const) {
      w.applyLiveFrame({ tick, entities: [{ id: inserter.id, connectors: new Map(), disabled }] });
    }
    expect(w.getHistory().map((s) => w.sampleStatus(s, inserter.id, 'enabled')!.value)).toEqual([0, 1]);
  });

  it('is saved with the board', () => {
    const { w, lamp, status } = setup();
    const probes = [status(lamp.id, 'lit')];
    const copy = new SimulationWorld();
    expect(openBoard(copy, packBoard(w, { probes })).probes).toEqual(probes);
    const broken = packBoard(w, { probes: [{ ...probes[0], status: undefined }] });
    expect(openBoard(copy, broken).probes).toEqual([]);
  });

  it('is recorded as a number, and as words for messages and colours', () => {
    const { w, lamp, panel, set, status } = setup();
    lamp.useColors = true;
    const probes = [status(lamp.id, 'lit'), status(panel.id, 'message')];
    const recording = new Recording();
    set(0);
    w.onSample = (s) => recording.add(w, probes, s);
    set(7);
    const [header, ...rows] = recording.toCsv().split('\n');
    expect(header).toBe(`tick,Lamp [small-lamp #${lamp.id}],Shown message [display-panel #${panel.id}]`);
    // the first row is the edit: nothing has reacted yet
    expect(rows[0]).toMatch(/,0,low$/);
    expect(rows[rows.length - 1]).toMatch(/,1,high$/);
  });
});
