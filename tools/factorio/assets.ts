/**
 * Where the icons come from. By default they are read straight from the Factorio installed on this
 * computer; `cnsim.config.json` can point somewhere else, or turn them off. Nothing is copied into
 * the app or its builds: the art belongs to Wube Software and is not redistributed.
 *
 * Only Node built-ins are imported here, so that `scripts/export-assets.mjs` can run this file as is.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const CONFIG_FILE = 'cnsim.config.json';
/** Where `npm run assets` puts a copy of the icons, and where "auto" looks when there is no game. */
export const PACK_FOLDER = 'factorio-assets';

export interface Manifest {
  signal: Record<string, string>;
  item: Record<string, string>;
  fluid: Record<string, string>;
  /** Pictures that icons are made of: the masks of the filled barrels. */
  layer: Record<string, string>;
}
const GROUPS = ['signal', 'item', 'fluid', 'layer'] as const;
/** The masks the game lays over the empty barrel, in its fluid's colours, to make a filled barrel's icon. */
export const BARREL_LAYERS = { side: 'barrel-side-mask', hoop: 'barrel-hoop-top-mask' };

export interface AssetSet {
  /** Read from a game installation, from a folder of exported icons, or not at all. */
  kind: 'game' | 'pack' | 'none';
  manifest?: Manifest;
  /** Every file that may be served: its name in the manifest, and where it is. */
  files: Map<string, string>;
  /** One line telling the user what is used, or why nothing is. */
  note: string;
}

/** The usual places of a Factorio installation, after `FACTORIO_PATH`. */
export function installCandidates(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string[] {
  return [
    env.FACTORIO_PATH,
    `${home}/.steam/steam/steamapps/common/Factorio`,
    `${home}/.local/share/Steam/steamapps/common/Factorio`,
    `${home}/.var/app/com.valvesoftware.Steam/.local/share/Steam/steamapps/common/Factorio`,
    `${home}/factorio`,
    '/opt/factorio',
    `${home}/Library/Application Support/Steam/steamapps/common/Factorio/factorio.app/Contents`,
    '/Applications/factorio.app/Contents',
    'C:/Program Files (x86)/Steam/steamapps/common/Factorio',
    'C:/Program Files/Factorio'
  ].filter((p): p is string => !!p);
}

export function readConfig(project: string): { assets: string; problem?: string } {
  const file = path.join(project, CONFIG_FILE);
  if (!fs.existsSync(file)) return { assets: 'auto' };
  try {
    const assets = JSON.parse(fs.readFileSync(file, 'utf8'))?.assets ?? 'auto';
    if (typeof assets !== 'string' || !assets.trim()) throw new Error('"assets" must be a text');
    return { assets: assets.trim() };
  } catch (e) {
    return { assets: 'auto', problem: `${CONFIG_FILE} is ignored: ${(e as Error).message}` };
  }
}

/** The game's data folder, given the installation, the data folder itself or a macOS app. */
export function gameDataFolder(folder: string): string | undefined {
  return [path.join(folder, 'data'), folder, path.join(folder, 'Contents', 'data'), path.join(folder, 'Resources', 'data')].find((d) =>
    fs.existsSync(path.join(d, 'base', 'graphics', 'icons'))
  );
}

const empty = (): Manifest => ({ signal: {}, item: {}, fluid: {}, layer: {} });
const nothing = (note: string): AssetSet => ({ kind: 'none', files: new Map(), note });
const count = (m: Manifest) => `${Object.keys(m.signal).length} signals, ${Object.keys(m.item).length} items, ${Object.keys(m.fluid).length} fluids`;

/** Every .lua file under a folder. */
function luaFiles(folder: string): string[] {
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(folder, d.name);
    return d.isDirectory() ? luaFiles(p) : d.name.endsWith('.lua') ? [p] : [];
  });
}

