import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { Builder, V, EACH } from '../src/minigame/builder.js';
import { WireConnectorId as W } from '../src/core/graph/connector.js';
import { packBoard, openBoard } from '../src/core/board.js';
import { insertProbe, resize, rowColors, Probe } from '../src/core/probes.js';
import { probeRows, rowHeights } from '../src/debugger/probe-rows.js';
import { SeenSignals } from '../src/debugger/seen.js';
import { including } from '../src/debugger/spans.js';
import { signalKey, type SignalID } from '../src/core/types/signal.js';

function setup() {
  const w = new SimulationWorld();
  const b = new Builder(w);
  const source = b.constant(0, 0, []);
  const copy = b.arithmetic(2, 0, { first_signal: EACH, operation: '+', second_constant: 0, output_signal: EACH });
  const lamp = b.lamp(6, 0);
  b.wire('red', source, copy, 'io', 'input').wire('red', copy, lamp);
  w.resetSimulation();
  const emit = (...signals: [SignalID, number][]) => {
    source.sections[0].filters = signals.map(([signal, count]) => ({ signal, count }));
    w.touch();
    w.run(3);
  };
  const pin: Probe = { id: 'p', entityId: lamp.id, connectorId: W.CircuitRed, mode: 'network', color: '#38bdf8' };
  return { w, lamp, pin, emit };
}

const names = (rows: { signal?: SignalID }[]) => rows.map((r) => r.signal?.name);
const single = (pin: Probe, id: string, signal: SignalID): Probe => ({ ...pin, id, signal });

describe('signals keep their line once seen', () => {
  it('keeps a row after its signal has left the window, and adds new ones last', () => {
    const { w, pin, emit } = setup();
    const seen = new SeenSignals();
    const rows = () => probeRows(w, [pin], w.getHistory().slice(-2), seen);
    emit([V('Y'), 1]);
    expect(names(rows())).toEqual(['signal-Y']);
    emit([V('A'), 5]);
    emit([V('A'), 5]);
    expect(names(rows())).toEqual(['signal-Y', 'signal-A']);
  });

  it('finds what came and went before it first looked', () => {
    const { w, pin, emit } = setup();
    emit([V('Y'), 1]);
    emit([V('A'), 5]);
    expect(names(probeRows(w, [pin], w.getHistory(), new SeenSignals()))).toEqual(['signal-Y', 'signal-A']);
  });

  it('forgets on request all but what is there now, and the places of probes that are gone', () => {
    const seen = new SeenSignals();
    seen.add('a', { [signalKey(V('Y'))]: 1 });
    seen.add('a', { [signalKey(V('A'))]: 1 });
    seen.forget('a', { [signalKey(V('A'))]: 1 });
    expect(seen.add('a', {})).toEqual([signalKey(V('A'))]);
    seen.keep(() => false);
    expect(seen.add('a', {})).toEqual([]);
  });

  it('keeps the colour of a trace when another appears above it', () => {
    const p = { color: '#38bdf8' };
    const first = rowColors([{ id: 'a', probe: p, index: 0 }, { id: 'c', probe: p, index: 1 }]);
    const had = new Map([['a', first[0]], ['c', first[1]]]);
    const next = rowColors([{ id: 'a', probe: p, index: 0 }, { id: 'b', probe: p, index: 1 }, { id: 'c', probe: p, index: 2 }], had);
    expect(next[2]).toBe(first[1]);
    expect(new Set(next).size).toBe(3);
  });
});

describe('where a trace goes', () => {
  it('goes just below the row it traces', () => {
    const { w, lamp, pin, emit } = setup();
    emit([V('A'), 1], [V('B'), 2], [V('C'), 3]);
    const other: Probe = { ...pin, id: 'o', entityId: lamp.id, connectorId: W.CircuitGreen, signal: V('Z') };
    let probes = insertProbe([pin, other], single(pin, 'breakB', V('B')), 'p');
    probes = insertProbe(probes, single(pin, 'againB', V('B')));
    const rows = probeRows(w, probes, w.getHistory(), new SeenSignals());
    const row = (name: string) => `p:${signalKey(V(name))}`;
    expect(rows.map((r) => r.id)).toEqual([row('A'), row('B'), 'breakB', 'againB', row('C'), 'o']);
  });

  it('goes last when no pin watched whole has it', () => {
    const { pin } = setup();
    const added = single({ ...pin, connectorId: W.CircuitGreen }, 'g', V('A'));
    expect(insertProbe([pin], added)).toEqual([pin, added]);
  });

  it('is saved with the board, with the heights of the rows', () => {
    const { w, pin } = setup();
    const probes = insertProbe([resize(pin, 'x', 90.4)], single(pin, 's', V('A')), 'p');
    const back = openBoard(new SimulationWorld(), packBoard(w, { probes })).probes;
    expect(back[0].heights).toEqual({ x: 90 });
    expect(back[1].under).toBe('p');
    expect(resize(back[0], 'x', undefined).heights).toBeUndefined();
  });
});

describe('row heights and scales', () => {
  it('share what the given heights leave, never under the minimum', () => {
    expect(rowHeights([undefined, undefined], null, 46, 400)).toEqual([46, 46]);
    expect(rowHeights([200, undefined, undefined], 400, 46, 400)).toEqual([200, 100, 100]);
    expect(rowHeights([10, undefined], 50, 46, 400)).toEqual([46, 46]);
  });

  it('take a breakpoint value into the scale', () => {
    expect(including({ min: 0, max: 1 }, 3)).toEqual({ min: 0, max: 3 });
    expect(including({ min: 0, max: 8 }, -2)).toEqual({ min: -2, max: 8 });
    expect(including({ min: 0, max: 8 }, undefined)).toEqual({ min: 0, max: 8 });
  });
});
