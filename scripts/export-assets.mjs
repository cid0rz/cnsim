#!/usr/bin/env node
/**
 * Copies the icons the app would use into a folder of their own, for a computer without the game:
 * point "assets" in cnsim.config.json at it there. The art belongs to Wube Software: keep the copy
 * for your own use and do not share or publish it.
 *
 *   npm run assets                   # into factorio-assets/
 *   npm run assets -- /some/folder
 *
 * The app itself needs no export when the game is installed. Needs Node 22.18 or newer.
 */
import path from 'node:path';
import { PACK_FOLDER, exportPack, resolveAssets } from '../tools/factorio/assets.ts';

const project = path.join(import.meta.dirname, '..');
const out = path.resolve(process.argv[2] ?? path.join(project, PACK_FOLDER));
try {
  const set = resolveAssets(project);
  console.log(set.note);
  exportPack(set, out);
  console.log(`Copied ${set.files.size} icons to ${out}\nThey are Wube Software's art: for your own use, not for sharing.`);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