/** Lists the icons of an installed game (the base game and whichever expansions are there). */
export function scanGame(data: string): AssetSet {
  const manifest = empty();
  const files = new Map<string, string>();
  const use = (file: string, name: string) => {
    files.set(`icons/${name}`, file);
    return `icons/${name}`;
  };
  const mods = ['base', 'elevated-rails', 'quality', 'recycler', 'space-age'].filter((m) => fs.existsSync(path.join(data, m)));
  const pngs = (folder: string) => (fs.existsSync(folder) ? fs.readdirSync(folder).filter((f) => f.endsWith('.png')) : []);
  for (const mod of mods) {
    const icons = path.join(data, mod, 'graphics', 'icons');
    // items, entities, planets, asteroid chunks and qualities: every top-level icon, named after the file
    for (const f of pngs(icons)) manifest.item[f.slice(0, -4)] = use(path.join(icons, f), `${mod}/${f}`);
    for (const f of pngs(path.join(icons, 'fluid'))) manifest.fluid[f.slice(0, -4)] = use(path.join(icons, 'fluid', f), `${mod}/fluid/${f}`);
    for (const mask of Object.values(BARREL_LAYERS)) {
      const file = path.join(icons, 'fluid', 'barreling', `${mask}.png`);
      if (fs.existsSync(file)) manifest.layer[mask] = use(file, `${mod}/fluid/barreling/${mask}.png`);
    }
    // the prototypes' own `icon`: exact prototype name -> icon file, for virtual signals and for items
    // whose picture is named otherwise (the empty barrel is empty-barrel.png, guns, walls...)
    for (const definitions of luaFiles(path.join(data, mod, 'prototypes'))) {
      const signals = path.basename(definitions) === 'signal.lua';
      let lastName: string | null = null;
      let since = 0;
      for (const line of fs.readFileSync(definitions, 'utf8').split('\n')) {
        since++;
        const n = line.match(/^\s*name = "([^"]+)"/);
        if (n) {
          lastName = n[1];
          since = 0;
        }
        const i = line.match(/^\s*icon = "__([a-z-]+)__\/graphics\/icons\/([A-Za-z0-9_\-/]+\.png)"/);
        // an icon a few lines after a name belongs to that prototype
        if (i && lastName && since < 12) {
          const file = path.join(data, i[1], 'graphics', 'icons', i[2]);
          if (fs.existsSync(file)) {
            if (signals) manifest.signal[lastName] = use(file, `${i[1]}/${i[2]}`);
            else manifest.item[lastName] ??= use(file, `${i[1]}/${i[2]}`);
          }
          lastName = null;
        }
      }
    }
  }
  return { kind: 'game', manifest, files, note: `Icons from the game in ${data} (${count(manifest)})` };
}

/** A folder of exported icons: `manifest.json` and the pictures it names, all inside the folder. */
export function readPack(folder: string): AssetSet {
  let raw: any;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8'));
  } catch (e) {
    return nothing(`No icons: ${path.join(folder, 'manifest.json')} cannot be read (${(e as Error).message})`);
  }
  const manifest = empty();
  const files = new Map<string, string>();
  const root = fs.realpathSync(folder) + path.sep;
  for (const group of GROUPS) {
    for (const [name, value] of Object.entries(raw?.[group] ?? {})) {
      if (typeof value !== 'string' || !value.endsWith('.png')) continue;
      const file = path.resolve(folder, value);
      // nothing outside the folder is ever served, whatever the manifest says
      if (!fs.existsSync(file) || !fs.realpathSync(file).startsWith(root)) continue;
      manifest[group][name] = value;
      files.set(value, file);
    }
  }
  if (!files.size) return nothing(`No icons: ${folder} has no pictures listed in its manifest`);
  return { kind: 'pack', manifest, files, note: `Icons from the folder ${folder} (${count(manifest)})` };
}

/** What the configuration of a project folder asks for. */
export function resolveAssets(project: string, candidates = installCandidates()): AssetSet {
  const { assets, problem } = readConfig(project);
  const found = pick();
  return problem ? { ...found, note: `${problem}. ${found.note}` } : found;

  function pick(): AssetSet {
    if (assets === 'none') return nothing(`Icons are turned off in ${CONFIG_FILE}: text badges are shown`);
    if (assets === 'auto') {
      for (const candidate of candidates) {
        const data = gameDataFolder(candidate);
        if (data) return scanGame(data);
      }
      const pack = path.join(project, PACK_FOLDER);
      if (fs.existsSync(path.join(pack, 'manifest.json'))) return readPack(pack);
      return nothing(`No Factorio installation found: text badges are shown (set "assets" in ${CONFIG_FILE})`);
    }
    const folder = path.resolve(project, assets.replace(/^~(?=$|[\\/])/, os.homedir()));
    if (fs.existsSync(path.join(folder, 'manifest.json'))) return readPack(folder);
    const data = gameDataFolder(folder);
    if (data) return scanGame(data);
    return nothing(`No icons: ${folder} (from ${CONFIG_FILE}) is neither a Factorio installation nor a folder with manifest.json`);
  }
}

/** Copies a set of icons into a folder that can be configured as "assets" elsewhere. */
export function exportPack(set: AssetSet, out: string): void {
  if (!set.manifest) throw new Error(set.note);
  const target = path.resolve(out);
  const sources = Array.from(set.files.values(), (f) => path.resolve(f));
  if (sources.some((f) => f.startsWith(target + path.sep))) throw new Error(`${target} is where the icons come from`);
  if (fs.existsSync(target) && fs.readdirSync(target).length && !fs.existsSync(path.join(target, 'manifest.json'))) {
    throw new Error(`${target} is not empty and not an earlier export: choose another folder`);
  }
  // only what an export writes is replaced
  fs.rmSync(path.join(target, 'icons'), { recursive: true, force: true });
  for (const [name, file] of set.files) {
    const to = path.resolve(target, name);
    if (!to.startsWith(target + path.sep)) continue;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(file, to);
  }
  fs.writeFileSync(path.join(target, 'manifest.json'), JSON.stringify(set.manifest));
}
