import { describe, it, expect } from 'vitest';
import { SpanMemory } from '../src/debugger/spans.js';

interface Moment {
  v: number;
}
const moments = (...values: number[]): Moment[] => values.map((v) => ({ v }));
const value = (m: Moment) => m.v;

describe('analyzer scales', () => {
  it('include zero, and give a flat channel some height', () => {
    const memory = new SpanMemory();
    expect(memory.update('a', 'p', [], value)).toEqual({ min: 0, max: 1 });
    expect(memory.update('b', 'p', moments(5, 8), value)).toEqual({ min: 0, max: 8 });
    expect(memory.update('c', 'p', moments(-4), value)).toEqual({ min: -4, max: 0 });
  });

  it('widen with new values and never shrink when they are gone', () => {
    const memory = new SpanMemory();
    let history = moments(10, 3);
    expect(memory.update('a', 'p', history, value)).toEqual({ min: 0, max: 10 });
    history = [...history, ...moments(-5)];
    expect(memory.update('a', 'p', history, value)).toEqual({ min: -5, max: 10 });
    // the extremes drop out of the history: the trace stays where it was
    history = [...history.slice(3), ...moments(1, 2)];
    expect(memory.update('a', 'p', history, value)).toEqual({ min: -5, max: 10 });
  });

  it('take in everything that happened since the last look, not only the newest', () => {
    const memory = new SpanMemory();
    const history = moments(1);
    memory.update('a', 'p', history, value);
    history.push(...moments(50, -50, 2));
    expect(memory.update('a', 'p', history, value)).toEqual({ min: -50, max: 50 });
  });

  it('take in moments run again after a step back, looking at each only once', () => {
    const memory = new SpanMemory();
    const history = moments(1, 2, 3);
    let looked = 0;
    const counted = (m: Moment) => (looked++, m.v);
    memory.update('a', 'p', history, counted);
    history.pop();
    memory.update('a', 'p', history, counted);
    expect(looked).toBe(3);
    history.push(...moments(9));
    expect(memory.update('a', 'p', history, counted)).toEqual({ min: 0, max: 9 });
    expect(looked).toBe(4);
  });

  it('fit the window again when asked, and widen from there', () => {
    const memory = new SpanMemory();
    const history = moments(1000, -1000, 2, 4);
    memory.update('a', 'p', history, value);
    expect(memory.fit('a', 'p', history, 2, value)).toEqual({ min: 0, max: 4 });
    expect(memory.update('a', 'p', history, value)).toEqual({ min: 0, max: 4 });
    history.push(...moments(6));
    expect(memory.update('a', 'p', history, value)).toEqual({ min: 0, max: 6 });
  });

  it('are forgotten with their probe', () => {
    const memory = new SpanMemory();
    memory.update('a', 'p', moments(100), value);
    memory.update('b', 'q', moments(100), value);
    memory.keep(new Set(['q']));
    expect(memory.update('a', 'p', moments(1), value)).toEqual({ min: 0, max: 1 });
    expect(memory.update('b', 'q', [], value)).toEqual({ min: 0, max: 100 });
  });
});
