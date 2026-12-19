/**
 * The CTS and CTCS showcases as demos in a private headless game with the fCPU mod (part of
 * `npm run game-test`): the railway laid, the circuit built and powered, the trains fuelled, and
 * the systems left to run; then the blueprint of it all, built again on another surface. With
 * WRITE_DEMOS=1 the blueprints are written to showcases/*\/demo.txt.
 */
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import '../src/plugins/index.js';
import { SimulationWorld } from '../src/core/engine/simulation-world.js';
import { ensureFcpu } from '../src/plugins/fcpu/builtin.js';
import { buildCts, DEPOT_RECORD, INTERRUPTS, SETTINGS_CTS, TRAIN_GROUP } from '../src/minigame/showcase/cts.js';
import * as ctcs from '../src/minigame/showcase/ctcs.js';
import { Point } from '../src/minigame/showcase/rail-layout.js';
import { GameServer, startServer } from '../tools/factorio/server.js';
import { fcpuMods } from '../tools/factorio/mods.js';
import { assembleDemo, demoState, DemoSpec, exportDemo, flickStartSwitch, powerReport, prepareDemoSurface } from '../tools/factorio/showcase/demo.js';
import { deploy, lua } from '../tools/factorio/showcase/dispatcher.js';

const mods = fcpuMods();
const enabled = process.env.GAME_TEST === '1' && !!mods;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Polls the game until `done` holds, or the game time (ticks) is up. */
async function until(game: GameServer, surface: string, done: (s: Awaited<ReturnType<typeof demoState>>) => boolean, ticks: number) {
  let now = await demoState(game, surface);
  const deadline = now.tick + ticks;
  while (!done(now)) {
    if (now.tick > deadline) throw new Error(`not done in ${ticks} ticks: ${JSON.stringify(now)}`);
    await wait(400);
    now = await demoState(game, surface);
  }
  return now;
}

/** Lets the rounds go on for a while, and counts the processors that stopped with an error. */
async function errorsLater(game: GameServer, surface: string, ticks: number) {
  const from = (await demoState(game, surface)).tick;
  while ((await demoState(game, surface)).tick < from + ticks) await wait(400);
  return Number(await lua(game, `local n=0 for _,e in pairs(game.surfaces.${surface}.find_entities_filtered{name="fcpu"}) do for _,x in pairs(e.get_signals(defines.wire_connector_id.combinator_output_red) or {}) do if x.signal.name=="signal-fcpu-error" then n=n+1 end end end rcon.print(n)`));
}

const total = (s: { chests: Record<string, number> }, band: (y: number) => boolean) => Object.entries(s.chests).filter(([k]) => band(Number(k.slice(1)))).reduce((a, [, v]) => a + v, 0);
const home = (s: { trains: string[] }) => s.trains.every((t) => t.startsWith('wait_station>') && !t.includes('Provider') && !t.includes('Requester'));

