#!/usr/bin/env node
/**
 * Makes what is published, in release/:
 *
 *   cnsim-bridge_<version>.zip            the Factorio mod, as the mod portal and the game want it
 *   cnsim_<version>_windows-x64.zip       the app with its own Node.js: nothing to install
 *   cnsim_<version>_linux-x64.tar.gz      the same for Linux
 *   cnsim_<version>.zip                   the app alone, for a computer that has Node
 *   cnsim-cts-2.zip, cnsim-ctcs-2.zip     Factorio saves of the two showcases, if saves/ holds them
 *
 *   npm run package                       (--no-bundles: without the two that hold Node)
 *
 * The bundles take Node.js from nodejs.org (see lib/node-runtime.mjs).
 * It first checks that versions and changelogs agree, then builds. See RELEASING.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { makeZip } from './lib/zip.mjs';
import { makeTarGz } from './lib/tar.mjs';
import { NODE_VERSION, nodeRuntime } from './lib/node-runtime.mjs';
import { ROOT, appProblems, appVersion, modInfo, modProblems, modZip, thirdPartyLicences } from './lib/release.mjs';

const problems = [...modProblems(), ...appProblems()];
if (problems.length) {
  console.error('Not ready to package:\n  - ' + problems.join('\n  - '));
  process.exit(1);
}

const run = (command, args) => {
  const done = spawnSync(command, args, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
  if (done.status !== 0) {
    console.error(`${command} ${args.join(' ')} failed`);
    process.exit(done.status ?? 1);
  }
};
run('npm', ['run', 'build']);
run('npx', ['vite', 'build', '--config', 'vite.serve.config.ts']);

const files = (dir, base = dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name)).split(path.sep).join('/')]));

// the game's art must never end up in a release
const built = files(path.join(ROOT, 'dist'));
const art = built.filter((f) => /(^|\/)factorio(\/|-assets)/.test(f));
if (art.length) {
  console.error('The build holds Factorio art, which must never be published:\n  ' + art.slice(0, 5).join('\n  '));
  process.exit(1);
}
const server = files(path.join(ROOT, 'release', 'build', 'server')).filter((f) => /\.m?js$/.test(f));
if (server.length !== 1) {
  console.error(`Expected one server file, found: ${server.join(', ') || 'none'}`);
  process.exit(1);
}

const mod = modZip();
const version = appVersion();
const homepage = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).homepage;
const text = (name, value, mode) => ({ name, data: Buffer.from(value), mode });
const common = [
  { name: 'cnsim.mjs', data: fs.readFileSync(path.join(ROOT, 'release', 'build', 'server', server[0])) },
  ...built.map((f) => ({ name: `app/${f}`, data: fs.readFileSync(path.join(ROOT, 'dist', f)) })),
  { name: `mod/${mod.name}`, data: mod.data },
  text('THIRD-PARTY-LICENSES.txt', thirdPartyLicences()),
  ...['LICENSE', 'NOTICE.md', 'cnsim.config.example.json', 'CHANGELOG.md'].map((f) => ({ name: f, data: fs.readFileSync(path.join(ROOT, f)) }))
];
// both start scripts use the Node beside them if there is one
const startSh = text(
  'start.sh',
  '#!/usr/bin/env bash\n# Starts CNSim, with the Node.js in this folder or else the installed one (22 or newer).\ncd "$(dirname "$0")" || exit 1\nNODE=./node/node\nif [ ! -x "$NODE" ]; then\n  NODE=node\n  command -v node >/dev/null || { echo "Node.js 22 or newer is needed: https://nodejs.org" >&2; exit 1; }\nfi\nexec "$NODE" cnsim.mjs "$@"\n',
  0o755
);
const startBat = text(
  'start.bat',
  ['@echo off', 'cd /d "%~dp0"', 'set "NODE=node\\node.exe"', 'if exist "%NODE%" goto run', 'set "NODE=node"', 'where node >nul 2>nul && goto run', 'echo Node.js 22 or newer is needed: https://nodejs.org', 'pause', 'exit /b 1', ':run', '"%NODE%" cnsim.mjs %*', 'if errorlevel 1 pause', ''].join('\r\n')
);

/** The files of one download, inside a folder of its name. */
const inside = (folder, entries) => entries.map((e) => ({ ...e, name: `${folder}/${e.name}` }));
const readmeFor = (kind) => text('README.txt', readme(kind, version, modInfo().version, homepage));
const plain = `cnsim_${version}`;
const made = [mod, { name: `${plain}.zip`, data: makeZip(inside(plain, [...common, startSh, startBat, readmeFor('node')])) }];
if (!process.argv.includes('--no-bundles')) {
  const node = await nodeRuntime();
  const licence = { name: 'node/LICENSE', data: node.licence };
  const windows = `cnsim_${version}_windows-x64`;
  made.push({ name: `${windows}.zip`, data: makeZip(inside(windows, [...common, startBat, readmeFor('windows'), { name: 'node/node.exe', data: node.windows }, licence])) });
  const linux = `cnsim_${version}_linux-x64`;
  made.push({ name: `${linux}.tar.gz`, data: makeTarGz(inside(linux, [...common, startSh, readmeFor('linux'), { name: 'node/node', data: node.linux, mode: 0o755 }, licence])) });
}

