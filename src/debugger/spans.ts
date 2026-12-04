/**
 * The vertical scale of each analyzer channel. A channel remembers the widest range it has had, so
 * that its trace stays where it is when a large or negative value leaves the window or comes back:
 * the scale only ever widens, until the user asks to fit it again. Zero is always part of it.
 */
export interface Span {
  min: number;
  max: number;
}

interface Channel extends Span {
  /** The probe the channel belongs to. */
  owner: string;
  /** Moments already taken into account. */
  seen: WeakSet<object>;
}

/** A flat channel still needs some height. */
const open = ({ min, max }: Span): Span => ({ min, max: min === max ? min + 1 : max });

/**
 * The span with a value in it: a breakpoint's, so that its line is where it belongs even before the
 * trace has reached it. It is not remembered: changing the value moves the scale back.
 */
export function including({ min, max }: Span, value: number | undefined): Span {
  return value === undefined ? { min, max } : { min: Math.min(min, value), max: Math.max(max, value) };
}

export class SpanMemory {
  private channels = new Map<string, Channel>();

  /**
   * The channel's range after taking in the moments of `history` (oldest first) that are new since
   * the last call. `history` may have lost old moments or its newest ones (a step back) in between.
   */
  update<S extends object>(key: string, owner: string, history: readonly S[], value: (s: S) => number): Span {
    let c = this.channels.get(key);
    if (!c) this.channels.set(key, (c = { owner, min: 0, max: 0, seen: new WeakSet() }));
    for (let i = history.length - 1; i >= 0 && !c.seen.has(history[i]); i--) {
      c.seen.add(history[i]);
      const v = value(history[i]);
      if (v < c.min) c.min = v;
      if (v > c.max) c.max = v;
    }
    return open(c);
  }

  /** Forgets what the channel had and fits it to the last `count` moments. */
  fit<S extends object>(key: string, owner: string, history: readonly S[], count: number, value: (s: S) => number): Span {
    const c: Channel = { owner, min: 0, max: 0, seen: new WeakSet(history) };
    for (const s of history.slice(Math.max(0, history.length - count))) {
      const v = value(s);
      if (v < c.min) c.min = v;
      if (v > c.max) c.max = v;
    }
    this.channels.set(key, c);
    return open(c);
  }

  /** Drops the channels of probes that are gone. */
  keep(owners: ReadonlySet<string>): void {
    for (const [key, c] of this.channels) if (!owners.has(c.owner)) this.channels.delete(key);
  }
}
