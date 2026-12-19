/**
 * A graphical Factorio client that joins a private test server, to take pictures with
 * `game.take_screenshot` (a headless server has nothing to draw with). It has its own configuration
 * and write folder inside the server's working folder: the player's own game, saves and settings
 * are not touched, and it uses the same mods as the server.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ChildProcess, spawn } from 'node:child_process';
import { GameServer } from './server.js';

export interface GameClient {
  /** The client's `script-output` folder, where the screenshots land. */
  output: string;
  stop(): Promise<void>;
}

export async function startClient(server: GameServer, size = { width: 1920, height: 1080 }): Promise<GameClient> {
  const home = path.join(server.folder, 'client');
  fs.rmSync(home, { recursive: true, force: true });
  fs.mkdirSync(path.join(home, 'write'), { recursive: true });
  const config = path.join(home, 'config.ini');
  fs.writeFileSync(config, `[path]\nread-data=${server.data}\nwrite-data=${path.join(home, 'write')}\n[graphics]\nfull-screen=false\n`);
  const child: ChildProcess = spawn(
    server.binary,
    ['--config', config, '--mod-directory', path.join(server.folder, 'mods'), '--mp-connect', `127.0.0.1:${server.gamePort}`, '--window-size', `${size.width}x${size.height}`, '--disable-audio'],
    { cwd: home, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, SteamAppId: '427520', SteamGameId: '427520' } }
  );
  let log = '';
  child.stdout!.on('data', (c) => (log += c.toString()));
  child.stderr!.on('data', (c) => (log += c.toString()));
  const exited = new Promise<void>((r) => child.once('exit', () => r()));
  // wait until the server sees the player
  const deadline = Date.now() + 120000;
  for (;;) {
    const reply = (await server.command('/sc rcon.print(#game.connected_players)')).trim();
    if (Number(reply) >= 1) break;
    if (child.exitCode !== null) throw new Error(`the client exited with ${child.exitCode}:\n${log.slice(-2000)}`);
    if (Date.now() > deadline) {
      child.kill('SIGKILL');
      throw new Error(`the client did not join in time:\n${log.slice(-2000)}`);
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return {
    output: path.join(home, 'write', 'script-output'),
    async stop() {
      child.kill('SIGINT');
      const timer = setTimeout(() => child.kill('SIGKILL'), 10000);
      await exited;
      clearTimeout(timer);
    }
  };
}