// the showcases ready to load in Factorio; making them takes the game, so they are not built here
for (const name of ['cnsim-cts-2.zip', 'cnsim-ctcs-2.zip']) {
  const save = path.join(ROOT, 'saves', name);
  if (fs.existsSync(save)) made.push({ name, data: fs.readFileSync(save) });
  else console.warn(`No saves/${name}: it is not part of this release (see RELEASING.md)`);
}

const out = path.join(ROOT, 'release');
fs.mkdirSync(out, { recursive: true });
const sums = [];
for (const file of made) {
  fs.writeFileSync(path.join(out, file.name), file.data);
  sums.push(`${crypto.createHash('sha256').update(file.data).digest('hex')}  ${file.name}`);
  console.log(`${file.name}  ${(file.data.length / 1048576).toFixed(2)} MB`);
}
fs.writeFileSync(path.join(out, 'SHA256SUMS.txt'), sums.join('\n') + '\n');
console.log(`\nWritten to ${out}\n${sums.join('\n')}`);

function readme(kind, appVersion, modVersion, homepage) {
  const start = {
    windows: 'Double-click start.bat.\n  Node.js ' + NODE_VERSION + ' is included (node/): nothing to install.',
    linux: './start.sh   in a terminal.\n  Node.js ' + NODE_VERSION + ' is included (node/): nothing to install.',
    node: 'Linux / macOS: ./start.sh      Windows: double-click start.bat\n  It needs Node.js 22 or newer (https://nodejs.org), nothing else.'
  }[kind];
  return `CNSim ${appVersion}: a Factorio circuit network simulator and debugger
Unofficial fan project, not affiliated with Wube Software. MIT licence (LICENSE, NOTICE.md).

START
  ${start}
  The app opens in your browser, at an address that works on this computer only.
  Stop it with Ctrl+C. Options: --port N, --no-open.

FOLLOW YOUR GAME (optional)
  1. In the game: Mods > Install > search "CNSim bridge" (https://mods.factorio.com/mod/cnsim-bridge).
     Or, with Factorio closed, copy mod/cnsim-bridge_${modVersion}.zip (do not unzip it) into the mods folder
     and enable it under Mods:
       Windows  %APPDATA%\\Factorio\\mods
       Linux    ~/.factorio/mods
       macOS    ~/Library/Application Support/factorio/mods
  2. Start Factorio with the launch option:  --enable-lua-udp 34200
     (Steam: Factorio > Properties > Launch options.)
  3. Open the Game tab of the app, then load a game.

ICONS (optional)
  The app shows text badges unless it can read the icons from your own Factorio install. It does
  that by itself where Factorio is installed in the usual places; to point it elsewhere, copy
  cnsim.config.example.json to cnsim.config.json and edit it. The icons are Wube Software's art:
  never copy them into anything you publish.

${homepage ? `Project page: ${homepage}\n` : ''}The handbook (docs/cnsim-handbook.html) and the guides are in the source repository.
`;
}
