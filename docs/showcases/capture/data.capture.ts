/**
 * Runs the CTS and CTCS boards in the simulator and writes what the showcase documents quote: the
 * signals of a round as spans of ticks, the lessons, and the sizes. Run with
 * `node docs/showcases/build.mjs --data`.
 */
import fs from 'node:fs';
import { it } from 'vitest';
import '../../../src/plugins/index.js';
import { SimulationWorld } from '../../../src/core/engine/simulation-world.js';
import { ensureFcpu } from '../../../src/plugins/fcpu/builtin.js';
import { SignalID, signalKey } from '../../../src/core/types/signal.js';
import { buildCts, SETTINGS_CTS } from '../../../src/minigame/showcase/cts.js';
import { ctsBoard } from '../../../src/minigame/showcase/cts-board.js';
import { buildCtcs, SETTINGS_CTCS, RETIMINGS } from '../../../src/minigame/showcase/ctcs.js';
import { ctcsBoard } from '../../../src/minigame/showcase/ctcs-board.js';
import { I, V } from '../../../src/minigame/builder.js';

const OUT = new URL('../data/', import.meta.url);
const write = (name: string, value: unknown) => fs.writeFileSync(new URL(name, OUT), JSON.stringify(value));

interface Row {
  label: string;
  group: string;
  /** Reads the value at the end of a tick. */
  read: () => number;
}
type Span = [number, number, number];

/** Runs `ticks` ticks and keeps, for each row, the spans of ticks where its value is not zero. */
function record(world: SimulationWorld, rows: Row[], ticks: number) {
  const open: (Span | undefined)[] = rows.map(() => undefined);
  const spans: Span[][] = rows.map(() => []);
  for (let t = 1; t <= ticks; t++) {
    world.step();
    rows.forEach((r, i) => {
      const v = r.read();
      const cur = open[i];
      if (cur && cur[2] === v && cur[1] === t - 1) cur[1] = t;
      else {
        if (v) {
          open[i] = [t, t, v];
          spans[i].push(open[i]!);
        } else open[i] = undefined;
      }
    });
  }
  return rows.map((r, i) => ({ label: r.label, group: r.group, spans: spans[i] }));
}

const out = (world: SimulationWorld, entity: { id: number }, connector: number, signal: SignalID) => () => world.getEntity(entity.id)!.getActiveOutputSignals(connector)[signalKey(signal)] ?? 0;
const net = (world: SimulationWorld, entity: { id: number }, connector: number, signal: SignalID) => () => world.getNetworkSignals(entity.id, connector)[signalKey(signal)] ?? 0;

it('CTS', () => {
  ensureFcpu();
  const world = new SimulationWorld();
  world.maxHistoryLength = 2;
  const cts = buildCts(world);
  const G = 4;
  const st = cts.stations;
  const rows: Row[] = [
    { group: 'depot main', label: 'grey: whose turn to answer', read: out(world, st[1].main, G, V('grey')) },
    { group: 'depot main', label: 'yellow: which provider', read: out(world, st[1].main, G, V('yellow')) },
    { group: 'depot main', label: 'Z: trains booked', read: out(world, st[1].main, G, V('Z')) },
    { group: 'requester 2', label: 'its number', read: out(world, st[2].main, G, V('S')) },
    { group: 'requester 2', label: 'wood it lacks', read: out(world, st[2].main, G, I('wood')) },
    { group: 'provider 4', label: 'green: I can', read: out(world, st[4].main, G, V('green')) },
    { group: 'provider 4', label: 'R: the requester', read: out(world, st[4].main, G, V('R')) },
    { group: 'requester 2 aux', label: 'D: expecting trains', read: out(world, st[2].aux, G, V('D')) },
    { group: 'depot aux', label: 'P: provider to send to', read: out(world, st[1].aux, G, V('P')) },
    { group: 'depot aux', label: 'info: slot offered', read: out(world, st[1].aux, G, V('info')) },
    { group: 'depot aux', label: 'black: clear the memory', read: out(world, st[1].aux, G, V('black')) },
    { group: 'provider 4 aux', label: 'R: this train may go', read: out(world, st[4].aux, G, V('R')) },
    { group: 'requester 3 aux', label: 'D: expecting trains', read: out(world, st[3].aux, G, V('D')) }
  ];
  const ticks = 12000;
  write('cts-timeline.json', { ticks, rows: record(world, rows, ticks) });
  const board = new SimulationWorld();
  ctsBoard(board);
  write('cts-lessons.json', board.bench.cases.map((c) => ({ name: c.name, checks: c.checks.map((k) => ({ from: k.from, to: k.to ?? k.from, note: k.note })) })));
  write('cts-info.json', { entities: [...world.entities.values()].length, fcpus: [...world.entities.values()].filter((e) => e.name === 'fcpu').length, settings: SETTINGS_CTS });
});

it('CTCS', () => {
  ensureFcpu();
  const world = new SimulationWorld();
  world.maxHistoryLength = 2;
  const c = buildCtcs(world);
  const R = 3;
  const GR = 4;
  const rows: Row[] = [
    { group: 'server', label: 'grey: a round begins', read: out(world, c.main, R, V('grey')) },
    { group: 'server', label: 'pink: bid for a channel', read: out(world, c.key, R, V('pink')) },
    { group: 'server', label: 'yellow: speak now', read: out(world, c.key, R, V('yellow')) },
    { group: 'server', label: 'cyan: providers, bid', read: out(world, c.key, R, V('cyan')) },
    { group: 'server', label: 'green: booking over', read: out(world, c.key, R, V('green')) },
    ...[1, 2, 3, 4].map((n) => ({ group: 'the common wire', label: `channel ${n}`, read: net(world, c.key, 1, V(String(n))) })),
    { group: 'depot', label: 'station 2: P', read: out(world, c.slots[1].fcpu, GR, V('P')) },
    { group: 'depot', label: 'station 3: P', read: out(world, c.slots[2].fcpu, GR, V('P')) },
    { group: 'depot', label: 'white: next round', read: out(world, c.depot, GR, V('white')) }
  ];
  const ticks = 4300;
  write('ctcs-timeline.json', { ticks, rows: record(world, rows, ticks) });
  const board = new SimulationWorld();
  ctcsBoard(board);
  write('ctcs-lessons.json', board.bench.cases.map((k) => ({ name: k.name, checks: k.checks.map((q) => ({ from: q.from, to: q.to ?? q.from, note: q.note })) })));
  write('ctcs-info.json', { entities: [...world.entities.values()].length, fcpus: [...world.entities.values()].filter((e) => e.name === 'fcpu').length, settings: SETTINGS_CTCS, retimings: RETIMINGS });
});
