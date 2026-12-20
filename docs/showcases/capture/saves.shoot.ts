/**
 * The CTS and CTCS showcases as saves, in saves/:
 *
 *   npx vitest run --config docs/showcases/capture/shoot.config.mjs saves
 *
 * <show>.cnsim.json is a CNSim board (Boards → open a file). <show>.zip is a Factorio save with the
 * track, the circuit, power and fuelled trains built at the spawn point, not started yet: turn the
 * Start switch on and off; in version 2 (cts-2, ctcs-2) turn on one of the three switches of the
 * control room. Each save is loaded again and started, to see the goods arrive.
 */
import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import '../../../src/plugins/index.js';
import { SimulationWorld } from '../../../src/core/engine/simulation-world.js';
import { packBoard } from '../../../src/core/board.js';
import { SHOWCASES } from '../../../src/minigame/showcase/showcases.js';
import { ensureFcpu } from '../../../src/plugins/fcpu/builtin.js';
import { buildCts, DEPOT_RECORD, INTERRUPTS, SETTINGS_CTS, TRAIN_GROUP } from '../../../src/minigame/showcase/cts.js';
import * as ctcs from '../../../src/minigame/showcase/ctcs.js';
import { buildCts2, SETTINGS_CTS2 } from '../../../src/minigame/showcase/cts-2.js';
import { buildCtcs2, SETTINGS_CTCS2 } from '../../../src/minigame/showcase/ctcs-2.js';
import { CONTROL_LANDMARK, SWITCHES } from '../../../src/minigame/showcase/v2.js';
import { startServer } from '../../../tools/factorio/server.js';
import { fcpuMods } from '../../../tools/factorio/mods.js';
import { assembleDemo, demoState, DemoSpec, flickStartSwitch, powerReport, prepareDemoSurface } from '../../../tools/factorio/showcase/demo.js';
import { lua } from '../../../tools/factorio/showcase/dispatcher.js';
import { addCheats } from '../../../tools/factorio/showcase/save-cheats.js';

const OUT = 'saves';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Show = 'cts' | 'ctcs' | 'cts-2' | 'ctcs-2';

function spec(show: Show): { spec: DemoSpec; goods: number } {
  const world = new SimulationWorld();
  world.maxHistoryLength = 2;
  const at = (chests: { position: { x: number; y: number } }[], item: string, total: number) => chests.map((c) => ({ at: c.position, item, count: Math.floor(total / chests.length) }));
  const wanted = (r: Record<number, { want: number }>) => Object.values(r).reduce((a, x) => a + x.want, 0);
  if (show === 'cts-2') {
    const c = buildCts2(world);
    const stock = Object.entries(SETTINGS_CTS2.providers).flatMap(([n, p]) => at(c.stations[Number(n)].chests, p.item, p.stock));
    return { goods: wanted(SETTINGS_CTS2.requesters), spec: { world, layout: c.layout, landmark: CONTROL_LANDMARK, depots: c.tracks.filter((t) => t.role === 'depot'), cars: SETTINGS_CTS2.locomotives + SETTINGS_CTS2.wagons, group: TRAIN_GROUP, records: [DEPOT_RECORD], interrupts: INTERRUPTS, label: 'CNSim CTS 2', stock, robots: true } };
  }
  if (show === 'ctcs-2') {
    const c = buildCtcs2(world);
    const stock = Object.entries(SETTINGS_CTCS2.providers).flatMap(([n, p]) => at(c.chests[Number(n)], p.item, p.stock));
    return { goods: wanted(SETTINGS_CTCS2.requesters), spec: { world, layout: c.layout, landmark: CONTROL_LANDMARK, depots: c.tracks.filter((t) => t.role === 'depot'), cars: ctcs.SETTINGS_CTCS.locomotives + ctcs.SETTINGS_CTCS.wagons, group: ctcs.TRAIN_GROUP, records: [ctcs.DEPOT_RECORD], interrupts: ctcs.INTERRUPTS, label: 'CNSim CTCS 2', stock, robots: true } };
  }
  if (show === 'cts') {
    const c = buildCts(world);
    const stock = Object.entries(c.stations).flatMap(([n, s]) => (s.role === 'provider' ? at(s.chests, SETTINGS_CTS.providers[Number(n)].item, SETTINGS_CTS.providers[Number(n)].stock) : []));
    return { goods: 4000, spec: { world, layout: c.layout, landmark: 'Power-on', depots: c.tracks.filter((t) => t.role === 'depot'), cars: SETTINGS_CTS.locomotives + SETTINGS_CTS.wagons, group: TRAIN_GROUP, records: [DEPOT_RECORD], interrupts: INTERRUPTS, label: 'CNSim CTS', stock } };
  }
  const c = ctcs.buildCtcs(world);
  const stock = Object.entries(ctcs.SETTINGS_CTCS.providers).flatMap(([n, total]) => at(c.chests[Number(n)], 'wood', total));
  return { goods: 3000, spec: { world, layout: c.layout, landmark: 'Power-on', depots: c.tracks.filter((t) => t.role === 'depot'), cars: ctcs.SETTINGS_CTCS.locomotives + ctcs.SETTINGS_CTCS.wagons, group: ctcs.TRAIN_GROUP, records: [ctcs.DEPOT_RECORD], interrupts: ctcs.INTERRUPTS, label: 'CNSim CTCS', stock } };
}

