import React from 'react';
import { BOARD_KEY, browserStore, keepCopy } from '../../core/board-store.js';
import { boardFileName, downloadText } from '../download.js';

interface State {
  error?: Error;
  problem?: string;
}

/** What is shown instead of a blank page if the app fails, with ways to get the board back. */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = {};

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  private saved(): string | null {
    try {
      return browserStore().getItem(BOARD_KEY);
    } catch {
      return null;
    }
  }

  private startFresh = () => {
    const store = browserStore();
    const saved = this.saved();
    try {
      // the copy first: without it the board is not touched
      if (saved !== null) keepCopy(store, saved, 'set-aside', Date.now());
      store.removeItem(BOARD_KEY);
    } catch {
      return this.setState({ problem: 'There is no room to keep a copy. Download the board first, then clear this site’s data in the browser.' });
    }
    window.location.replace(window.location.pathname);
  };

  render() {
    const { error, problem } = this.state;
    if (!error) return this.props.children;
    const saved = this.saved();
    const button = 'px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700';
    return (
      <div className="h-screen w-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4">
        <div className="max-w-lg w-full bg-zinc-900 border border-zinc-700 rounded-lg p-5 text-sm space-y-3">
          <h1 className="font-bold text-amber-300">CNSim ran into a problem</h1>
          <p className="font-mono text-xs text-red-300 break-words">{error.message}</p>
          <p className="text-zinc-400 text-xs">Your saved boards are still there. Try reloading; if the problem comes back, the board on screen may be what causes it.</p>
          <div className="flex flex-wrap gap-2 text-xs">
            <button className="px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-zinc-950 font-semibold" onClick={() => window.location.reload()}>
              Reload
            </button>
            {saved !== null && (
              <button className={button} onClick={() => downloadText(boardFileName('recovered board'), saved)}>
                Download the board
              </button>
            )}
            <button className={button} onClick={this.startFresh} title="The board is kept among your saved boards">
              Set the board aside and start fresh
            </button>
          </div>
          {problem && <p className="text-red-400 text-xs">{problem}</p>}
        </div>
      </div>
    );
  }
}
