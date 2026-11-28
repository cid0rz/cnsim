import React from 'react';
import { GameBridge, ReceivedCapture } from '../../bridge/use-game-bridge.js';

interface Props {
  bridge: GameBridge;
  /** Id of the selection being watched. */
  watching: number | null;
  tick: number;
  pauseOnBreakpoint: boolean;
  setPauseOnBreakpoint: (on: boolean) => void;
  onSendBoard: () => void;
  onLoad: (capture: ReceivedCapture, watch: boolean) => void;
  onStop: () => void;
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

export const GamePanel: React.FC<Props> = ({ bridge, watching, tick, pauseOnBreakpoint, setPauseOnBreakpoint, onSendBoard, onLoad, onStop, onSpeed, onPause, onResume }) => {
  const { available, paused, canResume, status, capture, gamePort } = bridge;
  // whether the game hears the app: an old mod does not while paused
  const online = bridge.online && (!paused || canResume);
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
        {paused && !canResume && (
          <p className="text-zinc-400 leading-relaxed">
            This mod version cannot hear the app while paused. Continue in the game with <Code>/cnsim-resume</Code>, then quit Factorio and run{' '}
            <Code>npm run install-mod</Code>.
          </p>
        )}
        {!online && !paused && (
          <ol className="list-decimal pl-4 space-y-1 text-zinc-400 leading-relaxed">
            <li>
              Install the mod once with <Code>npm run install-mod</Code> and enable <b>CNSim bridge</b> under Mods.
            </li>
            <li>
              In Steam, set Factorio's launch options to <Code>--enable-lua-udp {gamePort}</Code>
            </li>
            <li>Load a game. A game in a menu or paused cannot answer; if you paused it here, type <Code>/cnsim-resume</Code>.</li>
          </ol>
        )}
      </Section>

      <Section title="Board → game">
        <Button primary disabled={!online} onClick={onSendBoard}>
          Send board to my cursor
        </Button>
        <p className="text-zinc-500">The circuit arrives as a blueprint ready to place. Nothing is added to your inventory.</p>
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
            In game: <Code>Ctrl+Alt+C</Code> (or the shortcut bar button) and drag over a circuit, or hold a blueprint and press <Code>Ctrl+Alt+V</Code>.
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
            <p className="text-zinc-500">The board, inspector and logic analyzer show the game. Editing the board ends the live view.</p>
          </>
        ) : (
          <p className="text-zinc-500">Load a selection with “watch live” to see the game's signals on the board.</p>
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
