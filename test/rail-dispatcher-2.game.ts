import { it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import { GameServer } from '../tools/factorio/server.js';
import { deploy, lua, originOf, snapshot, Snapshot } from '../tools/factorio/showcase/dispatcher.js';
import { assemble2, exportDemo, exportKitPart, kitParts, MIDDLE_V2, prepareSurface2 } from '../tools/factorio/showcase/dispatcher2.js';
import { Dispatcher2, SETTINGS_V2 } from '../src/minigame/showcase/rail-dispatcher-2.js';
import { Point } from '../src/minigame/showcase/rail-layout.js';

export const FOLDER_V2 = 'showcases/rail-dispatcher-2';

/**
 * Rail dispatcher 2.0 with real trains (part of `npm run game-test`): the handed-out demo is built
 * on an empty surface and left to run, and every part of the kit is built on its own.
 * `npm run showcase` writes those files anew from the generator first.
 */
export function railDispatcher2Tests(context: () => GameServer) {
  let game: GameServer;
  let dispatcher: Dispatcher2;
  let origin: Point;
  let seen: Snapshot;
  const requesters = Object.entries(SETTINGS_V2.requesters);

  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const read = (file: string) => fs.readFileSync(`${FOLDER_V2}/${file}.txt`, 'utf8').trim();
  const look = async () => {
    seen = await snapshot(game, 'play2', dispatcher, origin);
    const busy: string[] = [];
    for (const t of seen.trains) {
      expect(t.manual, 'a train left automatic mode').toBe(false);
      expect(t.state, `train at ${t.at} going to ${t.to}`).not.toBe('no_path');
      if (t.to !== 'Depot') busy.push(t.to);
    }
    expect(new Set(busy).size, `two trains for one station: ${busy}`).toBe(busy.length);
    return seen;
  };
  const home = (s: Snapshot) => s.trains.every((t) => t.state === 'wait_station' && t.at === 'Depot' && !Object.keys(t.cargo).length);
  const filled = (s: Snapshot) => requesters.every(([id, w]) => (s.stock[id]?.[w.item] ?? 0) > w.want - SETTINGS_V2.minLoad);
  /** Watches until `done`, for at most that much game time. */
  const until = async (done: (s: Snapshot) => boolean, ticks: number) => {
    let now = await look();
    const deadline = now.tick + ticks;
    while (!done(now)) {
      if (now.tick > deadline) throw new Error(`not done in ${ticks} ticks: ${JSON.stringify(now)}`);
      await wait(150);
      now = await look();
    }
    return now;
  };
  const total = (s: Snapshot, item: string) =>
    Object.values(s.stock).reduce((sum, x) => sum + (x[item] ?? 0), 0) + s.trains.reduce((sum, t) => sum + (t.cargo[item] ?? 0), 0);
  const at = (p: Point) => ({ x: p.x + origin.x, y: p.y + origin.y });
  /** Empties, then optionally fills, the chests of a station. */
  const setStock = async (id: string, item = 'iron-plate', count = 0) => {
    const chests = dispatcher.stations[id].chests.map((c) => at(c.position));
    await lua(
      game,
      `local chests=helpers.json_to_table([==[${JSON.stringify(chests)}]==]) for i,c in ipairs(chests) do
local inv=game.surfaces.play2.find_entity("steel-chest",c).get_inventory(defines.inventory.chest) inv.clear()
local n=math.floor(${count}/#chests)+((i-1)<(${count}%#chests) and 1 or 0) if n>0 then inv.insert{name="${item}",count=n} end end`
    );
  };

  beforeAll(async () => {
    game = context();
    await game.command('/cnsim-resume'); // earlier cases leave ticks paused
    await prepareSurface2(game, 'assembly2');
    dispatcher = await assemble2(game, 'assembly2');
    if (process.env.GAME_WRITE_SHOWCASE === '1') {
      fs.mkdirSync(`${FOLDER_V2}/kit`, { recursive: true });
      fs.writeFileSync(`${FOLDER_V2}/demo.txt`, (await exportDemo(game, 'assembly2', dispatcher)) + '\n');
      for (const part of kitParts()) fs.writeFileSync(`${FOLDER_V2}/kit/${part.file}.txt`, (await exportKitPart(game, 'assembly2', part)) + '\n');
    }
    await lua(game, 'game.delete_surface("assembly2")');
  }, 180000);
  afterAll(async () => {
    await lua(game, 'game.speed=1');
  });

  it('builds every part of the kit on its own', { timeout: 120000 }, async () => {
    for (const part of kitParts()) {
      await prepareSurface2(game, 'kit');
      const result = await deploy(game, 'kit', read(`kit/${part.file}`), MIDDLE_V2);
      expect(result.listed, part.file).toBeGreaterThan(10);
      expect(result.missing, part.file).toEqual([]);
      expect(result.built, part.file).toBe(result.listed);
    }
    await lua(game, 'game.delete_surface("kit")');
  });

  it('builds the demo from its blueprint on an empty surface', { timeout: 120000 }, async () => {
    await prepareSurface2(game, 'play2');
    const result = await deploy(game, 'play2', read('demo'), MIDDLE_V2);
    expect(result.missing).toEqual([]);
    expect(result.built).toBe(result.listed);
    origin = await originOf(game, 'play2', dispatcher.office);
    const start = await look();
    expect(start.trains.length).toBe(3);
    for (const [id, p] of Object.entries(SETTINGS_V2.providers)) expect(start.stock[id][p.item], id).toBe(p.stock);
    await lua(game, 'game.speed=16');
  });

  it('has power for everything', async () => {
    const dark = await lua(
      game,
      `local s=game.surfaces.play2 local out={} for _,e in pairs(s.find_entities_filtered{force="player"}) do
if e.status==defines.entity_status.no_power then out[#out+1]=e.name.." "..e.position.x..","..e.position.y end end rcon.print(#out.." "..table.concat(out,"; "))`
    );
    expect(dark.trim()).toBe('0');
  });

  it('delivers every request exactly, as in the simulator', { timeout: 200000 }, async () => {
    const first = seen;
    const end = await until((s) => home(s) && filled(s), 30000);
    console.log(`2.0: every request filled and the trains home ${end.tick - first.tick} ticks after the start`);
    expect(requesters.map(([id, w]) => end.stock[id][w.item])).toEqual([120, 80, 60, 100]);
    expect(Object.entries(SETTINGS_V2.providers).map(([id, p]) => end.stock[id][p.item])).toEqual([120, 120, 60, 140]);
    for (const [, p] of Object.entries(SETTINGS_V2.providers)) expect(total(end, p.item), p.item).toBe(total(first, p.item));
  });

  it('keeps serving when requesters are emptied again', { timeout: 300000 }, async () => {
    for (let round = 0; round < 3; round++) {
      for (const [id, p] of Object.entries(SETTINGS_V2.providers)) await setStock(id, p.item, 400);
      for (const [id] of requesters) await setStock(id);
      await wait(100);
      const end = await until((s) => home(s) && filled(s), 30000);
      expect(requesters.map(([id, w]) => end.stock[id][w.item])).toEqual([120, 80, 60, 100]);
    }
  });

  it('empties a train at the dump if it waits at a depot with cargo', { timeout: 120000 }, async () => {
    await until(home, 10000);
    await lua(game, `local w=game.train_manager.get_trains{surface=game.surfaces.play2}[1].carriages[3] w.get_inventory(defines.inventory.cargo_wagon).insert{name="steel-plate",count=12}`);
    await until((s) => (s.stock.dump?.['steel-plate'] ?? 0) === 12 && home(s), 20000);
  });

  it('moves a half-loaded train on after a time when its provider runs dry', { timeout: 120000 }, async () => {
    await until(home, 10000);
    const timeout = at(dispatcher.stations.A.settings.timeout!.position);
    await lua(
      game,
      `local c=game.surfaces.play2.find_entity("constant-combinator",{${timeout.x},${timeout.y}})
c.get_control_behavior().get_section(1).set_slot(1,{value={type="virtual",name="signal-alert",quality="normal"},min=600})`
    );
    await setStock('A', 'iron-plate', 400);
    await setStock('W');
    // empty the provider as soon as some of the load is aboard
    await until((s) => s.trains.some((t) => t.at === 'A Load' && (t.cargo['iron-plate'] ?? 0) >= 8), 20000);
    await setStock('A');
    const end = await until(home, 20000);
    const arrived = end.stock.W?.['iron-plate'] ?? 0;
    expect(arrived).toBeGreaterThanOrEqual(8);
    expect(arrived).toBeLessThan(80);
  });
}
