import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { Builder, V } from '../src/minigame/builder.js';
import { WireConnectorId as W } from '../src/core/graph/connector.js';
import { Recording } from '../src/debugger/recorder.js';
import { Probe, channelOf, rename } from '../src/core/probes.js';
import { openBoard, packBoard } from '../src/core/board.js';

/** A counter: T goes 0, 1, 2... on the decider's output. */
function setup() {
  const w = new SimulationWorld();
  const b = new Builder(w);
  const one = b.constant(0, 0, [[V('T'), 1]]);
  const clock = b.decider(2, 0, { conditions: [{ first_signal: V('T'), comparator: '<', constant: 100000 }], outputs: [{ signal: V('T'), copy_count_from_input: true }] });
  b.wire('green', one, clock, 'io', 'input').wire('red', clock, clock, 'output', 'input');
  w.resetSimulation();
  const output: Probe = { id: 'o', entityId: clock.id, connectorId: W.CombinatorOutputRed, signal: V('T'), mode: 'network', color: '#fff' };
  const record = (probes: Probe[] = [output], recording = new Recording()) => {
    w.onSample = (s) => recording.add(w, probes, s);
    return recording;
  };
  const lines = (r: Recording) => r.toCsv().split('\n');
  return { w, one, clock, output, record, lines };
}

describe('recording to CSV', () => {
  it('writes the ticks seen while recording, and only those', () => {
    const { w, record, lines, clock } = setup();
    w.run(3);
    const r = record();
    w.run(3);
    w.onSample = undefined;
    w.run(3);
    expect(lines(r)).toEqual([`tick,Signal T [net #${clock.id}.3]`, '4,4', '5,5', '6,6']);
  });

  it('keeps what was recorded beyond the simulator history', () => {
    const { w, record, lines } = setup();
    w.maxHistoryLength = 5;
    const r = record();
    w.run(50);
    expect(r.length).toBe(50);
    expect(lines(r)[1]).toBe('1,1');
  });

  it('logs ticks in the order they happened, without the replay behind an undo', () => {
    const { w, record, lines } = setup();
    const r = record();
    w.run(3);
    w.stepBackward();
    w.stepBackward();
    w.run(1);
    w.replayTo(10);
    expect(r.length).toBe(4);
    expect(lines(r).slice(1).map((l) => l.split(',')[0])).toEqual(['1', '2', '3', '2']);
    w.run(1);
    expect(r.length).toBe(5);
  });

  it('writes an edit made while paused into that tick', () => {
    const { w, one, record, lines } = setup();
    const r = record();
    w.run(2);
    one.sections[0].filters[0].count = 100;
    w.touch();
    w.run(1);
    expect(r.length).toBe(3);
    expect(lines(r)[3]).toBe('3,102');
  });

  it('gives a whole pin a column per signal and leaves cells empty before a probe existed', () => {
    const { w, clock, output, lines } = setup();
    const pin: Probe = { id: 'in', entityId: clock.id, connectorId: W.CombinatorInputGreen, mode: 'network', color: '#fff' };
    const r = new Recording();
    let probes: Probe[] = [output];
    w.onSample = (s) => r.add(w, probes, s);
    w.run(1);
    probes = [output, pin];
    w.run(1);
    expect(lines(r)).toEqual([`tick,Signal T [net #${clock.id}.3],Signal T [net #${clock.id}.2]`, '1,1,', '2,2,1']);
  });

  it('stops at its limit', () => {
    const { w, record } = setup();
    const r = record(undefined, new Recording(3));
    w.run(10);
    expect(r.length).toBe(3);
    expect(r.full).toBe(true);
  });

  it('heads a column with the name its trace was given, also one given after recording', () => {
    const { w, output, record, clock } = setup();
    const other: Probe = { ...output, id: 'p', mode: 'output' };
    const pin: Probe = { id: 'w', entityId: clock.id, connectorId: W.CombinatorInputRed, mode: 'network', color: '#fff' };
    const probes = [rename(output, channelOf(output.signal), 'counter'), other, pin];
    const r = record(probes);
    w.run(2);
    const header = (current?: Probe[]) => r.toCsv(current).split('\n')[0];
    expect(header()).toBe(`tick,counter,Signal T [out #${clock.id}.3],Signal T [net #${clock.id}.1]`);
    const named = [rename(probes[0], channelOf(output.signal), 'ticks, total'), rename(other, channelOf(other.signal), 'ticks, total'), rename(pin, channelOf(V('T')), ' fed back ')];
    expect(header(named)).toBe('tick,"ticks, total","ticks, total (2)",fed back');
    // a name taken away leaves the signal's own
    expect(header([rename(named[0], channelOf(output.signal), '')])).toBe(`tick,Signal T [net #${clock.id}.3],Signal T [out #${clock.id}.3],Signal T [net #${clock.id}.1]`);
  });

  it('keeps names with a saved board', () => {
    const { w, output } = setup();
    const named = rename(output, channelOf(output.signal), 'counter');
    expect(openBoard(new SimulationWorld(), packBoard(w, { probes: [named] })).probes).toEqual([named]);
    expect(rename(named, channelOf(output.signal), '  ').names).toBeUndefined();
  });
});
