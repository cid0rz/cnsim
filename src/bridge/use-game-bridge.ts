import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_GAME_PORT, FromGame, GameCapture, GameFollow, GameFrame, GameStatus, ToGame } from '../core/live.js';

export interface ReceivedCapture extends GameCapture {
  /** Distinguishes successive captures, held blueprints included. */
  seq: number;
}

export interface GameBridge {
  /** null while finding out; false when the app is not served by `npm run dev` or `vite preview`. */
  available: boolean | null;
  /** The game is answering. */
  online: boolean;
  /** Ticks are paused in the game. */
  paused: boolean;
  /** The mod hears the app while paused, so it can be resumed from here. */
  canResume: boolean;
  gamePort: number;
  status?: GameStatus;
  capture?: ReceivedCapture;
  /** Resolves to an explanation when the message could not be handed to the game. */
  send: (message: ToGame) => Promise<string | undefined>;
}

export interface BridgeHandlers {
  onFrame: (frame: GameFrame) => void;
  onCapture: (capture: ReceivedCapture) => void;
  /** The app's own blueprint was found in the game. */
  onFollow: (found: GameFollow) => void;
  onNotice: (message: Extract<FromGame, { t: 'done' | 'error' }>) => void;
}

/** The browser's end of the live bridge (see tools/factorio/bridge-plugin.ts). */
export function useGameBridge(enabled: boolean, handlers: BridgeHandlers): GameBridge {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [online, setOnline] = useState(false);
  const [gamePort, setGamePort] = useState(DEFAULT_GAME_PORT);
  const [status, setStatus] = useState<GameStatus>();
  const [paused, setPaused] = useState(false);
  const [capture, setCapture] = useState<ReceivedCapture>();
  const latest = useRef(handlers);
  latest.current = handlers;
  const seq = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    const events = new EventSource('/bridge/events');
    events.onmessage = (event) => {
      const data = JSON.parse(event.data) as { kind: 'link'; online: boolean; gamePort: number } | { kind: 'game'; message: FromGame };
      setAvailable(true);
      if (data.kind === 'link') {
        setOnline(data.online);
        setGamePort(data.gamePort);
        return;
      }
      const m = data.message;
      if (m.t === 'status') {
        // older mods only answer while running
        setPaused(m.paused ?? false);
        // the list of mods comes once, with the answer to hello: it is kept while the others come
        setStatus((old) => ({ ...m, mods: m.mods ?? old?.mods }));
      } else if (m.t === 'frame') {
        setPaused(m.paused);
        latest.current.onFrame(m);
      } else if (m.t === 'capture' && 'follow' in m) latest.current.onFollow(m);
      else if (m.t === 'capture') {
        const received = { ...m, seq: ++seq.current };
        // a circuit asked for with Join is loaded at once, so there is nothing to offer
        if (!m.shared) setCapture(received);
        latest.current.onCapture(received);
      } else latest.current.onNotice(m);
    };
    events.onerror = () => {
      setOnline(false);
      // a stream that never opened means there is no relay; otherwise the browser retries by itself
      if (events.readyState === EventSource.CLOSED) setAvailable(false);
    };
    return () => events.close();
  }, [enabled]);

  const send = useCallback(async (message: ToGame) => {
    try {
      const response = await fetch('/bridge/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(message) });
      if (response.ok && message.t === 'pause') setPaused(true);
      return response.ok ? undefined : (await response.text()) || `The relay answered ${response.status}.`;
    } catch {
      return 'The app server is not reachable.';
    }
  }, []);

  return { available, online, paused, canResume: status?.paused !== undefined, gamePort, status, capture, send };
}
