/** The stimuli and checks of a challenge in words, for whoever is solving it. */
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { Check, Stimulus } from '../../core/engine/test-bench.js';
import { signalDisplay } from '../../core/types/signal-catalog.js';
import { prettyName } from '../../renderer/circuit-canvas.js';
import { pinLabel } from './TestBenchPanel.js';

export function pieceName(world: SimulationWorld, entityId: number): string {
  const e = world.getEntity(entityId);
  return e ? e.customName?.split('\n')[0] || prettyName(e) : `missing #${entityId}`;
}

const ticks = (from: number, to?: number) => (to === undefined || to === from ? `at tick ${from}` : `from tick ${from} to ${to}`);

export function stimulusWords(world: SimulationWorld, st: Stimulus): string {
  const { from, to, period, width } = st.schedule;
  const what = st.signals.map((s) => `${signalDisplay(s.signal).label} = ${s.count}`).join(', ') || 'nothing';
  const when = `from tick ${from}${to === undefined ? '' : ` to ${to}`}${period ? `, ${width ?? 1} of every ${period} ticks` : ''}`;
  return `${what} into ${pieceName(world, st.target.entityId)} (${pinLabel(world, st.target.entityId, st.target.connectorId)}) ${when}`;
}

export function checkWords(world: SimulationWorld, c: Check): string {
  const piece = pieceName(world, c.target.entityId);
  if (c.mode === 'lamp') {
    const on = (c.comparator === '=' && c.value === 1) || (c.comparator !== '=' && c.value === 0);
    return `${piece} is ${on ? 'on' : 'off'} ${ticks(c.from, c.to)}`;
  }
  const where = c.mode === 'output' ? `${piece} outputs` : `${piece} (${pinLabel(world, c.target.entityId, c.target.connectorId)}) carries`;
  return `${where} ${c.signal ? signalDisplay(c.signal).label : '?'} ${c.comparator} ${c.value} ${ticks(c.from, c.to)}`;
}
