import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { Builder, V, I, EACH } from '../src/minigame/builder.js';
import { WireConnectorId as W } from '../src/core/graph/connector.js';
import { probeRows, sampleRow, PIN_ROW_LIMIT } from '../src/debugger/probe-rows.js';
import type { Probe } from '../src/renderer/circuit-canvas.js';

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
