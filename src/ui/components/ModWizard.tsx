import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Blocks, Check, CheckCircle2, ChevronRight, Download, Loader2, Package, Plug, RefreshCw, Trash2, X } from 'lucide-react';
import type { Store } from '../../core/board-store.js';
import { getOverview, getPlan, ModListingView, Overview, PlanView, runImport } from '../../core/mods/api.js';
import type { ModPack } from '../../core/mods/pack.js';
import { driverFor } from '../../core/mods/registry.js';
import { entityStatus, missingOf, pluginTemplate } from '../../core/mods/report.js';
import { addPlugin, listPlugins, removePlugin } from '../../core/mods/user-plugins.js';
import { downloadText } from '../download.js';
import { deletePack, listPacks, savePack } from '../../core/mods/store.js';
import { compareVersions } from '../../core/version.js';

interface Props {
  store: Store;
  /** The mods the game runs, as "name=version", when the game is connected. */
  running?: string[];
  onClose: () => void;
  /** Something was added or taken away: the board and its pickers should look again. */
  onChanged: () => void;
}

const button = 'flex items-center gap-1.5 px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 disabled:opacity-40 disabled:hover:bg-zinc-800';
const primary = 'flex items-center gap-1.5 px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-zinc-950 font-semibold disabled:opacity-40 disabled:hover:bg-amber-600';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const mb = (bytes: number) => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`);
const newer = (a: string, b: string) => (compareVersions(a, b) ?? 0) > 0;

/** The newest installed version of each mod. */
function newestOf(mods: ModListingView[]): ModListingView[] {
  const best = new Map<string, ModListingView>();
  for (const m of mods) {
    const have = best.get(m.name);
    if (!have || newer(m.version, have.version)) best.set(m.name, m);
  }
  return [...best.values()].sort((a, b) => a.title.localeCompare(b.title));
}

const Count: React.FC<{ n: number; one: string; many?: string }> = ({ n, one, many }) => (n ? <span className="text-zinc-300">{plural(n, one, many)}</span> : null);

const STATUS = {
  unwired: ['text-zinc-500', 'only recognised'],
  scripted: ['text-amber-400', 'does nothing yet: needs a plugin'],
  plugin: ['text-emerald-400', 'behaviour plugin'],
  simulated: ['text-emerald-400', 'simulated'],
  placeholder: ['text-sky-300', 'wired, no behaviour']
} as const;

const names = (list: { label: string }[]) => list.slice(0, 8).map((e) => e.label).join(', ') + (list.length > 8 ? ` and ${list.length - 8} more` : '');

/** What does not work here, why, and the way to fix it. */
const Missing: React.FC<{ pack: ModPack; onAddPlugin: () => void }> = ({ pack, onAddPlugin }) => {
  const { scripted, placeholders } = missingOf(pack);
  if (!scripted.length && !placeholders.length) return null;
  return (
    <div className="rounded border border-amber-700/60 bg-amber-900/10 p-2 space-y-1.5">
      <p className="font-semibold text-amber-300 flex items-center gap-1.5">
        <AlertTriangle className="w-3.5 h-3.5" /> What is missing
      </p>
      {scripted.length > 0 && (
        <p className="text-zinc-300">
          {plural(scripted.length, 'entity', 'entities')} will do nothing: {names(scripted)}. The mod’s own scripts make {scripted.length === 1 ? 'it' : 'them'} work, and the simulator does not run a mod’s scripts.
        </p>
      )}
      {placeholders.length > 0 && (
        <p className="text-zinc-400">
          {plural(placeholders.length, 'entity', 'entities')} can be wired and nothing more: {names(placeholders)}. The simulator has no behaviour for that kind.
        </p>
      )}
      <p className="text-zinc-300">To fix it, write a plugin: download the template, fill in what each entity does, and add the file.</p>
      <div className="flex gap-2">
        <button className={button} onClick={() => downloadText(`${pack.mod.name}.cnsim-plugin.js`, pluginTemplate(pack), 'text/javascript')}>
          <Download className="w-3 h-3" /> Download plugin template
        </button>
        <button className={button} onClick={onAddPlugin}>
          <Plug className="w-3 h-3" /> Add plugin file…
        </button>
      </div>
    </div>
  );
};

/** What a pack holds, in a line each. */
const PackSummary: React.FC<{ pack: ModPack; picture?: boolean; onAddPlugin: () => void }> = ({ pack, picture, onAddPlugin }) => (
  <div className="rounded border border-zinc-700 bg-zinc-950/50 p-2 space-y-1.5">
    <div className="flex items-baseline gap-2">
      <b className="text-zinc-100">{pack.mod.title}</b>
      <span className="text-zinc-500">{pack.mod.version}</span>
      <span className="flex-1" />
      <span className="text-zinc-500 flex gap-2">
        <Count n={pack.entities.filter((e) => e.wired).length} one="entity" many="entities" />
        <Count n={pack.signals.length} one="signal" />
        <Count n={pack.recipes.length} one="recipe" />
      </span>
    </div>
    {pack.entities.length > 0 && (
      <ul className="space-y-0.5">
        {pack.entities.map((e) => (
          <li key={e.name} className="flex items-center gap-2">
            {picture && pack.icons[`entity:${e.name}`] ? <img alt="" className="w-5 h-5 shrink-0" src={`/mods/api/icon?path=${encodeURIComponent(pack.icons[`entity:${e.name}`])}`} /> : <Package className="w-4 h-4 text-zinc-600 shrink-0" />}
            <span className="text-zinc-200">{e.label}</span>
            <span className="text-zinc-500">
              {e.w}×{e.h} · {e.type}
            </span>
            <span className="flex-1" />
            {(() => {
              const [tone, label] = STATUS[entityStatus(pack.mod.name, e)];
              return <span className={tone}>{label === 'simulated' ? `simulated as ${e.sim}` : label}</span>;
            })()}
          </li>
        ))}
      </ul>
    )}
    <Missing pack={pack} onAddPlugin={onAddPlugin} />
    {Object.keys(pack.changed).length > 0 && (
      <p className="text-zinc-500">
        It also changes {Object.entries(pack.changed).map(([k, n]) => plural(n, k, k.endsWith('y') ? `${k.slice(0, -1)}ies` : undefined)).join(', ')} of the game's own: not imported, and a plugin cannot add it.
      </p>
    )}
    {pack.notes.filter((n) => !n.includes("is moved by the mod's own scripts")).map((n, i) => (
      <p key={i} className="text-zinc-500">
        {n}
      </p>
    ))}
  </div>
);

/** The mod importer: choose mods, see what loading them takes, import, and keep what came out. */
export const ModWizard: React.FC<Props> = ({ store, running: inGameList = [], onClose, onChanged }) => {
  const inGame = useMemo(() => new Map(inGameList.map((m) => [m.slice(0, m.indexOf('=')), m.slice(m.indexOf('=') + 1)])), [inGameList]);
  const [onlyRunning, setOnlyRunning] = useState(inGameList.length > 0);
  const [tab, setTab] = useState<'import' | 'kept' | 'plugins'>('import');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [plan, setPlan] = useState<PlanView | null>(null);
  const [planning, setPlanning] = useState(false);
  const [relax, setRelax] = useState(false);
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState<string[]>([]);
  const [failure, setFailure] = useState<{ message: string; lines: string[] } | null>(null);
  const [result, setResult] = useState<ModPack[] | null>(null);
  const [added, setAdded] = useState(false);
  const [kept, setKept] = useState(() => listPacks(store));
  const asked = useRef(0);
  const [plugins, setPlugins] = useState(() => listPlugins(store));
  const [pluginNote, setPluginNote] = useState<{ ok: boolean; text: string } | null>(null);
  const pluginFile = useRef<HTMLInputElement>(null);

  const pickPlugin = () => pluginFile.current?.click();
  const readPlugin = async (file: File) => {
    if (!confirm(`A plugin is a program: it runs with the same rights as this app. Add “${file.name}” only if you wrote it or trust who did.`)) return;
    try {
      const mod = await addPlugin(store, file.name, await file.text());
      setPlugins(listPlugins(store));
      setPluginNote({ ok: true, text: `The plugin for ${mod} is added. Reload the page so that entities already on the board use it.` });
      onChanged();
    } catch (e) {
      setPluginNote({ ok: false, text: (e as Error).message });
    }
    setTab('plugins');
  };
  const dropPlugin = (mod: string) => {
    removePlugin(store, mod);
    setPlugins(listPlugins(store));
    setPluginNote({ ok: true, text: `The plugin for ${mod} is removed. Reload the page so that entities on the board stop using it.` });
    onChanged();
  };

  useEffect(() => {
    getOverview().then(setOverview, (e) => setProblem((e as Error).message));
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !running && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, running]);

  const mods = useMemo(() => newestOf(overview?.mods ?? []), [overview]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return mods.filter((m) => (!onlyRunning || inGame.has(m.name)) && (!q || m.name.toLowerCase().includes(q) || m.title.toLowerCase().includes(q) || m.author.toLowerCase().includes(q)));
  }, [mods, query, onlyRunning, inGame]);
  const game = overview?.game && 'version' in overview.game ? overview.game.version : undefined;

  // what the choice takes, asked of the server whenever it changes
  useEffect(() => {
    setPlan(null);
    setRelax(false);
    setResult(null);
    setFailure(null);
    setAdded(false);
    if (!chosen.length) return;
    const ticket = ++asked.current;
    setPlanning(true);
    const timer = setTimeout(() => {
      getPlan(chosen).then(
        (p) => ticket === asked.current && setPlan(p),
        (e) => ticket === asked.current && setProblem((e as Error).message)
      ).finally(() => ticket === asked.current && setPlanning(false));
    }, 150);
    return () => clearTimeout(timer);
  }, [chosen]);

  const toggle = (name: string) => setChosen((c) => (c.includes(name) ? c.filter((n) => n !== name) : [...c, name]));
  const blocked = !plan || plan.problems.length > 0 && !(plan.onlyVersion && relax);

  const start = async (names: string[] = chosen, withRelax = relax) => {
    setRunning(true);
    setSteps([]);
    setFailure(null);
    setResult(null);
    setAdded(false);
    try {
      const done = await runImport(names, withRelax, (t) => setSteps((s) => [...s, t]));
      setResult(done.packs);
    } catch (e) {
      setFailure({ message: (e as Error).message, lines: ((e as { problems?: string[] }).problems ?? []).slice(0, 16) });
    } finally {
      setRunning(false);
    }
  };

  const add = () => {
    try {
      for (const p of result ?? []) savePack(store, p);
      setKept(listPacks(store));
      setAdded(true);
      onChanged();
    } catch (e) {
      setFailure({ message: `The browser would not keep them: ${(e as Error).message}`, lines: [] });
    }
  };

  const remove = (mod: string) => {
    if (!confirm(`Take the entities, signals and recipes of “${mod}” out of the app? Boards that use them keep them as plain placeholders.`)) return;
    deletePack(store, mod);
    setKept(listPacks(store));
    onChanged();
  };

  const reimport = (pack: ModPack) => {
    setTab('import');
    setChosen([pack.mod.name]);
    setTimeout(() => void start([pack.mod.name], false), 0);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onMouseDown={(e) => e.target === e.currentTarget && !running && onClose()}>
      <div role="dialog" aria-label="Import mods" className="bg-zinc-900 border border-zinc-600 rounded-lg shadow-2xl w-full max-w-4xl h-[82vh] flex flex-col text-zinc-100 text-xs">
        <div className="flex items-center gap-2 border-b border-zinc-700 px-4 py-2">
          <Blocks className="w-4 h-4 text-amber-400" />
          <h2 className="font-bold text-sm text-amber-300">Mods</h2>
          <div className="flex gap-1 ml-3">
            {(['import', 'kept', 'plugins'] as const).map((t) => (
              <button key={t} onClick={() => setTab(t)} className={`px-2.5 py-1 rounded ${tab === t ? 'bg-zinc-700 text-amber-300' : 'text-zinc-400 hover:text-zinc-200'}`}>
                {t === 'import' ? 'Import' : t === 'kept' ? `Imported (${kept.length})` : `Plugins (${plugins.length})`}
              </button>
            ))}
          </div>
          <div className="flex-1" />
          {game && <span className="text-zinc-500">Factorio {game}</span>}
          <button onClick={onClose} disabled={running} title="Close (Esc)" aria-label="Close" className="p-1 rounded hover:bg-zinc-700 text-zinc-400 disabled:opacity-40">
            <X className="w-4 h-4" />
          </button>
        </div>

        {problem && (
          <div className="p-4">
            <p className="text-amber-300 flex gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" /> {problem}
            </p>
          </div>
        )}

        <input
          ref={pluginFile}
          type="file"
          accept=".js,.mjs,text/javascript"
          aria-label="Plugin file"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void readPlugin(file);
          }}
        />

        {tab === 'plugins' && (
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            <p className="text-zinc-400 leading-relaxed">
              A plugin says what the entities of a mod put on their wires, tick by tick, in one JavaScript file. Import the mod, download its template under “What is missing”, fill it in and add it here. The{' '}
              <a className="text-amber-300 underline" href="https://github.com/cid0rz/cnsim/blob/main/docs/plugins.md" target="_blank" rel="noreferrer">
                plugin guide
              </a>{' '}
              has the details. fCPU’s plugin is built in.
            </p>
            {pluginNote && (
              <p role="status" className={pluginNote.ok ? 'text-emerald-400' : 'text-red-300'}>
                {pluginNote.text}{' '}
                {pluginNote.ok && (
                  <button className="underline" onClick={() => location.reload()}>
                    Reload now
                  </button>
                )}
              </p>
            )}
            {plugins.map((p) => (
              <div key={p.mod} className="flex items-center gap-2 rounded border border-zinc-700 bg-zinc-950/50 p-2">
                <Plug className="w-3.5 h-3.5 text-emerald-400" />
                <b>{p.mod}</b>
                <span className="text-zinc-500">{p.file}</span>
                {!kept.some((k) => k.mod.name === p.mod) && <span className="text-amber-400">its mod is not imported yet: import it to use the plugin</span>}
                <span className="flex-1" />
                <button className={button} onClick={() => downloadText(p.file, p.source, 'text/javascript')}>
                  <Download className="w-3 h-3" /> Download
                </button>
                <button className={button} onClick={() => dropPlugin(p.mod)}>
                  <Trash2 className="w-3 h-3" /> Remove
                </button>
              </div>
            ))}
            <button className={primary} onClick={pickPlugin}>
              <Plug className="w-4 h-4" /> Add plugin file…
            </button>
          </div>
        )}

        {tab === 'kept' && (
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {!kept.length && <p className="text-zinc-500">Nothing imported yet. A mod you import adds its entities to the palette, its signals to the pickers, and its recipes to the build costs.</p>}
            {kept.map((p) => {
              const installed = overview?.mods.filter((m) => m.name === p.mod.name).sort((a, b) => (newer(a.version, b.version) ? -1 : 1))[0];
              const plugin = driverFor(p.mod.name);
              return (
                <div key={p.mod.name} className="space-y-1">
                  <PackSummary pack={p} picture onAddPlugin={pickPlugin} />
                  <div className="flex items-center gap-2 text-zinc-500">
                    {plugin && (
                      <span className="flex items-center gap-1 text-emerald-400">
                        <Plug className="w-3 h-3" /> behaviour plugin
                      </span>
                    )}
                    {installed && newer(installed.version, p.mod.version) && <span className="text-amber-400">{installed.version} is installed: import again to update</span>}
                    <span className="flex-1" />
                    <button className={button} onClick={() => reimport(p)} disabled={!overview}>
                      <RefreshCw className="w-3 h-3" /> Import again
                    </button>
                    <button className={button} onClick={() => remove(p.mod.name)}>
                      <Trash2 className="w-3 h-3" /> Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'import' && !problem && (
          <div className="flex-1 min-h-0 flex">
            <div className="w-96 shrink-0 border-r border-zinc-800 flex flex-col min-h-0">
              <div className="p-2 border-b border-zinc-800">
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={overview ? `Search ${mods.length} installed mods` : 'Looking for your mods…'}
                  aria-label="Search installed mods"
                  className="w-full bg-zinc-800 border border-zinc-700 rounded px-2 py-1 outline-none focus:border-amber-500"
                />
                {inGame.size > 0 && (
                  <label className="flex items-center gap-1.5 mt-1.5 text-zinc-400 cursor-pointer">
                    <input type="checkbox" className="accent-amber-500" checked={onlyRunning} onChange={(e) => setOnlyRunning(e.target.checked)} /> Only the {inGame.size - (inGame.has('cnsim-bridge') ? 1 : 0)} mods the game is running
                  </label>
                )}
                {overview?.folder && <p className="text-[10px] text-zinc-600 mt-1 truncate" title={overview.folder}>{overview.folder}</p>}
              </div>
              <div className="flex-1 overflow-y-auto" role="list">
                {!overview && (
                  <p className="p-3 text-zinc-500 flex gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" /> Reading the mods folder…
                  </p>
                )}
                {overview && !overview.mods.length && <p className="p-3 text-zinc-500">No mods were found{overview.folder ? ` in ${overview.folder}` : ': the mods folder was not found. Set FACTORIO_MODS to it and start the app again'}.</p>}
                {shown.map((m) => {
                  const mismatch = game && m.factorioVersion && m.factorioVersion !== game.split('.').slice(0, 2).join('.');
                  const done = kept.find((p) => p.mod.name === m.name);
                  return (
                    <label key={m.name} role="listitem" className={`flex gap-2 px-3 py-1.5 border-b border-zinc-800/60 cursor-pointer ${chosen.includes(m.name) ? 'bg-zinc-800' : 'hover:bg-zinc-800/50'} ${m.hasData ? '' : 'opacity-50'}`}>
                      <input type="checkbox" className="mt-0.5 accent-amber-500" checked={chosen.includes(m.name)} disabled={!m.hasData || running} onChange={() => toggle(m.name)} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline gap-1.5">
                          <span className="truncate font-medium text-zinc-100">{m.title}</span>
                          <span className="text-zinc-500 shrink-0">{m.version}</span>
                        </span>
                        <span className="flex flex-wrap gap-x-2 text-[10px] text-zinc-500">
                          {!m.hasData && <span>no data to import (pictures or scripts only)</span>}
                          {m.hasControl && <span title="It has scripts that run while the game does">scripts</span>}
                          {mismatch && <span className="text-amber-400">made for {m.factorioVersion}</span>}
                          {inGame.has(m.name) ? <span className="text-emerald-400">running in your game{inGame.get(m.name) !== m.version ? ` (${inGame.get(m.name)})` : ''}</span> : m.enabled && <span className="text-emerald-500">on in the game</span>}
                          {done && (
                            <span className="text-sky-300 flex items-center gap-0.5">
                              <Check className="w-2.5 h-2.5" /> imported {done.mod.version}
                            </span>
                          )}
                          <span>{mb(m.size)}</span>
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex-1 min-w-0 overflow-y-auto p-4 space-y-3">
              {!chosen.length && !result && !running && (
                <div className="text-zinc-400 leading-relaxed space-y-2">
                  <p>Pick the mods whose entities, signals and recipes you want here. Factorio itself is asked what each one defines, in a folder of its own: your game, saves and mods are not touched, and the game need not be closed.</p>
                  <p>Entities that the simulator knows how to run (combinators, lamps, chests, poles…) are run; ones whose mod moves them with its own scripts are wired placeholders, until a behaviour plugin for that mod is added. After the import, this window says what is missing and how to add it.</p>
                </div>
              )}

              {chosen.length > 0 && !running && !result && (
                <>
                  <h3 className="font-semibold text-zinc-200">Loading {chosen.length === 1 ? 'it' : 'them'} takes</h3>
                  {planning && !plan && (
                    <p className="text-zinc-500 flex gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" /> Working it out…
                    </p>
                  )}
                  {plan && (
                    <>
                      <ol className="flex flex-wrap items-center gap-1 text-zinc-300">
                        {plan.order.map((m, i) => (
                          <li key={m.name} className="flex items-center gap-1">
                            {i > 0 && <ChevronRight className="w-3 h-3 text-zinc-600" />}
                            <span className={`px-1.5 py-0.5 rounded border ${chosen.includes(m.name) ? 'border-amber-500/60 bg-amber-500/10' : 'border-zinc-700'}`}>
                              {m.title} <span className="text-zinc-500">{m.version}</span>
                            </span>
                          </li>
                        ))}
                      </ol>
                      {plan.optional.length > 0 && <p className="text-zinc-500">Also installed, and not loaded: {plan.optional.join(', ')}. They only add what the mod does with them.</p>}
                      {plan.problems.map((p, i) => (
                        <p key={i} className={`flex gap-2 ${p.kind === 'game' && relax ? 'text-zinc-500' : 'text-amber-300'}`}>
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>
                            {p.text}
                            <span className="block text-zinc-400">How to fix: {p.fix}</span>
                          </span>
                        </p>
                      ))}
                      {plan.onlyVersion && (
                        <label className="flex gap-2 p-2 rounded border border-zinc-700 bg-zinc-950/50 text-zinc-300 cursor-pointer">
                          <input type="checkbox" className="mt-0.5 accent-amber-500" checked={relax} onChange={(e) => setRelax(e.target.checked)} />
                          <span>
                            Try anyway, through a private copy that says it is made for this game. The mod on disk is not changed. If its data scripts use something the game has changed, the game says so and nothing is imported.
                          </span>
                        </label>
                      )}
                    </>
                  )}
                  <button className={primary} disabled={blocked || planning} onClick={() => void start()}>
                    <Package className="w-4 h-4" /> Import {plural(chosen.length, 'mod')}
                  </button>
                </>
              )}

              {running && (
                <div className="space-y-1.5">
                  {steps.map((s, i) => (
                    <p key={i} className={i === steps.length - 1 ? 'text-zinc-100 flex gap-2' : 'text-zinc-500'}>
                      {i === steps.length - 1 && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 mt-0.5" />} {s}
                    </p>
                  ))}
                  {!steps.length && (
                    <p className="text-zinc-300 flex gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Starting…
                    </p>
                  )}
                </div>
              )}

              {failure && (
                <div className="rounded border border-red-800/60 bg-red-900/20 p-3 space-y-1.5" role="alert">
                  <p className="text-red-300 font-semibold">{failure.message}</p>
                  {failure.lines.map((l, i) => (
                    <p key={i} className="font-mono text-[11px] text-red-200/80 whitespace-pre-wrap break-words">
                      {l}
                    </p>
                  ))}
                </div>
              )}

              {result && (
                <div className="space-y-2">
                  <p className="flex items-center gap-2 text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" /> {added ? 'Added to the app.' : `Found ${plural(result.reduce((n, p) => n + p.entities.filter((e) => e.wired).length, 0), 'entity', 'entities')}, ${plural(result.reduce((n, p) => n + p.signals.length, 0), 'signal')} and ${plural(result.reduce((n, p) => n + p.recipes.length, 0), 'recipe')}.`}
                  </p>
                  {result.map((p) => (
                    <PackSummary key={p.mod.name} pack={p} picture onAddPlugin={pickPlugin} />
                  ))}
                  {added ? (
                    <p className="text-zinc-400">The entities are under <b>⋯</b> (all entities) in the toolbar, the signals in every signal picker, and the recipes count in what a blueprint costs. They stay until you remove them.</p>
                  ) : (
                    <button className={primary} onClick={add}>
                      <Check className="w-4 h-4" /> Add to the app
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
