/**
 * Photographs version 2 of the CTS and CTCS showcases in a private game, from their saves (make
 * them first: saves.shoot.ts):
 *
 *   SHOW=cts,ctcs npx vitest run --config docs/showcases/capture/shoot.config.mjs game
 *
 * A graphical client joins the server, the switch Run continuously is turned on, and the pictures
 * and clips go to docs/showcases/media/<show>/ as WebP and MP4. ONLY=stills,loading takes a part.
 */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';
import '../../../src/plugins/index.js';
import { SimulationWorld } from '../../../src/core/engine/simulation-world.js';
import { ensureFcpu } from '../../../src/plugins/fcpu/builtin.js';
import { buildCts2, SETTINGS_CTS2 } from '../../../src/minigame/showcase/cts-2.js';
import { buildCtcs2, SETTINGS_CTCS2 } from '../../../src/minigame/showcase/ctcs-2.js';
import { CONTROL_LANDMARK, SWITCHES } from '../../../src/minigame/showcase/v2.js';
import { Point } from '../../../src/minigame/showcase/rail-layout.js';
import { Shooter, startShooting } from '../../../tools/factorio/showcase/shoot.js';
import { lua } from '../../../tools/factorio/showcase/dispatcher.js';

const shows = (process.env.SHOW ?? '').split(',');
const only = (process.env.ONLY ?? '').split(',').filter(Boolean);
const want = (what: string) => !only.length || only.includes(what);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** PNG to WebP, and where it goes. */
function keep(file: string, out: string, name: string) {
  fs.mkdirSync(out, { recursive: true });
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-c:v', 'libwebp', '-quality', '82', `${out}/${name}.webp`]);
}
const keepClip = (file: string, out: string, name: string) => {
  fs.mkdirSync(out, { recursive: true });
  fs.copyFileSync(file, `${out}/${name}.mp4`);
};

/** Waits, with the game running fast, until Lua prints "yes", then stops it for careful steps. */
async function until(s: Shooter, lines: string, ms = 240000) {
  await lua(s.server, 'game.tick_paused=false game.speed=8');
  const end = Date.now() + ms;
  while ((await lua(s.server, lines)) !== 'yes') {
    if (Date.now() > end) throw new Error(`waited for too long: ${lines}`);
    await wait(300);
  }
  await lua(s.server, 'game.speed=1 game.tick_paused=true');
}

const fixed = (p: Point) => () => `rcon.print(helpers.table_to_json({x=${p.x},y=${p.y}}))`;