it.concurrent.each(['cts', 'ctcs', 'cts-2', 'ctcs-2'] as const)('saves the %s showcase', async (show) => {
  ensureFcpu();
  fs.mkdirSync(OUT, { recursive: true });
  const board = new SimulationWorld();
  const entry = SHOWCASES.find((s) => s.id === show)!;
  const probes = entry.build!(board);
  fs.writeFileSync(path.join(OUT, `${show}.cnsim.json`), packBoard(board, { probes, name: entry.title }));

  const { spec: demo, goods } = spec(show);
  const folder = `.game-test/save-${show}`;
  const game = await startServer({ folder, extraMods: fcpuMods(), bare: true });
  const zip = path.join(game.folder, 'write', 'saves', `cnsim-${show}.zip`);
  try {
    // on the map the player starts on: no crash site on top of it, no biters
    await game.command('/sc rcon.print("")');
    await lua(game, `if remote.interfaces.freeplay then remote.call("freeplay","set_skip_intro",true) remote.call("freeplay","set_disable_crashsite",true) end game.map_settings.enemy_expansion.enabled=false game.surfaces.nauvis.peaceful_mode=true rcon.print("")`);
    await prepareDemoSurface(game, 'nauvis');
    await assembleDemo(game, 'nauvis', demo);
    await wait(1500);
    expect((await powerReport(game, 'nauvis')).unpowered).toEqual([]);
    // long enough for every fCPU to be waiting for the start
    await lua(game, 'game.forces.player.chart(game.surfaces.nauvis,{{-130,-90},{230,280}}) rcon.print("")');
    await wait(12000);
    fs.mkdirSync(path.dirname(zip), { recursive: true });
    await lua(game, `game.server_save("cnsim-${show}") rcon.print("")`);
    for (let i = 0; i < 100 && !fs.existsSync(zip); i++) await wait(200);
    await wait(2000);
    fs.copyFileSync(zip, path.join(OUT, `cnsim-${show}.zip`));
    if (demo.robots) addCheats(path.join(OUT, `cnsim-${show}.zip`), `cnsim-${show}`);
  } finally {
    await game.stop();
  }

  const again = await startServer({ folder: `${folder}-again`, extraMods: fcpuMods(), bare: true, save: path.join(OUT, `cnsim-${show}.zip`) });
  try {
    await again.command('/sc rcon.print("")');
    await lua(again, 'game.tick_paused=false game.speed=8 rcon.print("")');
    if (show.endsWith('-2')) await lua(again, `for _,c in pairs(game.surfaces.nauvis.find_entities_filtered{name="constant-combinator"}) do if (c.combinator_description or ""):find("^${SWITCHES.once}\\nSwitch") then c.get_or_create_control_behavior().enabled=true end end rcon.print("")`);
    else await flickStartSwitch(again, 'nauvis');
    const arrived = async () => {
      const s = await demoState(again, 'nauvis');
      // the requesters' chests are at the bottom of the loop
      return Object.entries(s.chests).filter(([k]) => Number(k.slice(1)) >= 150).reduce((a, [, v]) => a + v, 0);
    };
    let got = 0;
    for (let i = 0; i < 300 && got < goods; i++) {
      await wait(500);
      got = await arrived();
    }
    expect(got).toBeGreaterThanOrEqual(goods);
  } finally {
    await again.stop();
  }
});