describe.skipIf(!enabled)('the showcases as demos in the real game', () => {
  let game: GameServer;
  const log: string[] = [];
  beforeAll(async () => {
    ensureFcpu();
    game = await startServer({ folder: '.game-test/fcpu', extraMods: mods });
    await prepareDemoSurface(game, 'play');
    await lua(game, 'game.tick_paused=false game.speed=8');
  }, 180000);
  afterAll(async () => {
    fs.writeFileSync('/tmp/claude-1000/demos-log.txt', log.join('\n'));
    await game?.stop();
  });

  const write = (name: string, text: string) => {
    if (process.env.WRITE_DEMOS === '1') fs.writeFileSync(`showcases/${name}/demo.txt`, text + '\n');
  };

  it('CTS: books, loads, delivers and brings every train home', async () => {
    const world = new SimulationWorld();
    world.maxHistoryLength = 2;
    const cts = buildCts(world);
    const stock = Object.entries(cts.stations).flatMap(([n, st]) => (st.role === 'provider' ? st.chests.map((c) => ({ at: c.position, item: SETTINGS_CTS.providers[Number(n)].item, count: Math.floor(SETTINGS_CTS.providers[Number(n)].stock / st.chests.length) })) : []));
    const spec: DemoSpec = { world, layout: cts.layout, landmark: 'Power-on', depots: cts.tracks.filter((t) => t.role === 'depot'), cars: SETTINGS_CTS.locomotives + SETTINGS_CTS.wagons, group: TRAIN_GROUP, records: [DEPOT_RECORD], interrupts: INTERRUPTS, label: 'CNSim CTS demo', stock };
    await assembleDemo(game, 'play', spec);
    await wait(1500);
    expect((await powerReport(game, 'play')).unpowered).toEqual([]);
    // the blueprint is taken before anything has run: processors keep in it whether they were running
    write('cts', await exportDemo(game, 'play', spec));
    await flickStartSwitch(game, 'play');
    // the requesters' chests are at the bottom of the loop (y > 150): 2000 wood and 2000 iron plates arrive
    const end = await until(game, 'play', (s) => total(s, (y) => y >= 150) >= 4000 && home(s) && s.tick > 8000, 60000);
    expect(total(end, (y) => y >= 150)).toBeGreaterThanOrEqual(4000);
    expect(home(end)).toBe(true);
  }, 600000);

  it('CTCS: books on random channels, loads, delivers and brings every train home', async () => {
    const world = new SimulationWorld();
    world.maxHistoryLength = 2;
    const c = ctcs.buildCtcs(world);
    const stock = Object.entries(c.providers).flatMap(([n]) => c.chests[Number(n)].map((chest) => ({ at: chest.position, item: 'wood', count: ctcs.SETTINGS_CTCS.providers[Number(n)] / c.chests[Number(n)].length })));
    const spec: DemoSpec = { world, layout: c.layout, landmark: 'Power-on', depots: c.tracks.filter((t) => t.role === 'depot'), cars: ctcs.SETTINGS_CTCS.locomotives + ctcs.SETTINGS_CTCS.wagons, group: ctcs.TRAIN_GROUP, records: [ctcs.DEPOT_RECORD], interrupts: ctcs.INTERRUPTS, label: 'CNSim CTCS demo', stock };
    await prepareDemoSurface(game, 'play2');
    await assembleDemo(game, 'play2', spec);
    await wait(1500);
    expect((await powerReport(game, 'play2')).unpowered).toEqual([]);
    write('ctcs', await exportDemo(game, 'play2', spec));
    await flickStartSwitch(game, 'play2');
    // the requesters' chests are at the bottom of the loop (y > 150): 1000 and 2000 wood arrive, and the trains come home
    const end = await until(game, 'play2', (s) => total(s, (y) => y >= 150) >= 3000 && home(s) && s.tick > 6000, 60000);
    expect(total(end, (y) => y >= 150)).toBeGreaterThanOrEqual(3000);
    expect(await errorsLater(game, 'play2', 6000)).toBe(0);
  }, 600000);

  /** The exported demo built again on a clean surface, powered and started. */
  async function again(name: string, surface: string) {
    await prepareDemoSurface(game, surface);
    const bp = fs.readFileSync(`showcases/${name}/demo.txt`, 'utf8').trim();
    const result = await deploy(game, surface, bp, { x: 50, y: 95 });
    expect(result.missing).toEqual([]);
    await lua(game, `local s=game.surfaces.${surface} local sub=s.find_entities_filtered{name="substation"}[1] local at=s.find_non_colliding_position("electric-energy-interface",sub.position,12,1) local e=s.create_entity{name="electric-energy-interface",position=at,force="player"} e.power_production=2000000 e.electric_buffer_size=1e11 e.energy=1e11`);
    await wait(1500);
    expect((await powerReport(game, surface)).unpowered).toEqual([]);
    await flickStartSwitch(game, surface);
  }

  it('builds the CTS demo blueprint again on a clean surface, and it works the same', async () => {
    await again('cts', 'again');
    const end = await until(game, 'again', (s) => total(s, (y) => y >= 150) >= 4000 && home(s) && s.tick > 8000, 80000);
    expect(total(end, (y) => y >= 150)).toBeGreaterThanOrEqual(4000);
  }, 900000);

  it('builds the CTCS demo blueprint again, and it works the same', async () => {
    await again('ctcs', 'again2');
    const end = await until(game, 'again2', (s) => total(s, (y) => y >= 150) >= 3000 && home(s) && s.tick > 6000, 80000);
    expect(total(end, (y) => y >= 150)).toBeGreaterThanOrEqual(3000);
    expect(await errorsLater(game, 'again2', 6000)).toBe(0);
  }, 900000);
});
