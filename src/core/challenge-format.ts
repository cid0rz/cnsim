/**
 * A challenge someone made: the pieces its tests use and the tests themselves. It comes from other
 * people through links and files, so everything read from one is rebuilt field by field.
 */
import { COMPARATORS } from './math/conditions.js';
import type { Check, CheckMode, Stimulus, TestCase } from './engine/test-bench.js';
import type { BlueprintData } from './blueprint/serialize.js';
import { checkParts } from './unpack.js';
import type { SignalID } from './types/signal.js';

export const DIFFICULTIES = ['Beginner', 'Intermediate', 'Advanced', 'Expert'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export interface ChallengeInfo {
  title: string;
  difficulty: Difficulty;
  description: string;
  objective: string;
  hints: string[];
}

export interface ChallengeDef extends ChallengeInfo {
  format: 1;
  id: string;
  /** The fixtures alone, as a saved board: no wires, every piece locked. */
  fixtures: BlueprintData;
  cases: TestCase[];
}

/** Limits that keep a challenge from anywhere quick to open and to run. */
export const MAX_CASES = 50;
export const MAX_ITEMS = 500;
export const MAX_CASE_TICKS = 20_000;
export const MAX_FIXTURES = 500;
const MAX_TEXT = 4000;

const isObject = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);

function fail(what: string): never {
  throw new Error(`This challenge is damaged: ${what}.`);
}

const text = (v: unknown, most = MAX_TEXT) => (typeof v === 'string' ? v.slice(0, most) : '');
const list = (v: unknown, most: number, what: string): any[] => {
  if (!Array.isArray(v)) fail(`${what} is not a list`);
  if (v.length > most) fail(`it has too many ${what}`);
  return v;
};
const whole = (v: unknown, min: number, max: number, what: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(`${what} is not a number`);
  return Math.min(max, Math.max(min, Math.trunc(v)));
};
const optional = (v: unknown, what: string, min = 0) => (v === undefined || v === null ? undefined : whole(v, min, MAX_CASE_TICKS, what));

function signal(v: unknown): SignalID {
  if (!isObject(v) || typeof v.name !== 'string') fail('a signal has no name');
  const out: any = { name: v.name.slice(0, 200) };
  if (typeof v.type === 'string') out.type = v.type.slice(0, 40);
  if (typeof v.quality === 'string') out.quality = v.quality.slice(0, 40);
  return out;
}

const target = (v: unknown) => {
  if (!isObject(v)) fail('a test has no pin');
  return { entityId: whole(v.entityId, 1, 1e9, 'a pin'), connectorId: whole(v.connectorId, 0, 16, 'a pin') };
};

function stimulus(v: unknown, i: number): Stimulus {
  if (!isObject(v) || !isObject(v.schedule)) fail('a stimulus has no schedule');
  const s = v.schedule;
  return {
    id: `st${i}`,
    enabled: true,
    target: target(v.target),
    signals: list(v.signals, MAX_ITEMS, 'signals').map((x) => ({ signal: signal(x?.signal), count: whole(x?.count, -2147483648, 2147483647, 'a count') })),
    schedule: {
      from: whole(s.from, 0, MAX_CASE_TICKS, 'a start tick'),
      to: optional(s.to, 'an end tick'),
      period: optional(s.period, 'a period', 1),
      width: optional(s.width, 'a width', 1)
    }
  };
}

function check(v: unknown, i: number): Check {
  if (!isObject(v)) fail('a check is empty');
  const mode: CheckMode = v.mode === 'lamp' || v.mode === 'output' ? v.mode : 'network';
  if (!COMPARATORS.includes(v.comparator)) fail('a check has an unknown comparison');
  return {
    id: `ck${i}`,
    enabled: true,
    target: target(v.target),
    mode,
    signal: mode === 'lamp' ? undefined : signal(v.signal),
    comparator: v.comparator,
    value: whole(v.value, -2147483648, 2147483647, 'a value'),
    from: whole(v.from, 0, MAX_CASE_TICKS, 'a check tick'),
    to: optional(v.to, 'a check tick')
  };
}

export function readCases(v: unknown): TestCase[] {
  const cases = list(v, MAX_CASES, 'test cases').map((c, i): TestCase => {
    if (!isObject(c)) fail('a test case is empty');
    return {
      id: `tc${i}`,
      name: text(c.name, 200) || `Test ${i + 1}`,
      duration: whole(c.duration, 1, MAX_CASE_TICKS, 'a duration'),
      stimuli: list(c.stimuli, MAX_ITEMS, 'stimuli').map(stimulus),
      checks: list(c.checks, MAX_ITEMS, 'checks').map(check)
    };
  });
  if (!cases.length) fail('it has no test case');
  if (cases.some((c) => !c.checks.length)) fail('a test case checks nothing');
  return cases;
}

/** The challenge in a parsed object; throws when it is not one. */
export function readChallenge(v: unknown): ChallengeDef {
  if (!isObject(v) || v.format !== 1) throw new Error('This is not a CNSim challenge, or it was made by a newer version.');
  const f = v.fixtures;
  if (!isObject(f) || f.item !== 'blueprint') fail('it has no fixtures');
  const entities = list(f.entities, MAX_FIXTURES, 'fixtures');
  const sound = entities.every(
    (e) => isObject(e) && typeof e.name === 'string' && Number.isInteger(e.entity_number) && Number.isFinite(e.position?.x) && Number.isFinite(e.position?.y)
  );
  if (!entities.length || !sound) fail('its fixtures cannot be read');
  checkParts(f, 'challenge');
  return {
    format: 1,
    id: text(v.id, 80) || fail('it has no id'),
    title: text(v.title, 120) || 'Untitled challenge',
    difficulty: DIFFICULTIES.includes(v.difficulty) ? v.difficulty : 'Beginner',
    description: text(v.description),
    objective: text(v.objective),
    hints: (Array.isArray(v.hints) ? v.hints : []).slice(0, 20).map((h: unknown) => text(h)).filter(Boolean),
    // a copy, and only the entities: wires would be part of the answer
    fixtures: JSON.parse(JSON.stringify({ item: 'blueprint', version: f.version, entities: entities.map((e) => ({ ...e, cnsim: { ...(isObject(e.cnsim) ? e.cnsim : {}), locked: true } })) })),
    cases: readCases(v.cases)
  };
}
