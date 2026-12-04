/**
 * The signals a place (a pin, an output) has carried, so that what shows them keeps their line once
 * they have appeared: a signal that comes and goes does not make anything jump.
 */
import { SignalMap, compareSignalKeys } from '../core/types/signal.js';

interface Place {
  keys: Set<string>;
  /** Moments already taken into account. */
  seen: WeakSet<object>;
}

export class SeenSignals {
  private places = new Map<string, Place>();

  /**
   * The keys the place has carried, in the order they appeared (those appearing together in the
   * game's order), after taking in the moments of `history` (oldest first) new since the last call.
   * The newest moment is always read again: an edit while paused changes it in place.
   */
  update<S extends object>(place: string, history: readonly S[], signals: (s: S) => SignalMap): string[] {
    let p = this.places.get(place);
    if (!p) this.places.set(place, (p = { keys: new Set(), seen: new WeakSet() }));
    let from = history.length;
    while (from > 0 && !p.seen.has(history[from - 1])) from--;
    for (let i = Math.min(from, Math.max(0, history.length - 1)); i < history.length; i++) {
      p.seen.add(history[i]);
      this.take(p, signals(history[i]));
    }
    return Array.from(p.keys);
  }

  /** Adds what the place carries now, for what no moment of the history holds. */
  add(place: string, now: SignalMap): string[] {
    let p = this.places.get(place);
    if (!p) this.places.set(place, (p = { keys: new Set(), seen: new WeakSet() }));
    this.take(p, now);
    return Array.from(p.keys);
  }

  /** Forgets everything the place had but what it carries now. */
  forget(place: string, now: SignalMap): void {
    const p = this.places.get(place);
    if (p) p.keys = new Set(Object.keys(now).sort(compareSignalKeys));
  }

  /** Drops the places `wanted` no longer names. */
  keep(wanted: (place: string) => boolean): void {
    for (const place of this.places.keys()) if (!wanted(place)) this.places.delete(place);
  }

  private take(p: Place, signals: SignalMap): void {
    const fresh = Object.keys(signals).filter((key) => !p.keys.has(key));
    for (const key of fresh.sort(compareSignalKeys)) p.keys.add(key);
  }
}
