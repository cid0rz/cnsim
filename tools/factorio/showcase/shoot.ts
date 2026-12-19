/**
 * Pictures and clips of the fCPU showcases, taken in a private game: the demo blueprint (the file
 * the player gets) is built on a clean surface, a graphical client joins the server, and
 * `game.take_screenshot` photographs it. Clips are made of one picture every few ticks, put
 * together with ffmpeg. Needs Factorio with the fCPU mod and ffmpeg.
 *
 *   SHOW=cts|ctcs  npx tsx tools/factorio/showcase/shoot.ts [still|clip|all]
 *
 * The result goes to docs/showcases/media/<show>/ (WebP pictures, MP4 clips).
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { GameServer, startServer } from '../server.js';
import { GameClient, startClient } from '../client.js';
import { fcpuMods } from '../mods.js';
import { prepareDemoSurface, flickStartSwitch } from './demo.js';
import { deploy, lua } from './dispatcher.js';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface Shooter {
  server: GameServer;
  client: GameClient;
  surface: string;
  /** One picture of a place on the surface; resolves when the file exists. */
  still(name: string, at: { x: number; y: number }, size: { w: number; h: number }, zoom: number): Promise<string>;
  /** Pictures at the same place every `every` ticks, as a clip; the game is stepped meanwhile. */
  clip(name: string, frames: number, every: number, follow: () => string, size: { w: number; h: number }, zoom: number): Promise<string>;
  stop(): Promise<void>;
}

/** Builds the demo blueprint on a clean surface, powers it, and joins a graphical client. */
export async function startShooting(demo: string, surface = 'shoot'): Promise<Shooter> {
  const server = await startServer({ folder: '.game-test/shoot', extraMods: fcpuMods() });
  await prepareDemoSurface(server, surface);
  const result = await deploy(server, surface, fs.readFileSync(demo, 'utf8').trim(), { x: 50, y: 95 });
  if (result.missing.length) throw new Error(`not built: ${result.missing.join(', ')}`);
  await lua(server, `local s=game.surfaces.${surface} local sub=s.find_entities_filtered{name="substation"}[1] local at=s.find_non_colliding_position("electric-energy-interface",sub.position,12,1) local e=s.create_entity{name="electric-energy-interface",position=at,force="player"} e.power_production=2000000 e.electric_buffer_size=1e11 e.energy=1e11 game.tick_paused=false`);
  const client = await startClient(server, { width: 1920, height: 1080 });
  await lua(server, `game.connected_players[1].teleport({60,100},"${surface}") rcon.print("ok")`);
  await wait(3000);
  let counter = 0;
  const shot = async (rel: string, at: { x: number; y: number }, size: { w: number; h: number }, zoom: number, extra = '') => {
    const file = path.join(client.output, rel);
    fs.rmSync(file, { force: true });
    await lua(server, `game.take_screenshot{player=game.connected_players[1],surface=game.surfaces.${surface},position={${at.x},${at.y}},resolution={${size.w},${size.h}},zoom=${zoom},path="${rel}",show_gui=false,show_entity_info=true,anti_alias=false,daytime=0${extra}} rcon.print("")`);
    for (let i = 0; i < 200 && !(fs.existsSync(file) && fs.statSync(file).size > 1000); i++) await wait(100);
    if (!fs.existsSync(file)) throw new Error(`no picture ${rel}`);
    await wait(150);
    return file;
  };
  return {
    server,
    client,
    surface,
    still: (name, at, size, zoom) => shot(`${name}.png`, at, size, zoom),
    async clip(name, frames, every, follow, size, zoom) {
      const dir = `clip-${name}`;
      fs.rmSync(path.join(client.output, dir), { recursive: true, force: true });
      await lua(server, 'game.tick_paused=true');
      for (let i = 0; i < frames; i++) {
        await lua(server, `game.ticks_to_run=${every}`);
        const before = Number(await lua(server, 'rcon.print(game.tick)'));
        for (let t = 0; t < 100; t++) {
          const now = Number(await lua(server, 'rcon.print(game.tick)'));
          if (now >= before + every || t === 99) break;
          await wait(20);
        }
        const where = JSON.parse(await lua(server, follow()));
        await shot(`${dir}/${String(i).padStart(4, '0')}.png`, where, size, zoom);
        counter++;
      }
      await lua(server, 'game.tick_paused=false');
      const out = path.join(client.output, `${name}.mp4`);
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', path.join(client.output, dir, '%04d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '26', '-preset', 'slow', out]);
      return out;
    },
    async stop() {
      void counter;
      await client.stop();
      await server.stop();
    }
  };
}

export { flickStartSwitch };
