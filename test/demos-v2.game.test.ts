/**
 * Version 2 of the CTS and CTCS showcases in a private headless game with the fCPU mod: built, then
 * "Run once" (every requester filled) and "Reset" (robots take everything back to the providers).
 * With WRITE_DEMOS=1 the blueprints are written to showcases/*-2/demo.txt.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import '../src/plugins/index.js';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { ensureFcpu } from '../src/plugins/fcpu/builtin.js';
import { DEPOT_RECORD, INTERRUPTS, TRAIN_GROUP } from '../src/minigame/showcase/cts.js';
import { buildCts2, SETTINGS_CTS2 } from '../src/minigame/showcase/cts-2.js';
import * as ctcs from '../src/minigame/showcase/ctcs.js';
import { buildCtcs2, SETTINGS_CTCS2 } from '../src/minigame/showcase/ctcs-2.js';
import { CONTROL_LANDMARK, SWITCHES } from '../src/minigame/showcase/v2.js';
import { GameServer, startServer } from '../tools/factorio/server.js';
import { fcpuMods } from '../tools/factorio/mods.js';
import { assembleDemo, demoState, DemoSpec, exportDemo, powerReport, prepareDemoSurface } from '../tools/factorio/showcase/demo.js';
import { lua } from '../tools/factorio/showcase/dispatcher.js';

const mods = fcpuMods();
const enabled = process.env.GAME_TEST === '1' && !!mods;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What the provider chests hold, by item, and the processors in error. */
async function providers(game: GameServer): Promise<{ held: Record<string, number>; errors: number }> {
  return JSON.parse(
    await lua(
      game,
      `local s=game.surfaces.play local held={} for _,e in pairs(s.find_entities_filtered{name="requester-chest"}) do for _,i in pairs(e.get_inventory(defines.inventory.chest).get_contents()) do held[i.name]=(held[i.name] or 0)+i.count end end
local n=0 for _,e in pairs(s.find_entities_filtered{name="fcpu"}) do for _,x in pairs(e.get_signals(defines.wire_connector_id.combinator_output_red) or {}) do if x.signal.name=="signal-fcpu-error" then n=n+1 end end end
rcon.print(helpers.table_to_json{held=held,errors=n})`
    )
  );
}

async function turn(game: GameServer, name: string, on: boolean) {
  await lua(game, `for _,c in pairs(game.surfaces.play.find_entities_filtered{name="constant-combinator"}) do if (c.combinator_description or ""):find("^${name}\\nSwitch") then c.get_or_create_control_behavior().enabled=${on} end end rcon.print("")`);
}

/** The requesters' unload chests are the steel chests at the bottom of the loop. */
const delivered = async (game: GameServer) => Object.entries((await demoState(game, 'play')).chests).filter(([k]) => Number(k.slice(1)) >= 150).reduce((a, [, v]) => a + v, 0);

async function scenario(name: 'cts-2' | 'ctcs-2', spec: DemoSpec, wanted: number, stock: Record<string, number>) {
  const game = await startServer({ folder: `.game-test/${name}`, extraMods: mods });
  try {
    await prepareDemoSurface(game, 'play');
    await lua(game, 'game.tick_paused=false game.speed=8 rcon.print("")');
    await assembleDemo(game, 'play', spec);
    await wait(1500);
    expect((await powerReport(game, 'play')).unpowered).toEqual([]);
    if (process.env.WRITE_DEMOS === '1') {
      fs.mkdirSync(`showcases/${name}`, { recursive: true });
      fs.writeFileSync(`showcases/${name}/demo.txt`, (await exportDemo(game, 'play', spec)) + '\n');
    }
    const until = async (what: string, done: () => Promise<boolean>) => {
      const deadline = Date.now() + 240000;
      while (!(await done())) {
        if (Date.now() > deadline) throw new Error(`${what}: ${JSON.stringify(await demoState(game, 'play'))} ${JSON.stringify(await providers(game))}`);
        await wait(1000);
      }
    };
    await turn(game, SWITCHES.once, true);
    await until('run once', async () => (await delivered(game)) >= wanted);
    expect((await providers(game)).errors).toBe(0);
    await turn(game, SWITCHES.once, false);
    await turn(game, SWITCHES.reset, true);
    // a few items may stay in an inserter's hand
    await until('reset', async () => {
      const { held } = await providers(game);
      return Object.entries(stock).every(([item, n]) => (held[item] ?? 0) >= n - 40);
    });
    expect((await providers(game)).errors).toBe(0);
  } finally {
    await game.stop();
  }
}

const each = (chests: { position: { x: number; y: number } }[], item: string, total: number) => chests.map((c) => ({ at: c.position, item, count: Math.floor(total / chests.length) }));
const sum = (r: Record<number, { want: number }>) => Object.values(r).reduce((a, b) => a + b.want, 0);
const held = (p: Record<number, { item: string; stock: number }>) => Object.fromEntries(Object.values(p).map((x) => [x.item, x.stock]));

describe.skipIf(!enabled)('version 2 of the showcases in the real game', () => {
  it.concurrent('CTS 2: runs once and resets', async () => {
    ensureFcpu();
    const world = new SimulationWorld();
    world.maxHistoryLength = 2;
    const c = buildCts2(world);
    const s = SETTINGS_CTS2;
    const stock = Object.entries(s.providers).flatMap(([n, p]) => each(c.stations[Number(n)].chests, p.item, p.stock));
    const spec: DemoSpec = { world, layout: c.layout, landmark: CONTROL_LANDMARK, depots: c.tracks.filter((t) => t.role === 'depot'), cars: s.locomotives + s.wagons, group: TRAIN_GROUP, records: [DEPOT_RECORD], interrupts: INTERRUPTS, label: 'CNSim CTS 2', stock, robots: true };
    await scenario('cts-2', spec, sum(s.requesters), held(s.providers));
  }, 900000);

  it.concurrent('CTCS 2: runs once and resets', async () => {
    ensureFcpu();
    const world = new SimulationWorld();
    world.maxHistoryLength = 2;
    const c = buildCtcs2(world);
    const s = SETTINGS_CTCS2;
    const stock = Object.entries(s.providers).flatMap(([n, p]) => each(c.chests[Number(n)], p.item, p.stock));
    const spec: DemoSpec = { world, layout: c.layout, landmark: CONTROL_LANDMARK, depots: c.tracks.filter((t) => t.role === 'depot'), cars: ctcs.SETTINGS_CTCS.locomotives + ctcs.SETTINGS_CTCS.wagons, group: ctcs.TRAIN_GROUP, records: [ctcs.DEPOT_RECORD], interrupts: ctcs.INTERRUPTS, label: 'CNSim CTCS 2', stock, robots: true };
    await scenario('ctcs-2', spec, sum(s.requesters), held(s.providers));
  }, 900000);
});
