import fs from 'node:fs';
import net from 'node:net';
import dgram from 'node:dgram';
import path from 'node:path';
import crypto from 'node:crypto';
import { ChildProcess, execFileSync, spawn } from 'node:child_process';
import { Rcon } from './rcon.js';
import { installCandidates } from './assets.js';

const PROJECT = path.resolve(import.meta.dirname, '..', '..');
// Everything the test server reads or writes lives in its working folder inside the project:
// the player's saves and mods are never touched.
const MOD = path.join(PROJECT, 'factorio-mod', 'cnsim-bridge');
/** The test commands, laid over the test server's own copy of the mod. */
const TEST_RUNNER = path.join(PROJECT, 'factorio-mod', 'test-runner');

export function findFactorio(): { root: string; binary: string } {
  const roots = installCandidates();
  const binaries = ['bin/x64/factorio', 'bin/x64/factorio.exe', 'MacOS/factorio'];
  for (const root of roots) {
    const binary = binaries.map((b) => path.join(root, b)).find((b) => fs.existsSync(b));
    if (binary) return { root, binary };
  }
  throw new Error(`Factorio not found. Set FACTORIO_PATH to the game folder.\nTried:\n  ${roots.join('\n  ')}`);
}

const freeTcpPort = () =>
  new Promise<number>((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });

/** A UDP port nobody on this computer is using right now. */
export const freeUdpPort = () =>
  new Promise<number>((resolve, reject) => {
    const s = dgram.createSocket('udp4');
    s.once('error', reject);
    s.bind(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

export interface GameServer {
  /** The server's game port and its working folder, for a graphical client that joins it. */
  gamePort: number;
  folder: string;
  /** The Factorio binary and its data folder. */
  binary: string;
  data: string;
  /** Runs one operation of the cnsim-bridge mod and returns its JSON reply. */
  call<T = any>(op: string, args?: Record<string, unknown>): Promise<T>;
  /** Types a command on the server console. */
  command(text: string): Promise<string>;
  stop(): Promise<void>;
}

export interface ServerOptions {
  /** Local UDP port the game listens on for the mod (`--enable-lua-udp`), as in a player's game. */
  udpPort?: number;
  /** Working folder, so that two servers do not share one. */
  folder?: string;
  /** The mod exactly as players get it, without the test commands (so `call` does not work). */
  released?: boolean;
  /** Mods of the player's own folder to copy in as well, by file name (a private copy: the originals stay as they are). */
  extraMods?: string[];
  /** A save to start from instead of a new map. */
  save?: string;
  /** Without the bridge mod: for making a save that a player opens with no more than their own mods. */
  bare?: boolean;
}

/** Starts a private headless Factorio server (localhost only, installed expansions + cnsim-bridge). */
export async function startServer(options: ServerOptions = {}): Promise<GameServer> {
  const WORK = path.join(PROJECT, options.folder ?? '.game-test');
  const { root, binary } = findFactorio();
  const data = fs.existsSync(path.join(root, 'data')) ? path.join(root, 'data') : path.join(root, 'Resources', 'data');

  fs.rmSync(WORK, { recursive: true, force: true });
  fs.mkdirSync(path.join(WORK, 'write'), { recursive: true });
  fs.mkdirSync(path.join(WORK, 'mods'), { recursive: true });
  if (!options.bare) fs.cpSync(MOD, path.join(WORK, 'mods', 'cnsim-bridge'), { recursive: true });
  if (!options.bare && !options.released) fs.cpSync(TEST_RUNNER, path.join(WORK, 'mods', 'cnsim-bridge'), { recursive: true });
  for (const file of options.extraMods ?? []) {
    // a private copy made for this game version: only its info.json says another one
    const from = path.join(process.env.HOME ?? '', '.factorio', 'mods', file);
    const unpacked = path.join(WORK, 'unpacked');
    fs.rmSync(unpacked, { recursive: true, force: true });
    fs.mkdirSync(unpacked, { recursive: true });
    execFileSync('unzip', ['-q', from, '-d', unpacked]);
    const folder = fs.readdirSync(unpacked)[0];
    const info = path.join(unpacked, folder, 'info.json');
    fs.writeFileSync(info, fs.readFileSync(info, 'utf8').replace(/"factorio_version"\s*:\s*"[^"]*"/, '"factorio_version": "2.1"'));
    fs.cpSync(path.join(unpacked, folder), path.join(WORK, 'mods', folder), { recursive: true });
    fs.rmSync(unpacked, { recursive: true, force: true });
  }
  const config = path.join(WORK, 'config.ini');
  fs.writeFileSync(config, `[path]\nread-data=${data}\nwrite-data=${path.join(WORK, 'write')}\n`);
  const settings = path.join(WORK, 'server-settings.json');
  fs.writeFileSync(
    settings,
    JSON.stringify({
      name: 'cnsim-test',
      description: 'CNSim automated tests',
      tags: [],
      max_players: 1,
      visibility: { public: false, lan: false },
      require_user_verification: false,
      auto_pause: false,
      autosave_interval: 0,
      non_blocking_saving: false
    })
  );

  const common = ['--config', config, '--mod-directory', path.join(WORK, 'mods'), '--disable-audio'];
  const save = path.join(WORK, 'test.zip');
  if (options.save) fs.copyFileSync(options.save, save);
  else execFileSync(binary, [...common, '--create', save], { cwd: WORK, stdio: 'pipe', timeout: 90000 });

  const password = crypto.randomBytes(18).toString('hex');
  const rconPort = await freeTcpPort();
  const gamePort = await freeTcpPort();
  const child: ChildProcess = spawn(
    binary,
    [...common, '--start-server', save, '--server-settings', settings, '--bind', `127.0.0.1:${gamePort}`, '--rcon-bind', `127.0.0.1:${rconPort}`, '--rcon-password', password, ...(options.udpPort ? ['--enable-lua-udp', String(options.udpPort)] : [])],
    { cwd: WORK, stdio: ['ignore', 'pipe', 'pipe'] }
  );
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  const kill = () => child.kill('SIGKILL');
  process.once('exit', kill);

  let log = '';
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Factorio did not start in time:\n${log.slice(-2000)}`)), 60000);
    const watch = (chunk: Buffer) => {
      log += chunk.toString();
      if (log.includes('Starting RCON interface') && log.includes('changing state from(CreatingGame) to(InGame)')) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout!.on('data', watch);
    child.stderr!.on('data', watch);
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Factorio exited with code ${code}:\n${log.slice(-2000)}`));
    });
  }).catch((e) => {
    kill();
    throw e;
  });

  const rcon = await Rcon.connect(rconPort, password);

  return {
    gamePort,
    folder: WORK,
    binary,
    data,
    command: (text) => rcon.command(text),
    async call(op, args = {}) {
      const raw = await rcon.command(`/cnsim ${JSON.stringify({ op, ...args })}`);
      let reply: any;
      try {
        reply = JSON.parse(raw);
      } catch {
        throw new Error(`unexpected reply to "${op}": ${raw.slice(0, 500)}`);
      }
      if (reply.error) throw new Error(`${op}: ${reply.error}`);
      return reply;
    },
    async stop() {
      rcon.close();
      child.kill('SIGINT');
      const timer = setTimeout(kill, 15000);
      await exited;
      clearTimeout(timer);
      process.removeListener('exit', kill);
    }
  };
}
