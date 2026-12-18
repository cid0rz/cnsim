import React from 'react';
import { GameBridge, ReceivedCapture } from '../../bridge/use-game-bridge.js';
import { WANTED_MOD, checkMod } from '../../core/version.js';

interface Props {
  bridge: GameBridge;
  /** Opens the mod importer, with these mods ("name=version") marked as the ones the game runs. */
  onOpenMods?: (running: string[]) => void;
  /** Id of the selection being watched. */
  watching: number | null;
  tick: number;
  /** How completely the live view receives the game, once it has started. */
  rate?: { every: number; missed: number; numbered: boolean };
  pauseOnBreakpoint: boolean;
  setPauseOnBreakpoint: (on: boolean) => void;
  /** Waiting for the game: for the board to be placed, or to be found. */
  following: 'placing' | 'looking' | null;
  onSendBoard: () => void;
  /** `place`: put the board in the cursor and follow it once built; otherwise find where it is. */
  onFollow: (place: boolean) => void;
  onCancelFollow: () => void;
  onLoad: (capture: ReceivedCapture, watch: boolean) => void;
  onStop: () => void;
  /** Ask for the circuit another player is watching, to watch it here too. */
  onJoin: () => void;
  onSpeed: (speed: number) => void;
  onPause: () => void;
  onResume: () => void;
}

const SPEEDS = [
  { speed: 1, label: '1×' },
  { speed: 0.25, label: '¼' },
  { speed: 0.05, label: '1/20' },
  { speed: 0.01, label: '1/100' }
];

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="p-3 border-b border-zinc-800 space-y-2">
    <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">{title}</div>
    {children}
  </div>
);

const Button: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }> = ({ primary, className, ...props }) => (
  <button
    {...props}
    className={`px-2.5 py-1 rounded text-xs whitespace-nowrap border disabled:opacity-40 disabled:cursor-default ${
      primary ? 'bg-amber-600 hover:bg-amber-500 border-amber-500 text-zinc-950 font-semibold' : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700'
    } ${className ?? ''}`}
  />
);

const Code: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <code className="font-mono text-[11px] bg-zinc-950 border border-zinc-800 rounded px-1 select-text">{children}</code>
);

/** Whether every tick of the game arrives, so that no short pulse goes unseen. */
const Rate: React.FC<NonNullable<Props['rate']>> = ({ every, missed, numbered }) => {
  if (!numbered) {
    return (
      <p className="text-amber-400 leading-relaxed">
        This mod reports {every > 1 ? `every ${every} ticks` : 'a large circuit only every few ticks'}, so short pulses can be missed. Update the mod to receive every tick.
      </p>
    );
  }
  if (every > 1) {
    return (
      <p className="text-amber-400 leading-relaxed">
        This circuit is large: the game reports every {every} ticks, so shorter pulses can be missed. Follow a smaller part of it to see every tick.
        {missed > 0 && ` ${missed} reports were lost.`}
      </p>
    );
  }
  return missed > 0 ? (
    <p className="text-amber-400">
      {missed.toLocaleString()} tick{missed === 1 ? ' was' : 's were'} lost on the way; every other tick arrived.
    </p>
  ) : (
    <p className="text-emerald-400">Every tick received: no pulse is missed.</p>
  );
};

