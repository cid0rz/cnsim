#!/usr/bin/env node
/**
 * Makes the two things that are published, in release/:
 *
 *   cnsim-bridge_<mod version>.zip   the Factorio mod, as the mod portal and the game want it
 *   cnsim_<app version>.zip          the app: built, with its own small server, needing only Node
 *
 *   npm run package
 *
 * It first checks that versions and changelogs agree, then builds. See RELEASING.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { makeZip } from './lib/zip.mjs';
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
const top = `cnsim_${version}`;
const text = (value, mode) => ({ data: Buffer.from(value), mode });
const entries = [
  { name: `${top}/cnsim.mjs`, data: fs.readFileSync(path.join(ROOT, 'release', 'build', 'server', server[0])) },
  ...built.map((f) => ({ name: `${top}/app/${f}`, data: fs.readFileSync(path.join(ROOT, 'dist', f)) })),
  { name: `${top}/mod/${mod.name}`, data: mod.data },
  { name: `${top}/start.sh`, ...text('#!/usr/bin/env bash\n# Starts CNSim: it needs Node.js 22 or newer (https://nodejs.org).\ncd "$(dirname "$0")" || exit 1\ncommand -v node >/dev/null || { echo "Node.js 22 or newer is needed: https://nodejs.org" >&2; exit 1; }\nexec node cnsim.mjs "$@"\n', 0o755) },
  { name: `${top}/start.bat`, ...text('@echo off\r\ncd /d "%~dp0"\r\nwhere node >nul 2>nul || (echo Node.js 22 or newer is needed: https://nodejs.org & pause & exit /b 1)\r\nnode cnsim.mjs %*\r\nif errorlevel 1 pause\r\n') },
  { name: `${top}/README.txt`, ...text(readme(version, modInfo().version, JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).homepage)) },
  { name: `${top}/THIRD-PARTY-LICENSES.txt`, ...text(thirdPartyLicences()) },
  ...['LICENSE', 'NOTICE.md', 'cnsim.config.example.json', 'CHANGELOG.md'].map((f) => ({ name: `${top}/${f}`, data: fs.readFileSync(path.join(ROOT, f)) }))
];

const out = path.join(ROOT, 'release');
fs.mkdirSync(out, { recursive: true });
const app = { name: `${top}.zip`, data: makeZip(entries) };
const sums = [];
for (const zip of [mod, app]) {
  fs.writeFileSync(path.join(out, zip.name), zip.data);
  sums.push(`${crypto.createHash('sha256').update(zip.data).digest('hex')}  ${zip.name}`);
  console.log(`${zip.name}  ${(zip.data.length / 1048576).toFixed(2)} MB`);
}
fs.writeFileSync(path.join(out, 'SHA256SUMS.txt'), sums.join('\n') + '\n');
console.log(`\nWritten to ${out}\n${sums.join('\n')}`);

function readme(appVersion, modVersion, homepage) {
  return `CNSim ${appVersion}: a Factorio circuit network simulator and debugger
Unofficial fan project, not affiliated with Wube Software. MIT licence (LICENSE, NOTICE.md).

START
  Linux / macOS:  ./start.sh        Windows:  double-click start.bat
  (or:  node cnsim.mjs --port 3000 --no-open)
  It needs Node.js 22 or newer (https://nodejs.org), nothing else. The app opens in your
  browser, at an address that works on this computer only. Stop it with Ctrl+C.

FOLLOW YOUR GAME (optional)
  1. Install the mod "CNSim bridge" (${modVersion}): from the Factorio mod portal, or copy mod/cnsim-bridge_${modVersion}.zip
     into Factorio's mods folder, with Factorio closed. Enable it under Mods.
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
