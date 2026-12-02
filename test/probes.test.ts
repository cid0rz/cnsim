import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { Builder, V, I, EACH } from '../src/minigame/builder.js';
import { WireConnectorId as W } from '../src/core/graph/connector.js';
import { probeRows, sampleRow, PIN_ROW_LIMIT } from '../src/debugger/probe-rows.js';
import { BenchFocus, Probe, Trace, tracesOf } from '../src/core/probes.js';
import type { SignalID } from '../src/core/types/signal.js';

function setup() {
  const w = new SimulationWorld();
  const b = new Builder(w);
  const source = b.constant(0, 0, []);
  // a combinator in between: its outputs are recorded tick by tick (a constant's history is its settings)
  const copy = b.arithmetic(2, 0, { first_signal: EACH, operation: '+', second_constant: 0, output_signal: EACH });
  const lamp = b.lamp(6, 0);
  b.wire('red', source, copy, 'io', 'input').wire('red', copy, lamp);
  w.resetSimulation();
  const pin: Probe = { id: 'p', entityId: lamp.id, connectorId: W.CircuitRed, mode: 'network', color: '#fff' };
  const rows = (probes = [pin]) => probeRows(w, probes, w.getHistory());
  const emit = (...signals: [ReturnType<typeof V>, number][]) => {
    source.sections[0].filters = signals.map(([signal, count]) => ({ signal, count }));
    w.touch();
    w.step();
  };
  return { w, lamp, pin, rows, emit };
}

describe('logic analyzer probes', () => {
  it('keeps one empty row for a pin that carries nothing yet', () => {
    const { w, rows } = setup();
    w.run(3);
    const [only, ...rest] = rows();
    expect(rest).toHaveLength(0);
    expect(only.signal).toBeUndefined();
    expect(sampleRow(w, only, w.getHistory()[0])).toBe(0);
  });

  it('gives a watched pin a row per signal it carried, in game order', () => {
    const { w, rows, emit } = setup();
    emit([V('A'), 5]);
    emit([I('coal'), 2]);
    const list = rows();
    expect(list.map((r) => r.signal!.name)).toEqual(['coal', 'signal-A']);
    expect(list.map((r) => r.index)).toEqual([0, 1]);
    const history = w.getHistory();
    expect(list.map((r) => sampleRow(w, r, history[history.length - 1]))).toEqual([2, 0]);
  });

  it('limits the rows of a busy pin and counts the rest', () => {
    const { rows, emit } = setup();
    const letters = 'ABCDEFGHIJKLMNOP'.split('');
    emit(...letters.map((l, i): [ReturnType<typeof V>, number] => [V(l), i + 1]));
    const list = rows();
    expect(list).toHaveLength(PIN_ROW_LIMIT);
    expect(list[list.length - 1].hidden).toBe(letters.length - PIN_ROW_LIMIT);
  });

  it('shows a named signal even while it is absent', () => {
    const { pin, rows } = setup();
    const list = rows([{ ...pin, signal: V('Z') }]);
    expect(list).toEqual([expect.objectContaining({ id: 'p', signal: V('Z') })]);
  });
});

describe('the traces of a test item', () => {
  const A = { type: 'virtual' as const, name: 'signal-A' };
  const B = { type: 'virtual' as const, name: 'signal-B' };
  const probe = (id: string, entityId: number, connectorId: number, mode: Probe['mode'], signal?: SignalID): Trace => ({
    id,
    probe: { id, entityId, connectorId, mode, signal, color: '' },
    signal
  });
  // pins 1:1 and 2:1 share a wire; everything else is on its own
  const networkOf = (e: number, c: number) => (c === 1 && e <= 2 ? 'shared' : `${e}:${c}`);
  const traces = [probe('wire', 2, 1, 'network', A), probe('other', 2, 1, 'network', B), probe('bus', 1, 1, 'network'), probe('out', 1, 3, 'output', A), probe('lamp', 5, 0, 'status')];
  const of = (focus: Omit<BenchFocus, 'kind'>) => [...tracesOf({ kind: 'check', ...focus }, traces, networkOf)];

  it('finds those reading the same wire and signal', () => {
    expect(of({ entityId: 1, connectorId: 1, mode: 'network', signals: [A] })).toEqual(['wire', 'bus']);
    expect(of({ entityId: 1, connectorId: 1, mode: 'network', signals: [A, B] })).toEqual(['wire', 'other', 'bus']);
    expect(of({ entityId: 1, connectorId: 1, mode: 'network', signals: [{ type: 'virtual', name: 'signal-everything' }] })).toEqual(['wire', 'other', 'bus']);
  });

  it('keeps an output apart from the wires, whatever the colour', () => {
    expect(of({ entityId: 1, connectorId: 4, mode: 'output', signals: [A] })).toEqual(['out']);
    expect(of({ entityId: 5, connectorId: 1, mode: 'lamp', signals: [] })).toEqual(['lamp']);
  });

  it('falls back to the same entity and signal, and else to nothing', () => {
    expect(of({ entityId: 2, connectorId: 3, mode: 'output', signals: [A] })).toEqual(['wire']);
    expect(of({ entityId: 9, connectorId: 1, mode: 'network', signals: [A] })).toEqual([]);
    expect(of({ entityId: 2, connectorId: 1, mode: 'lamp', signals: [] })).toEqual([]);
  });
});

describe('trace colours', () => {
  it('give a probe\'s first line its own colour, so that the circle on the board and the line match', async () => {
    const { traceColor, TRACE_COLORS } = await import('../src/core/probes.js');
    // a colour that is not in the palette (the showcases choose their own) still colours the first line
    expect(traceColor({ color: '#f59e0b' }, 0)).toBe('#f59e0b');
    expect(traceColor({ color: TRACE_COLORS[2] }, 0)).toBe(TRACE_COLORS[2]);
    // the other signals of a whole pin go on through the palette, from the probe's own place in it
    expect(traceColor({ color: TRACE_COLORS[2] }, 1)).toBe(TRACE_COLORS[3]);
    expect(traceColor({ color: TRACE_COLORS[TRACE_COLORS.length - 1] }, 1)).toBe(TRACE_COLORS[0]);
    expect(traceColor({ color: '#f59e0b' }, 2)).toBe(TRACE_COLORS[2]);
  });
});
