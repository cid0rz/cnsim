import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, Globe, Loader2 } from 'lucide-react';
import type { Store } from '../../core/board-store.js';
import { APP_VERSION, compareVersions, WANTED_MOD } from '../../core/version.js';
import { autoCheckDue, checkForUpdate, readUpdateSettings, RELEASES_PAGE, UpdateResult, UpdateSettings, writeUpdateSettings } from '../../core/update-check.js';
import { formatDateTime } from '../../core/dates.js';

interface Props {
  store: Store;
  /** Tells the user about a newer version found by a check made by itself. */
  onNewer: (version: string) => void;
}

const isNewer = (s: UpdateSettings) => (compareVersions(APP_VERSION, s.latest) ?? 0) < 0;

/** The app's version in the header; a click opens the update check, which asks before going online. */
export const VersionBadge: React.FC<Props> = ({ store, onNewer }) => {
  const [settings, setSettings] = useState<UpdateSettings>(() => readUpdateSettings(store));
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<UpdateResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const save = (next: UpdateSettings) => {
    setSettings(next);
    writeUpdateSettings(store, next);
  };
  const check = async (quiet: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const found = await checkForUpdate(APP_VERSION);
      setResult(found);
      const next = { ...readUpdateSettings(store), lastCheck: Date.now(), latest: found.latest, latestUrl: found.url };
      save(next);
      if (quiet && found.state === 'newer') onNewer(found.latest);
    } catch (e) {
      if (!quiet) setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // only when the user turned it on, and at most once a day
  useEffect(() => {
    if (autoCheckDue(settings, Date.now())) check(true);
    else if (settings.auto && isNewer(settings)) onNewer(settings.latest!);
  }, []);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);

  const newer = result ? result.state === 'newer' : isNewer(settings);
  const latest = result?.latest ?? settings.latest;
  const url = result?.url ?? settings.latestUrl ?? RELEASES_PAGE;

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title={newer ? `Version ${latest} is out` : 'Version, and checking for updates'}
        className={`font-mono text-[9px] px-1 rounded border whitespace-nowrap ${newer ? 'border-amber-500 text-amber-300 bg-amber-500/10' : 'border-zinc-700 text-zinc-400 hover:text-zinc-200 hover:border-zinc-500'}`}
      >
        v{APP_VERSION}
        {newer && <span className="ml-1">· update</span>}
      </button>
      {open && (
        <div role="dialog" aria-label="Version and updates" className="absolute left-0 top-full mt-2 w-80 z-50 bg-zinc-900 border border-zinc-600 rounded-lg shadow-2xl p-3 text-xs text-zinc-200 space-y-2 select-text">
          <div>
            <div className="font-semibold text-sm">CNSim {APP_VERSION}</div>
            <div className="text-zinc-500">Made for the bridge mod {WANTED_MOD}</div>
          </div>
          <div className="flex gap-2 p-2 rounded bg-zinc-950 border border-zinc-800 text-zinc-400 leading-relaxed">
            <Globe className="w-4 h-4 shrink-0 text-sky-400 mt-0.5" />
            <span>
              Checking connects to the internet: it asks <b className="text-zinc-300">api.github.com</b> for the newest release. GitHub sees your address, as with any website; nothing else is sent, and nothing is downloaded or installed.
            </span>
          </div>
          <button type="button" disabled={busy} onClick={() => check(false)} className="flex items-center gap-1.5 px-3 py-1 rounded bg-amber-600 hover:bg-amber-500 text-zinc-950 font-semibold disabled:opacity-50">
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Check for updates
          </button>
          {error && <p className="text-red-400">{error}</p>}
          {result?.state === 'current' && !error && <p className="text-emerald-400">You have the newest version.</p>}
          {result?.state === 'unknown' && !error && <p className="text-zinc-400">This is a development copy. The newest release is {result.latest}.</p>}
          {newer && latest && !error && (
            <p className="text-amber-300">
              Version {latest} is out.{' '}
              <a href={url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 underline hover:text-amber-200">
                See the release <ExternalLink className="w-3 h-3" />
              </a>
              <span className="block text-zinc-500 mt-1">Download it from there; the mod updates from Factorio's Mods menu.</span>
            </p>
          )}
          <label className="flex items-start gap-2 text-zinc-400">
            <input type="checkbox" checked={settings.auto} onChange={(e) => save({ ...settings, auto: e.target.checked })} className="mt-0.5 accent-amber-500" />
            <span>Check by itself when the app opens (at most once a day)</span>
          </label>
          {settings.lastCheck !== undefined && <p className="text-[10px] text-zinc-500">Last checked {formatDateTime(settings.lastCheck)}</p>}
        </div>
      )}
    </div>
  );
};
