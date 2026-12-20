/**
 * Runs version 2 of the CTS and CTCS boards in the simulator, with Run once on, and writes what the
 * showcase documents quote: the probes of one order as spans of ticks, the lessons, the sizes and
 * the programs as the boards load them. Run with `node docs/showcases/build.mjs --data`.
 */
import fs from 'node:fs';
import { it } from 'vitest';
import '../../../src/plugins/index.js';
import { SimulationWorld } from '../../../src/core/engine/simulation-world.js';
import { channelOf } from '../../../src/core/probes.js';
import { signalKey } from '../../../src/core/types/signal.js';
import { PROGRAMS_RUN } from '../../../src/minigame/showcase/cts.js';
import { SETTINGS_CTS2 } from '../../../src/minigame/showcase/cts-2.js';
import { PROGRAMS_V2, SETTINGS_CTCS2 } from '../../../src/minigame/showcase/ctcs-2.js';
import { cts2Board, ctcs2Board } from '../../../src/minigame/showcase/v2-board.js';
import { SWITCHES } from '../../../src/minigame/showcase/v2.js';

const OUT = new URL('../data/', import.meta.url);
const write = (name: string, value: unknown) => fs.writeFileSync(new URL(name, OUT), JSON.stringify(value));

type Span = [number, number, number];

const cts = {
  'server_main.asm': PROGRAMS_RUN.SERVER_MAIN,
  'server_aux.asm': PROGRAMS_RUN.SERVER_AUX,
  'PROV.asm': PROGRAMS_RUN.PROVIDER,
  'prov_aux.asm': PROGRAMS_RUN.PROVIDER_AUX,
  'REQU.asm': PROGRAMS_RUN.REQUESTER.replace('slp 3600', 'slp 300').replace('bge r2 1000', 'bge r2 100'),
  'requ_aux.asm': PROGRAMS_RUN.REQUESTER_AUX
};
const ctcs = {
  'CCMain-S.asm': PROGRAMS_V2.MAIN,
  'CCKey-S.asm': PROGRAMS_V2.KEY,
  'CCREQ.asm': PROGRAMS_V2.REQUESTER,
  'CCPROV.asm': PROGRAMS_V2.PROVIDER,
  'DEPOTMAIN.asm': PROGRAMS_V2.DEPOT,
  'D-Station.asm': PROGRAMS_V2.STATION
};

it.each([
  ['cts', cts2Board, SETTINGS_CTS2, cts],
  ['ctcs', ctcs2Board, SETTINGS_CTCS2, ctcs]
] as const)('%s', { timeout: 300000 }, (id, board, settings, programs) => {
  const world = new SimulationWorld();
  world.maxHistoryLength = 2;
  const probes = board(world);
  const lessons = world.bench.cases.map((c) => ({ name: c.name, checks: c.checks.map((k) => ({ from: k.from, to: k.to ?? k.from, note: k.note })) }));
  for (let i = 0; i < 100; i++) world.step();
  const once = [...world.entities.values()].find((e) => (e.notes ?? '').startsWith(`${SWITCHES.once}\nSwitch`)) as any;
  once.enabled = true;
  once.commitOutputs();

  const open: (Span | undefined)[] = probes.map(() => undefined);
  const spans: Span[][] = probes.map(() => []);
  const ticks = 6000;
  for (let t = 1; t <= ticks; t++) {
    world.step();
    probes.forEach((p, i) => {
      const map = p.mode === 'network' ? world.getNetworkSignals(p.entityId, p.connectorId) : world.getEntity(p.entityId)!.getActiveOutputSignals(p.connectorId);
      const v = map[signalKey(p.signal!)] ?? 0;
      const cur = open[i];
      if (cur && cur[2] === v && cur[1] === t - 1) cur[1] = t;
      else if (v) spans[i].push((open[i] = [t, t, v]));
      else open[i] = undefined;
    });
  }
  // the switches and the goods are one group each, the steps of the order another
  const rows = probes.map((p, i) => {
    const label = p.names![channelOf(p.signal!)]!;
    return { label, group: /in stock|received/.test(label) ? 'goods' : /^\d/.test(label) ? 'order' : 'switches', spans: spans[i] };
  });
  write(`${id}-timeline.json`, { ticks, rows });
  write(`${id}-lessons.json`, lessons);
  write(`${id}-info.json`, { entities: [...world.entities.values()].length, fcpus: [...world.entities.values()].filter((e) => e.name === 'fcpu').length, settings });

  const dir = new URL(`../../../showcases/${id}-2/programs/`, import.meta.url);
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(programs)) fs.writeFileSync(new URL(name, dir), text.replace(/\n?$/, '\n'));
});