export const GamePanel: React.FC<Props> = ({ bridge, onOpenMods, watching, tick, rate, pauseOnBreakpoint, setPauseOnBreakpoint, following, onFollow, onCancelFollow, onSendBoard, onLoad, onStop, onJoin, onSpeed, onPause, onResume }) => {
  const { available, paused, canResume, status, capture, gamePort } = bridge;
  // whether the game hears the app: an old mod does not while paused
  const online = bridge.online && (!paused || canResume);
  const canFollow = status?.waiting !== undefined;
  if (available === false) {
    return (
      <p className="p-4 text-xs text-zinc-400">
        The link to the game needs the app's own server. Start it with <Code>./start.sh</Code> on the computer Factorio runs on, and open it there.
      </p>
    );
  }
  return (
    <div className="text-xs text-zinc-300">
      <Section title="Factorio">
        <div className="flex items-center gap-2">
          <span className={`w-2.5 h-2.5 rounded-full ${paused ? 'bg-amber-400' : online ? 'bg-emerald-500' : 'bg-zinc-600'}`} />
          {paused ? (
            <span className="text-amber-300">Paused in the game</span>
          ) : online && status ? (
            <span>
              Connected · {status.game} · {status.players} player{status.players === 1 ? '' : 's'}
            </span>
          ) : (
            <span className="text-zinc-400">Waiting for the game…</span>
          )}
        </div>
        {online && status && checkMod(status.mod) === 'older' && (
          <p className="text-amber-400 leading-relaxed">
            The mod in your game is {status.mod}; this app was made for {WANTED_MOD}. It works, but without what came later. Update it under Mods in the game, or with
            the zip in the download's <Code>mod</Code> folder (from the source, <Code>npm run install-mod</Code>).
          </p>
        )}
        {online && status && checkMod(status.mod) === 'newer' && (
          <p className="text-amber-400 leading-relaxed">
            The mod in your game is {status.mod}, newer than the {WANTED_MOD} this app was made for: update the app too.
          </p>
        )}
        {online && status?.mods && status.mods.some((m) => !m.startsWith('cnsim-bridge=')) && onOpenMods && (
          <p className="text-zinc-400 leading-relaxed">
            The game runs {status.mods.length - 1} other mod{status.mods.length - 1 === 1 ? '' : 's'}.{' '}
            <button className="text-amber-300 hover:text-amber-200 underline" onClick={() => onOpenMods(status.mods!)}>
              Import their entities and signals
            </button>
          </p>
        )}
        {paused && !canResume && (
          <p className="text-zinc-400 leading-relaxed">
            This mod version cannot hear the app while paused. Continue in the game with <Code>/cnsim-resume</Code>, then quit Factorio and update the mod.
          </p>
        )}
        {!online && !paused && (
          <ol className="list-decimal pl-4 space-y-1 text-zinc-400 leading-relaxed">
            <li>
              Install the mod once: in the game, <b>Mods</b> → <b>Install</b> → <b>CNSim bridge</b>. Or put the zip from the download's{' '}
              <Code>mod</Code> folder in Factorio's mods folder (from the source, <Code>npm run install-mod</Code>).
            </li>
            <li>
              In Steam, set Factorio's launch options to <Code>--enable-lua-udp {gamePort}</Code>
            </li>
            <li>Load a game. A game in a menu or paused cannot answer; if you paused it here, type <Code>/cnsim-resume</Code>.</li>
          </ol>
        )}
      </Section>

      <Section title="Board → game">
        {following ? (
          <>
            <p className="text-amber-300 leading-relaxed">
              {following === 'placing' ? 'The board is in your cursor. Place it in Factorio: following starts by itself.' : 'Looking for the board in your game…'}
            </p>
            <div className="flex gap-2 flex-wrap">
              {following === 'placing' && (
                <Button disabled={!online} onClick={() => onFollow(false)} title="If it is placed and nothing happens">
                  It is placed: find it
                </Button>
              )}
              <Button onClick={onCancelFollow}>Cancel</Button>
            </div>
          </>
        ) : (
          <>
            <div className="flex gap-2 flex-wrap">
              <Button primary disabled={!online || !canFollow} onClick={() => onFollow(true)}>
                Send board and follow it
              </Button>
              <Button disabled={!online || !canFollow} onClick={() => onFollow(false)} title="The board is already built in your game">
                Follow it where it is built
              </Button>
              <Button disabled={!online} onClick={onSendBoard}>
                Only send to my cursor
              </Button>
            </div>
            <p className="text-zinc-500 leading-relaxed">
              The circuit arrives as a blueprint ready to place; nothing is added to your inventory. When following, this board shows the game's signals and trains,
              and keeps its probes, names and tests.
            </p>
            {online && status && !canFollow && (
              <p className="text-amber-400 leading-relaxed">
                Following needs mod 0.5.0: quit Factorio, update the mod and start it again.
              </p>
            )}
          </>
        )}
      </Section>

      <Section title="Game → board">
        {capture ? (
          <>
            <p>
              Received {capture.id ? `a selection of ${capture.count} entities` : 'the blueprint you were holding'}.
            </p>
            <div className="flex gap-2 flex-wrap">
              {capture.id !== undefined && (
                <Button primary disabled={!online} onClick={() => onLoad(capture, true)}>
                  Load and watch live
                </Button>
              )}
              <Button onClick={() => onLoad(capture, false)}>{capture.id !== undefined ? 'Load only' : 'Load into board'}</Button>
            </div>
            <p className="text-zinc-500">Loading replaces the board (Ctrl+Z brings it back).</p>
          </>
        ) : (
          <p className="text-zinc-500 leading-relaxed">
            In game: <Code>Ctrl+Alt+C</Code> (or the shortcut bar button) and drag over a circuit, or hold a blueprint or book and press <Code>Ctrl+Alt+V</Code> (or <Code>Send to library</Code> next to the game's blueprint windows): it is kept in the library (<Code>B</Code>).
          </p>
        )}
      </Section>

      <Section title="Live view">
        {watching !== null ? (
          <>
            <div className="flex items-center gap-2">
              <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold">LIVE</span>
              <span className="font-mono">game tick {tick}</span>
              <Button className="ml-auto" onClick={onStop}>
                Stop
              </Button>
            </div>
            {rate && <Rate {...rate} />}
            <p className="text-zinc-500">
              The board, inspector, logic analyzer and Trains tab show the game. Editing the board ends the live view
              {status?.joined && (status.viewers ?? 0) > 1 ? ' here; the others keep watching.' : '.'}
            </p>
          </>
        ) : (
          <p className="text-zinc-500">Follow the board, or load a selection with “watch live”, to see the game's signals and trains here.</p>
        )}
        {/* worth a word only when somebody else is, or could be, in it: alone there is nothing to share */}
        {status?.owner !== undefined && (!status.joined || (status.viewers ?? 0) > 1) && (
          <div className="rounded border border-zinc-700 bg-zinc-900 p-2 space-y-1.5" data-testid="shared-watch">
            {status.joined ? (
              <p>
                Shared watch · started by <b>{status.owner}</b> · {status.viewers} watching
              </p>
            ) : (
              <>
                <p>
                  <b>{status.owner}</b> is watching a circuit in this game ({status.viewers} watching).
                </p>
                <Button primary disabled={!online} onClick={onJoin}>
                  Join and watch it too
                </Button>
                <p className="text-zinc-500">Their circuit replaces the board (Ctrl+Z brings it back).</p>
              </>
            )}
          </div>
        )}
        <div className="flex items-center gap-1">
          <span className="text-zinc-500 w-16">Speed</span>
          {SPEEDS.map((s) => (
            <Button key={s.speed} disabled={!online} className={status?.speed !== undefined && Math.abs(status.speed - s.speed) < 0.001 ? '!border-amber-500 text-amber-300' : ''} onClick={() => onSpeed(s.speed)}>
              {s.label}
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-zinc-500 w-16">Ticks</span>
          <Button disabled={!online || paused} onClick={onPause}>
            Pause game
          </Button>
          <Button primary={paused && canResume} disabled={!bridge.online || !paused || !canResume} onClick={onResume}>
            Resume game
          </Button>
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={pauseOnBreakpoint} onChange={(e) => setPauseOnBreakpoint(e.target.checked)} /> Pause the game when a breakpoint hits
        </label>
        <p className="text-zinc-500 leading-relaxed">
          Step a paused game from inside it with <Code>Ctrl+Alt+O</Code> or <Code>/cnsim-step 10</Code>; every stepped tick shows up here.{' '}
          <Code>Ctrl+Alt+P</Code> pauses and resumes there too.
        </p>
      </Section>
    </div>
  );
};
