import { it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import { GameServer } from '../tools/factorio/server.js';
import { assemble, deploy, exportShowcase, lua, originOf, prepareSurface, snapshot, Snapshot } from '../tools/factorio/showcase/dispatcher.js';
import { Dispatcher, SETTINGS } from '../src/minigame/showcase/rail-dispatcher.js';
import { Point } from '../src/minigame/showcase/rail-layout.js';

export const BLUEPRINT_FILE = 'showcases/rail-dispatcher/blueprint.txt';

/**
 * The rail dispatcher showcase with real trains (part of `npm run game-test`): the handed-out
 * blueprint is built on an empty surface and left to run. `npm run showcase` writes that file anew
 * from the generator first.
 */
export function railDispatcherTests(context: () => GameServer) {
  let game: GameServer;
  let dispatcher: Dispatcher;
  let origin: Point;
  const seen: Snapshot[] = [];
  const REQUESTERS = Object.entries(SETTINGS.targets).flatMap(([id, wanted]) => Object.entries(wanted).filter(([, n]) => n > 0).map(([item, target]) => ({ id, item, target })));

  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const look = async () => {
    const now = await snapshot(game, 'play', dispatcher, origin);
    seen.push(now);
    for (const t of now.trains) {
      expect(t.manual, 'a train left automatic mode').toBe(false);
      expect(t.state, `train at ${t.at} going to ${t.to}`).not.toBe('no_path');
    }
    const [a, b] = now.trains;
    if (a.to !== 'Depot') expect(a.to, 'both trains have the same destination').not.toBe(b.to);
    return now;
  };
  const settled = (s: Snapshot, requesters = REQUESTERS) =>
    s.trains.every((t) => t.state === 'wait_station' && t.at === 'Depot' && !Object.keys(t.cargo).length) &&
    requesters.every((r) => (s.stock[r.id][r.item] ?? 0) > r.target - SETTINGS.minLoad);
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
  /** Empties, then optionally fills, the chests of a station. */
  const setStock = async (id: string, item?: string, count = 0) => {
    const chests = dispatcher.stations[id].chests.map((c) => ({ x: c.position.x + origin.x, y: c.position.y + origin.y }));
    await lua(
      game,
      `local chests=helpers.json_to_table([==[${JSON.stringify(chests)}]==]) for i,c in ipairs(chests) do
local inv=game.surfaces.play.find_entity("steel-chest",c).get_inventory(defines.inventory.chest) inv.clear()
local n=math.floor(${count}/#chests)+((i-1)<(${count}%#chests) and 1 or 0) if n>0 then inv.insert{name="${item ?? 'iron-plate'}",count=n} end end`
    );
  };

  beforeAll(async () => {
    game = context();
    await game.command('/cnsim-resume'); // earlier cases leave ticks paused
    await prepareSurface(game, 'assembly');
    const built = await assemble(game, 'assembly');
    dispatcher = built.dispatcher;
    if (process.env.GAME_WRITE_SHOWCASE === '1') fs.writeFileSync(BLUEPRINT_FILE, (await exportShowcase(game, 'assembly', dispatcher)) + '\n');
    await lua(game, 'game.delete_surface("assembly")');
  }, 120000);
  afterAll(async () => {
    await lua(game, 'game.speed=1');
  });

  it('builds from the blueprint on an empty surface', { timeout: 60000 }, async () => {
    await prepareSurface(game, 'play');
    const result = await deploy(game, 'play', fs.readFileSync(BLUEPRINT_FILE, 'utf8').trim());
    expect(result.built).toBe(result.listed);
    origin = await originOf(game, 'play', dispatcher);
    const start = await look();
    expect(start.trains.length).toBe(2);
    for (const [id, s] of Object.entries(SETTINGS.stock)) expect(start.stock[id][s.item], id).toBe(s.count);
    await lua(game, 'game.speed=16');
  });

  it('brings every requester what it asks for and sends the trains home', { timeout: 120000 }, async () => {
    const first = seen[0];
    const end = await until((s) => settled(s), 20000);
    for (const r of REQUESTERS) expect(end.stock[r.id][r.item], `${r.id} ${r.item}`).toBeLessThanOrEqual(r.target + 4);
    for (const item of ['iron-plate', 'copper-plate']) expect(total(end, item), item).toBe(total(first, item));
  });

  it('keeps serving when requesters are emptied again and providers are refilled', { timeout: 200000 }, async () => {
    for (let round = 0; round < 4; round++) {
      await setStock('A', 'iron-plate', 200);
      await setStock('B', 'copper-plate', 200);
      await setStock('C', 'iron-plate', 160);
      for (const id of ['W', 'X', 'Y']) await setStock(id);
      await wait(100);
      await until((s) => settled(s), 20000);
    }
  });

  it('waits while there is nothing to deliver and takes up again', { timeout: 120000 }, async () => {
    for (const id of ['A', 'B', 'C']) await setStock(id);
    await setStock('X');
    const quiet = await until((s) => s.tick > 0 && settled(s, []), 4000);
    await until((s) => s.tick > quiet.tick + 1200, 3000);
    expect(seen[seen.length - 1].trains.every((t) => t.at === 'Depot')).toBe(true);
    await setStock('B', 'copper-plate', 120);
    await until((s) => settled(s, REQUESTERS.filter((r) => r.id === 'X')), 12000);
  });
}
