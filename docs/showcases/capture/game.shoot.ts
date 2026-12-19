/**
 * Photographs the CTS and CTCS demos in a private game (SHOW=cts or SHOW=ctcs, or both):
 *
 *   SHOW=cts npx vitest run --config docs/showcases/capture/shoot.config.mjs
 *
 * The demo blueprint (showcases/<show>/demo.txt) is built on a clean surface, a graphical client
 * joins the server, and the pictures and clips go to docs/showcases/media/<show>/ as WebP and MP4.
 */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { it } from 'vitest';
import '../../../src/plugins/index.js';
import { SimulationWorld } from '../../../src/core/engine/simulation-world.js';
import { ensureFcpu } from '../../../src/plugins/fcpu/builtin.js';
import { buildCts } from '../../../src/minigame/showcase/cts.js';
import { buildCtcs } from '../../../src/minigame/showcase/ctcs.js';
import { Point } from '../../../src/minigame/showcase/rail-layout.js';
import { Shooter, startShooting } from '../../../tools/factorio/showcase/shoot.js';
import { flickStartSwitch } from '../../../tools/factorio/showcase/demo.js';
import { lua } from '../../../tools/factorio/showcase/dispatcher.js';

const shows = (process.env.SHOW ?? '').split(',');
/** ONLY=loading,delivery (or stills) takes just those. */
const only = (process.env.ONLY ?? '').split(',').filter(Boolean);
const want = (what: string) => !only.length || only.includes(what);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The first locomotive of the game, as Lua: its position as JSON. */
const follow = (surface: string, n = 1) => `local t=game.train_manager.get_trains{surface=game.surfaces.${surface}} table.sort(t,function(a,b) return a.id<b.id end) local p=t[${n}].front_stock.position rcon.print(helpers.table_to_json(p))`;

async function offsetOf(s: Shooter, world: SimulationWorld): Promise<(p: Point) => Point> {
  const landmark = [...world.entities.values()].find((e) => (e.customName ?? '') === 'Power-on')!;
  const at = JSON.parse(await lua(s.server, `for _,c in pairs(game.surfaces.${s.surface}.find_entities_filtered{name="constant-combinator"}) do if (c.combinator_description or ""):find("^Power%-on\\n") then rcon.print(helpers.table_to_json(c.position)) end end`)) as Point;
  const off = { x: at.x - landmark.position.x, y: at.y - landmark.position.y };
  return (p) => ({ x: p.x + off.x, y: p.y + off.y });
}

/** PNG to WebP, and where it goes. */
function keep(file: string, out: string, name: string) {
  fs.mkdirSync(out, { recursive: true });
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-c:v', 'libwebp', '-quality', '82', `${out}/${name}.webp`]);
}
const keepClip = (file: string, out: string, name: string) => {
  fs.mkdirSync(out, { recursive: true });
  fs.copyFileSync(file, `${out}/${name}.mp4`);
};

/** Waits (the game running fast) until `done` holds for what Lua prints, then steps carefully. */
async function until(s: Shooter, lines: string, done: (r: string) => boolean, ms = 240000) {
  await lua(s.server, 'game.tick_paused=false game.speed=10');
  const end = Date.now() + ms;
  for (;;) {
    const r = await lua(s.server, lines);
    if (done(r)) break;
    if (Date.now() > end) throw new Error(`waited for too long: ${r}`);
    await wait(400);
  }
  await lua(s.server, 'game.speed=1 game.tick_paused=true');
}

it.skipIf(!shows.includes('cts'))('CTS pictures and clips', async () => {
  ensureFcpu();
  const world = new SimulationWorld();
  const cts = buildCts(world);
  const s = await startShooting('showcases/cts/demo.txt');
  const out = 'docs/showcases/media/cts';
  try {
    const P = await offsetOf(s, world);
    const view = (p: Point, dx = 0, dy = 0) => P({ x: p.x + dx, y: p.y + dy });
    if (want('stills')) {
    keep(await s.still('overview', P({ x: 90, y: 100 }), { w: 2000, h: 2200 }, 0.25), out, 'overview');
    keep(await s.still('provider', view(cts.stations[4].stop.position, -14, -6), { w: 1900, h: 900 }, 1), out, 'provider');
    keep(await s.still('requester', view(cts.stations[2].stop.position, 14, 6), { w: 1900, h: 900 }, 1), out, 'requester');
    keep(await s.still('depot', P({ x: -28, y: 92 }), { w: 1900, h: 1500 }, 0.75), out, 'depot');
    keep(await s.still('circuit', P({ x: -42, y: 86 }), { w: 1900, h: 1100 }, 1), out, 'circuit');
    }
    // start it, and follow a train all the way round
    await flickStartSwitch(s.server, s.surface);
    await wait(500);
    await lua(s.server, 'game.speed=10');
    await until(s, `local n=0 for _,t in ipairs(game.train_manager.get_trains{surface=game.surfaces.${s.surface}}) do if t.state~=defines.train_state.wait_station then n=n+1 end end rcon.print(n)`, (r) => Number(r) > 0);
    if (want('delivery')) keepClip(await s.clip('delivery', 110, 45, () => follow(s.surface), { w: 1280, h: 720 }, 0.5), out, 'delivery');
    // loading: the camera at provider 4 until a train stands there
    const stop = cts.stations[4].stop;
    const here = view(stop.position, -14, -3);
    if (want('loading')) {
    await until(s, `local st=game.surfaces.${s.surface}.find_entities_filtered{name="train-stop",position={${view(stop.position).x},${view(stop.position).y}},radius=2}[1] rcon.print(st and st.get_stopped_train() and "yes" or "no")`, (r) => r === 'yes', 600000);
    keepClip(await s.clip('loading', 120, 8, () => `rcon.print(helpers.table_to_json({x=${here.x},y=${here.y}}))`, { w: 1280, h: 560 }, 1), out, 'loading');
    }
  } finally {
    await s.stop();
  }
});

