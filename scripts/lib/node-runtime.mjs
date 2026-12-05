/**
 * The official Node.js that goes inside the Windows and Linux bundles: downloaded from nodejs.org
 * once, kept in release/cache, and checked against the checksums published with it.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT } from './release.mjs';
import { readTarGz } from './tar.mjs';

/** The version shipped. Raise it to a newer LTS for a release, then try the bundles. */
export const NODE_VERSION = '26.14.0';

const BASE = `https://nodejs.org/dist/v${NODE_VERSION}`;
const CACHE = path.join(ROOT, 'release', 'cache', `node-v${NODE_VERSION}`);

async function download(name) {
  console.log(`Downloading ${BASE}/${name}`);
  const reply = await fetch(`${BASE}/${name}`);
  if (!reply.ok) throw new Error(`${BASE}/${name}: the server answered ${reply.status}`);
  return Buffer.from(await reply.arrayBuffer());
}

function keep(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.part`, data);
  fs.renameSync(`${file}.part`, file);
}

/** A file of the release, from the cache or nodejs.org; refused if its checksum is not the published one. */
async function checked(name, sums) {
  const wanted = sums.split('\n').map((line) => line.trim().split(/\s+/)).find(([, file]) => file === name)?.[0];
  if (!wanted) throw new Error(`SHASUMS256.txt does not list ${name}`);
  const file = path.join(CACHE, name);
  const matches = (data) => crypto.createHash('sha256').update(data).digest('hex') === wanted;
  if (fs.existsSync(file)) {
    const data = fs.readFileSync(file);
    if (matches(data)) return data;
  }
  const data = await download(name);
  if (!matches(data)) throw new Error(`${name} does not match its published checksum: not using it`);
  keep(file, data);
  return data;
}

/** { windows, linux, licence }: the two Node programs and the licence that travels with them. */
export async function nodeRuntime() {
  const list = path.join(CACHE, 'SHASUMS256.txt');
  if (!fs.existsSync(list)) keep(list, await download('SHASUMS256.txt'));
  const sums = fs.readFileSync(list, 'utf8');
  const windows = await checked('win-x64/node.exe', sums);
  const top = `node-v${NODE_VERSION}-linux-x64`;
  const files = readTarGz(await checked(`${top}.tar.gz`, sums));
  const pick = (name) => {
    const found = files.find((f) => f.name === `${top}/${name}`);
    if (!found) throw new Error(`${top}.tar.gz holds no ${name}`);
    return found.data;
  };
  return { windows, linux: pick('bin/node'), licence: pick('LICENSE') };
}
