#!/usr/bin/env node
/**
 * Unpacks the bundle made for this computer and starts it as a player would, with start.sh or
 * start.bat, then asks it for the app. Run after `npm run package`:  node scripts/smoke.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { ROOT, appVersion } from './lib/release.mjs';
import { readZip } from './lib/zip.mjs';
import { readTarGz } from './lib/tar.mjs';

const windows = process.platform === 'win32';
const version = appVersion();
const archive = windows ? `cnsim_${version}_windows-x64.zip` : `cnsim_${version}_linux-x64.tar.gz`;
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cnsim smoke ')); // a space in the path, on purpose
const entries = (windows ? readZip : readTarGz)(fs.readFileSync(path.join(ROOT, 'release', archive)));
for (const entry of entries) {
  const file = path.join(folder, entry.name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, entry.data, { mode: entry.mode });
}
const top = path.join(folder, entries[0].name.split('/')[0]);
const args = ['--no-open', '--port', '3917'];
// the start scripts take the Node in the bundle before any installed one; on Windows none is on the PATH
const app = windows
  ? spawn('cmd.exe', ['/c', 'start.bat', ...args], { cwd: top, env: { ...process.env, PATH: `${process.env.SystemRoot}\\System32` } })
  : spawn('/bin/bash', [path.join(top, 'start.sh'), ...args]);

let output = '';
const stop = () => (windows ? spawnSync('taskkill', ['/pid', String(app.pid), '/T', '/F']) : app.kill('SIGTERM'));
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`the app did not start:\n${output}`)), 30000);
    const hear = (chunk) => {
      output += chunk;
      const found = /Open http:\/\/localhost:(\d+)\//.exec(output);
      if (found) {
        clearTimeout(timer);
        resolve(`http://127.0.0.1:${found[1]}/`);
      }
    };
    app.stdout.on('data', hear);
    app.stderr.on('data', hear);
    app.on('exit', (code) => reject(new Error(`the app stopped with code ${code}:\n${output}`)));
  });
  const page = await fetch(url);
  const html = await page.text();
  const script = /src="\.?\/?(assets\/[^"]+\.js)"/.exec(html)?.[1];
  if (!page.ok || !script) throw new Error(`no app at ${url} (${page.status})`);
  if (!(await fetch(url + script)).ok) throw new Error(`${script} is missing`);
  console.log(`${archive}: starts and serves the app`);
} finally {
  stop();
  // on Windows the stopped processes can hold their files a moment longer: try again for a while, and
  // a folder left in the temp folder is not a failed test
  const cleanUp = () => {
    try {
      fs.rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
    } catch (e) {
      console.warn(`Could not remove ${folder}: ${e.message}`);
    }
  };
  if (app.exitCode !== null || app.signalCode !== null) cleanUp();
  else app.once('exit', cleanUp);
}