it.skipIf(!shows.includes('ctcs'))('CTCS pictures and clips', async () => {
  ensureFcpu();
  const world = new SimulationWorld();
  const c = buildCtcs(world);
  const s = await startShooting('showcases/ctcs/demo.txt');
  const out = 'docs/showcases/media/ctcs';
  try {
    const P = await offsetOf(s, world);
    if (want('stills')) {
      keep(await s.still('overview', P({ x: 90, y: 100 }), { w: 2000, h: 2200 }, 0.25), out, 'overview');
      keep(await s.still('depot', P({ x: -28, y: 92 }), { w: 1900, h: 1600 }, 0.75), out, 'depot');
      keep(await s.still('provider', P({ x: c.providerStops[7].position.x - 10, y: c.providerStops[7].position.y - 6 }), { w: 1900, h: 900 }, 1), out, 'provider');
      keep(await s.still('requester', P({ x: c.requesterStops[1].position.x + 10, y: c.requesterStops[1].position.y + 6 }), { w: 1900, h: 900 }, 1), out, 'requester');
      // the servers: the middle of their parts
      const parts = [c.main, c.key, c.depot];
      const mid = { x: parts.reduce((a, e) => a + e.position.x, 0) / parts.length, y: parts.reduce((a, e) => a + e.position.y, 0) / parts.length };
      keep(await s.still('circuit', P(mid), { w: 1900, h: 1000 }, 1), out, 'circuit');
    }
    await flickStartSwitch(s.server, s.surface);
    await wait(500);
    // the trains leaving the depot at the start of a round
    await until(s, `local n=0 for _,t in ipairs(game.train_manager.get_trains{surface=game.surfaces.${s.surface}}) do if t.state~=defines.train_state.wait_station then n=n+1 end end rcon.print(n)`, (r) => Number(r) > 0, 600000);
    if (want('dispatch')) keepClip(await s.clip('dispatch', 100, 10, () => `rcon.print(helpers.table_to_json({x=${P({ x: -28, y: 92 }).x},y=${P({ x: -28, y: 92 }).y}}))`, { w: 1280, h: 960 }, 0.4), out, 'dispatch');
    if (want('delivery')) {
      // one of the trains that set off, not one that waits its turn at the depot
      await lua(s.server, `for _,t in ipairs(game.train_manager.get_trains{surface=game.surfaces.${s.surface}}) do if t.state~=defines.train_state.wait_station then storage.go=t end end rcon.print(tostring(storage.go~=nil))`);
      keepClip(await s.clip('delivery', 70, 70, () => `rcon.print(helpers.table_to_json(storage.go.front_stock.position))`, { w: 1280, h: 720 }, 0.5), out, 'delivery');
    }
    if (want('loading')) {
      // whichever provider gets a train first: the dice of the game choose
      const stops = [7, 8].map((n) => c.providerStops[n].position);
      const look = stops.map((p) => { const at = P(p); return `do local st=game.surfaces.${s.surface}.find_entities_filtered{name="train-stop",position={${at.x},${at.y}},radius=2}[1] local t=st and st.get_stopped_train() if t and t.get_item_count("wood")<400 then found=${stops.indexOf(p) + 1} end end`; });
      await lua(s.server, 'game.speed=1 game.tick_paused=true rcon.print("")');
      let found = 0;
      for (let i = 0; i < 2000 && !found; i++) {
        await lua(s.server, 'game.ticks_to_run=30');
        await wait(60);
        found = Number(await lua(s.server, `local found=0 ${look.join(' ')} rcon.print(found)`));
      }
      if (!found) throw new Error('no train reached a provider');
      const here = P({ x: stops[found - 1].x - 14, y: stops[found - 1].y - 3 });
      keepClip(await s.clip('loading', 60, 16, () => `rcon.print(helpers.table_to_json({x=${here.x},y=${here.y}}))`, { w: 1280, h: 560 }, 1), out, 'loading');
    }
    if (want('round')) keepClip(await s.clip('round', 60, 50, () => `rcon.print(helpers.table_to_json({x=${P({ x: 90, y: 100 }).x},y=${P({ x: 90, y: 100 }).y}}))`, { w: 1280, h: 1400 }, 0.2), out, 'round');
  } finally {
    await s.stop();
  }
});