it.each(['cts', 'ctcs'] as const)('%s pictures and clips', { timeout: 2400000 }, async (show) => {
  if (!shows.includes(show)) return;
  ensureFcpu();
  const world = new SimulationWorld();
  let providers: Point[];
  let requesters: Point[];
  let room: Point;
  if (show === 'cts') {
    const c = buildCts2(world);
    providers = Object.keys(SETTINGS_CTS2.providers).map((n) => c.stations[Number(n)].stop.position);
    requesters = Object.keys(SETTINGS_CTS2.requesters).map((n) => c.stations[Number(n)].stop.position);
    room = SETTINGS_CTS2.room;
  } else {
    const c = buildCtcs2(world);
    providers = Object.keys(SETTINGS_CTCS2.providers).map((n) => c.providerStops[Number(n)].position);
    requesters = Object.keys(SETTINGS_CTCS2.requesters).map((n) => c.requesterStops[Number(n)].position);
    room = SETTINGS_CTCS2.room;
  }
  const marker = [...world.entities.values()].find((e) => e.name === 'constant-combinator' && e.customName === CONTROL_LANDMARK)!;
  const s = await startShooting(`saves/cnsim-${show}-2.zip`, `.game-test/shoot-${show}`);
  const out = `docs/showcases/media/${show}`;
  try {
    // cheat mode comes with joining the save
    expect(await lua(s.server, 'rcon.print(tostring(game.connected_players[1].cheat_mode))')).toBe('true');
    const at = JSON.parse(await lua(s.server, `for _,c in pairs(game.surfaces.nauvis.find_entities_filtered{name="constant-combinator"}) do if (c.combinator_description or ""):find("^${CONTROL_LANDMARK}\\n") then rcon.print(helpers.table_to_json(c.position)) end end`)) as Point;
    const off = { x: at.x - marker.position.x, y: at.y - marker.position.y };
    const P = (p: Point, dx = 0, dy = 0) => ({ x: p.x + off.x + dx, y: p.y + off.y + dy });
    const depot = P({ x: -28, y: 92 });
    if (want('stills')) {
      keep(await s.still('overview', P({ x: 74, y: 100 }), { w: 2300, h: 2200 }, 0.25), out, 'overview');
      keep(await s.still('control', P(marker.position, 13, -2), { w: 1500, h: 700 }, 1.5), out, 'control');
      keep(await s.still('provider', P(providers[0], -14, -6), { w: 1900, h: 900 }, 1), out, 'provider');
      keep(await s.still('requester', P(requesters[0], 14, 6), { w: 1900, h: 900 }, 1), out, 'requester');
      keep(await s.still('depot', depot, { w: 1900, h: 1600 }, 0.75), out, 'depot');
      keep(await s.still('circuit', P(room, 8, 8), { w: 1900, h: 1300 }, 0.9), out, 'circuit');
    }
    await lua(s.server, `for _,c in pairs(game.surfaces.nauvis.find_entities_filtered{name="constant-combinator"}) do if (c.combinator_description or ""):find("^${SWITCHES.cycle}\\nSwitch") then c.get_or_create_control_behavior().enabled=true end end rcon.print("")`);
    const moving = `local n=0 for _,t in ipairs(game.train_manager.get_trains{surface=game.surfaces.nauvis}) do if t.state~=defines.train_state.wait_station then n=n+1 storage.go=t end end rcon.print(n>0 and "yes" or "no")`;
    await until(s, moving);
    if (want('dispatch')) keepClip(await s.clip('dispatch', 100, 10, fixed(depot), { w: 1280, h: 960 }, 0.4), out, 'dispatch');
    if (want('delivery')) {
      await until(s, moving);
      keepClip(await s.clip('delivery', 90, 30, () => 'rcon.print(helpers.table_to_json(storage.go.front_stock.position))', { w: 1280, h: 720 }, 0.5), out, 'delivery');
    }
    if (want('loading')) {
      // a train that has just stopped at a provider, whichever the game serves first
      const look = providers.map((p, i) => `do local st=game.surfaces.nauvis.find_entities_filtered{name="train-stop",position={${P(p).x},${P(p).y}},radius=2}[1] local t=st and st.get_stopped_train() if t and t.get_item_count()<100 then storage.at=${i + 1} end end`).join(' ');
      await until(s, `storage.at=nil ${look} rcon.print(storage.at and "yes" or "no")`);
      const n = Number(await lua(s.server, 'rcon.print(storage.at)')) - 1;
      keepClip(await s.clip('loading', 60, 8, fixed(P(providers[n], -14, -3)), { w: 1280, h: 560 }, 1), out, 'loading');
    }
    if (want('robots')) {
      // robots in the air over a requester's chests, taking the goods back
      // at the save's speed they are hardly seen: slow ones for this clip only
      await lua(s.server, 'game.forces.player.worker_robots_speed_modifier=0.5 rcon.print("")');
      const look = requesters.map((p, i) => `if game.surfaces.nauvis.count_entities_filtered{name="logistic-robot",position={${P(p, 14, 4).x},${P(p, 14, 4).y}},radius=16}>3 then storage.at=${i + 1} end`).join(' ');
      await until(s, `storage.at=nil ${look} rcon.print(storage.at and "yes" or "no")`, 400000);
      const n = Number(await lua(s.server, 'rcon.print(storage.at)')) - 1;
      keepClip(await s.clip('robots', 90, 8, fixed(P(requesters[n], 14, 4)), { w: 1280, h: 720 }, 1), out, 'robots');
    }
    if (want('round')) keepClip(await s.clip('round', 60, 50, fixed(P({ x: 90, y: 100 })), { w: 1280, h: 1400 }, 0.2), out, 'round');
  } finally {
    await s.stop();
  }
});
