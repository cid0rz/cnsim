import { describe, it, expect } from 'vitest';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { Builder, V } from '../src/minigame/builder.js';
import { copySettings, pasteSettings, takesSettings } from '../src/core/engine/settings-clipboard.js';
import { getSignal } from '../src/core/types/signal.js';
import { setDescription, descriptionBody } from '../src/core/entities/base-entity.js';

function setup() {
  const w = new SimulationWorld();
  const b = new Builder(w);
  return { w, b };
}

describe('copying settings between entities', () => {
  it('moves a combinator\'s settings and description, keeping place, facing and wires', () => {
    const { w, b } = setup();
    const source = b.constant(0, 0, [[V('A'), 3]]);
    const from = b.arithmetic(3, 0, { first_signal: V('A'), operation: '*', second_constant: 5, output_signal: V('B') });
    const to = b.arithmetic(3, 4, {}, { dir: 8 });
    const lamp = b.lamp(8, 4);
    b.wire('red', source, to, 'io', 'input').wire('red', to, lamp);
    setDescription(from, 'times five', 'why');
    const settings = copySettings(from);
    // a later change of the source does not follow the copy
    (from as any).params.second_constant = 99;
    const place = { ...to.position };

    expect(pasteSettings(w, settings, to.id)).toBe(true);
    const now = w.getEntity(to.id)!;
    expect(now.position).toEqual(place);
    expect(now.direction).toBe(8);
    expect(now.customName).toBe('times five');
    expect(descriptionBody(now)).toBe('why');
    expect(w.getAllWires()).toHaveLength(2);
    w.run(2);
    expect(getSignal(w.getEntityInput(lamp.id), V('B'))).toBe(15);
  });

  it('copies a constant\'s signals and a lamp\'s condition', () => {
    const { w, b } = setup();
    const full = b.constant(0, 0, [[V('A'), 3]]);
    const empty = b.constant(2, 0, []);
    const lit = b.lamp(4, 0, { first_signal: V('A'), comparator: '>', constant: 2 });
    const plain = b.lamp(6, 0);
    expect(pasteSettings(w, copySettings(full), empty.id)).toBe(true);
    expect(getSignal(w.getEntity(empty.id)!.ownSignals(), V('A'))).toBe(3);
    expect(pasteSettings(w, copySettings(lit), plain.id)).toBe(true);
    expect((w.getEntity(plain.id) as any).condition).toEqual((lit as any).condition);
  });

  it('refuses another sort of entity and locked fixtures', () => {
    const { w, b } = setup();
    const constant = b.constant(0, 0, [[V('A'), 3]]);
    const lamp = b.lamp(2, 0);
    const locked = b.constant(4, 0, [], { locked: true });
    const settings = copySettings(constant);
    expect(takesSettings(settings, lamp)).toBe(false);
    expect(pasteSettings(w, settings, lamp.id)).toBe(false);
    expect(pasteSettings(w, settings, locked.id)).toBe(false);
    expect(w.getEntity(lamp.id)).toBe(lamp);
  });

  it('copies between chests of different kinds, contents too', () => {
    const { w, b } = setup();
    const from = b.chest(0, 0, [[{ type: 'item', name: 'iron-plate' }, 7]]);
    const to = b.chest(3, 0, [], { name: 'x' });
    expect(pasteSettings(w, copySettings(from), to.id)).toBe(true);
    expect((w.getEntity(to.id) as any).inventory).toEqual([{ signal: { type: 'item', name: 'iron-plate' }, count: 7 }]);
  });
});
