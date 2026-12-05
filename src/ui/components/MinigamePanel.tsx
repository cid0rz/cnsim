import React, { useEffect, useState } from 'react';
import { ChallengeReport, StoredChallenge, runChallenge, setupChallenge } from '../../core/challenge.js';
import { CustomChallenges } from './CustomChallenges.js';
import { checkWords, stimulusWords } from './challenge-words.js';
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { PUZZLE_LEVELS, setupLevel, runLevelTest, TestReport } from '../../minigame/puzzle-definitions.js';
import { SOLUTIONS } from '../../minigame/solutions.js';
import { Builder } from '../../minigame/builder.js';
import { CheckCircle2, XCircle, Lightbulb, Play, RotateCcw, Trophy, Eye, StepForward } from 'lucide-react';

interface Props {
  world: SimulationWorld;
  onBeforeChange: () => void;
  onLevelLoaded: () => void;
  activeLevel: string | null;
  /** Shows a test on the board, stopped at `tick`: of one of a player-made challenge's cases, or a level's. */
  onStep: (caseIndex: number | undefined, tick: number) => void;
  /** The test shown on the board now. */
  stepping?: { caseIndex?: number };
  mine: StoredChallenge[];
  onNew: () => void;
  onEditChallenge: (c: StoredChallenge) => void;
  onShare: (c: StoredChallenge) => void;
  onDownload: (c: StoredChallenge) => void;
  onDelete: (c: StoredChallenge) => void;
  onImport: (text: string) => string | undefined;
}

const STORAGE_KEY = 'cnsim.solved';
const BEST_KEY = 'cnsim.best';

interface Best {
  combinators: number;
  entities: number;
  /** Worst-case reaction time in ticks (undefined when no output reacted). */
  latency?: number;
}

function loadBest(): Record<string, Best> {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}');
  } catch {
    return {};
  }
}

function loadSolved(): string[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
  } catch {
    return [];
  }
}

export const MinigamePanel: React.FC<Props> = (props) => {
  const { world, onBeforeChange, onLevelLoaded, activeLevel, onStep, stepping, mine, onNew, onEditChallenge, onShare, onDownload, onDelete, onImport } = props;
  const [custom, setCustom] = useState<ChallengeReport | null>(null);
  const [solved, setSolved] = useState<string[]>(loadSolved);
  const [hintsShown, setHintsShown] = useState(0);
  const [report, setReport] = useState<TestReport | null>(null);
  const [best, setBest] = useState<Record<string, Best>>(loadBest);
  const [stats, setStats] = useState<Best | null>(null);
  const level = PUZZLE_LEVELS.find((l) => l.id === activeLevel) ?? null;
  const own = world.challengeDef && world.challengeDef.id === activeLevel ? world.challengeDef : null;

  useEffect(() => {
    setHintsShown(0);
    setReport(null);
    setStats(null);
    setCustom(null);
  }, [activeLevel]);

  const start = (id: string) => {
    const lvl = PUZZLE_LEVELS.find((l) => l.id === id)!;
    if (world.entities.size > 0 && !confirm('Load this challenge? The current board will be replaced (Ctrl+Z restores it).')) return;
    onBeforeChange();
    setupLevel(world, lvl);
    onLevelLoaded();
  };

  /** Remembers a solved challenge, and the smallest and fastest solution of it. */
  const record = (id: string, passed: boolean, latency?: number) => {
    // what the player built (fixtures are locked and excluded)
    const built = Array.from(world.entities.values()).filter((e) => !e.locked);
    const cur: Best = { combinators: built.filter((e) => e.isCombinator).length, entities: built.length, latency };
    setStats(passed ? cur : null);
    if (passed) {
      const prev = best[id];
      const smaller = !prev || cur.combinators < prev.combinators || (cur.combinators === prev.combinators && cur.entities < prev.entities);
      const lat = [cur.latency, prev?.latency].filter((v): v is number => v !== undefined);
      const merged: Best = {
        combinators: smaller ? cur.combinators : prev!.combinators,
        entities: smaller ? cur.entities : prev!.entities,
        latency: lat.length ? Math.min(...lat) : undefined
      };
      if (!prev || merged.combinators !== prev.combinators || merged.entities !== prev.entities || merged.latency !== prev.latency) {
        const next = { ...best, [id]: merged };
        setBest(next);
        try {
          localStorage.setItem(BEST_KEY, JSON.stringify(next));
        } catch {
          /* ignore */
        }
      }
    }
    if (passed && !solved.includes(id)) {
      const next = [...solved, id];
      setSolved(next);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
    }
  };

  const verify = () => {
    if (level) {
      const r = runLevelTest(world, level);
      setReport(r);
      record(level.id, r.passed, r.latency?.worst);
    } else if (own) {
      const r = runChallenge(world, own);
      setCustom(r);
      record(own.id, r.passed);
    }
  };

  const play = (c: StoredChallenge) => {
    if (world.entities.size > 0 && !confirm('Load this challenge? The current board will be replaced (Ctrl+Z restores it).')) return;
    onBeforeChange();
    setupChallenge(world, c.def);
    onLevelLoaded();
  };

  const idx = level ? PUZZLE_LEVELS.indexOf(level) : -1;

  return (
    <div className="p-3 space-y-3 text-zinc-100">
      <div className="flex items-center gap-2">
        <Trophy className="w-4 h-4 text-amber-400" />
        <span className="text-xs font-semibold uppercase tracking-wider text-amber-300">Challenges</span>
        <span className="text-[10px] text-zinc-500 ml-auto">
          {PUZZLE_LEVELS.filter((l) => solved.includes(l.id)).length}/{PUZZLE_LEVELS.length} solved
        </span>
      </div>
      <CustomChallenges
        challenges={mine}
        activeId={activeLevel}
        solved={solved}
        onPlay={play}
        onNew={onNew}
        onEdit={onEditChallenge}
        onShare={onShare}
        onDownload={onDownload}
        onDelete={onDelete}
        onImport={onImport}
      />

      <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">Built in</div>
      <div className="space-y-1">
        {PUZZLE_LEVELS.map((l, i) => (
          <button
            key={l.id}
            onClick={() => start(l.id)}
            className={`w-full text-left px-2 py-1.5 rounded border text-xs flex items-center gap-2 ${
              l.id === activeLevel ? 'bg-amber-500/15 border-amber-500/60' : 'bg-zinc-800/50 border-zinc-800 hover:bg-zinc-800'
            }`}
          >
            {solved.includes(l.id) ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> : <span className="w-3.5 h-3.5 rounded-full border border-zinc-600 shrink-0" />}
            <span className="flex-1 truncate">
              <span className="text-zinc-500 font-mono mr-1">{i + 1}</span>
              {l.title}
            </span>
            <span className="text-[9px] text-zinc-500">{l.difficulty}</span>
          </button>
        ))}
      </div>

      {own && (
        <div className="border-t border-zinc-800 pt-3 space-y-3">
          <div>
            <h3 className="text-sm font-semibold">{own.title}</h3>
            <p className="text-[10px] text-zinc-500">{own.difficulty}</p>
            {own.description && <p className="text-xs text-zinc-400 mt-1 leading-relaxed whitespace-pre-wrap">{own.description}</p>}
          </div>
          {own.objective && (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded p-2 text-xs text-amber-100 leading-relaxed whitespace-pre-wrap">
              <b>Goal:</b> {own.objective}
            </div>
          )}
          <p className="text-[11px] text-zinc-500">Yellow-outlined entities are fixtures: you can wire them but not move or delete them. Build the rest yourself.</p>
          <div className="space-y-1">
            {own.hints.slice(0, hintsShown).map((h, i) => (
              <div key={i} className="text-[11px] text-sky-200 bg-sky-900/20 border border-sky-800/40 rounded px-2 py-1">
                💡 {h}
              </div>
            ))}
            {hintsShown < own.hints.length && (
              <button onClick={() => setHintsShown(hintsShown + 1)} className="text-[11px] text-sky-300 hover:text-sky-200 flex items-center gap-1">
                <Lightbulb className="w-3 h-3" /> Show hint ({hintsShown + 1}/{own.hints.length})
              </button>
            )}
          </div>
          <div className="space-y-1">
            {own.cases.map((c, i) => {
              const result = custom?.cases[i];
              const failed = result?.results.find((r) => !r.passed);
              const failedCheck = failed && c.checks.find((k) => k.id === failed.checkId);
              return (
                <div
                  key={c.id}
                  className={`rounded border p-1.5 ${stepping?.caseIndex === i ? 'border-sky-600 bg-sky-500/10' : result ? (result.passed ? 'border-emerald-700/50' : 'border-red-800/60 bg-red-900/10') : 'border-zinc-800'}`}
                >
                  <div className="flex items-center gap-1.5 text-xs">
                    {result ? (
                      result.passed ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <XCircle className="w-3.5 h-3.5 text-red-400" />
                    ) : (
                      <span className="w-3.5 h-3.5 rounded-full border border-zinc-600" />
                    )}
                    <span className="flex-1 truncate">{c.name}</span>
                    <button onClick={() => onStep(i, 0)} title="Watch this test on the board, tick by tick" className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-sky-300">
                      <StepForward className="w-3 h-3" /> Step
                    </button>
                  </div>
                  {failedCheck && (
                    <button onClick={() => onStep(i, failed!.failTick ?? 0)} title="Show this moment on the board" className="block text-left text-[11px] text-red-300 hover:underline mt-1">
                      {failed!.failTick === undefined ? 'A piece is missing' : `At tick ${failed!.failTick} got ${failed!.actual}`} · expected {checkWords(world, failedCheck)}
                    </button>
                  )}
                  <details className="mt-1 text-[11px] text-zinc-400">
                    <summary className="cursor-pointer hover:text-zinc-200">
                      {c.stimuli.length} stimul{c.stimuli.length === 1 ? 'us' : 'i'}, {c.checks.length} check{c.checks.length === 1 ? '' : 's'}
                    </summary>
                    {c.stimuli.map((s) => (
                      <div key={s.id} className="pl-3 text-amber-200/80">⚡ {stimulusWords(world, s)}</div>
                    ))}
                    {c.checks.map((k) => (
                      <div key={k.id} className="pl-3 text-sky-200/80">✓ {checkWords(world, k)}</div>
                    ))}
                  </details>
                </div>
              );
            })}
          </div>
          <div className="flex gap-2">
            <button onClick={verify} className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold">
              <Play className="w-3.5 h-3.5" /> Run tests
            </button>
            <button
              onClick={() => {
                if (!confirm('Reset this challenge? Your circuit will be removed (Ctrl+Z restores it).')) return;
                onBeforeChange();
                setupChallenge(world, own);
                setCustom(null);
                onLevelLoaded();
              }}
              title="Reset level"
              className="px-2 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
          {custom && (
            <div className={`rounded border p-2 text-[11px] ${custom.passed ? 'bg-emerald-900/20 border-emerald-700/50' : 'bg-red-900/20 border-red-800/50'}`}>
              <div className="font-semibold">{custom.passed ? '✅ All tests passed!' : '❌ Not yet'}</div>
              {custom.passed && stats && (
                <div className="text-zinc-300">
                  Your solution: <b>{stats.combinators}</b> combinator{stats.combinators === 1 ? '' : 's'}, {stats.entities} entit{stats.entities === 1 ? 'y' : 'ies'}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {level && (
        <div className="border-t border-zinc-800 pt-3 space-y-3">
          <div>
            <h3 className="text-sm font-semibold">
              <span className="text-zinc-500 font-mono mr-1">{idx + 1}</span>
              {level.title}
            </h3>
            <p className="text-xs text-zinc-400 mt-1 leading-relaxed">{level.description}</p>
          </div>
          <div className="bg-amber-500/10 border border-amber-500/30 rounded p-2 text-xs text-amber-100 leading-relaxed">
            <b>Goal:</b> {level.objective}
          </div>
          <p className="text-[11px] text-zinc-500">Yellow-outlined entities are fixtures: you can wire them but not move or delete them. Build the rest yourself.</p>
          <div className="space-y-1">
            {level.hints.slice(0, hintsShown).map((h, i) => (
              <div key={i} className="text-[11px] text-sky-200 bg-sky-900/20 border border-sky-800/40 rounded px-2 py-1">
                💡 {h}
              </div>
            ))}
            {hintsShown >= level.hints.length && SOLUTIONS[level.id] && (
              <button
                onClick={() => {
                  if (!confirm('Show the reference solution? It replaces your board (Ctrl+Z restores it) and the challenge will not count as solved by you.')) return;
                  onBeforeChange();
                  setupLevel(world, level);
                  SOLUTIONS[level.id](new Builder(world));
                  world.resetSimulation();
                  setReport(null);
                  onLevelLoaded();
                }}
                className="text-[11px] text-fuchsia-300 hover:text-fuchsia-200 flex items-center gap-1"
              >
                <Eye className="w-3 h-3" /> Show a reference solution
              </button>
            )}
            {hintsShown < level.hints.length && (
              <button onClick={() => setHintsShown(hintsShown + 1)} className="text-[11px] text-sky-300 hover:text-sky-200 flex items-center gap-1">
                <Lightbulb className="w-3 h-3" /> Show hint ({hintsShown + 1}/{level.hints.length})
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <button onClick={verify} className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold">
              <Play className="w-3.5 h-3.5" /> Run tests
            </button>
            <button
              onClick={() => onStep(undefined, 0)}
              title="Watch the test on the board, tick by tick"
              className={`flex items-center gap-1 px-2 rounded text-xs ${stepping ? 'bg-sky-700 hover:bg-sky-600' : 'bg-zinc-800 hover:bg-zinc-700 text-sky-300'}`}
            >
              <StepForward className="w-3.5 h-3.5" /> Step
            </button>
            <button
              onClick={() => {
                if (!confirm('Reset this challenge? Your circuit will be removed (Ctrl+Z restores it).')) return;
                onBeforeChange();
                setupLevel(world, level);
                setReport(null);
                onLevelLoaded();
              }}
              title="Reset level"
              className="px-2 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
          {report && (
            <div className={`rounded border p-2 text-[11px] space-y-0.5 ${report.passed ? 'bg-emerald-900/20 border-emerald-700/50' : 'bg-red-900/20 border-red-800/50'}`}>
              <div className="font-semibold mb-1">{report.passed ? '✅ All tests passed!' : '❌ Not yet'}</div>
              {report.passed && stats && (
                <div className="text-zinc-300 mb-1">
                  Your solution: <b>{stats.combinators}</b> combinator{stats.combinators === 1 ? '' : 's'}, {stats.entities} entit{stats.entities === 1 ? 'y' : 'ies'}
                  {best[level.id] && <span className="text-zinc-500"> · best {best[level.id].combinators} / {best[level.id].entities}</span>}
                  {stats.latency !== undefined && (
                    <div title="Ticks between an input change and the first reaction of an output, worst case over the test">
                      Reaction time: <b>{stats.latency}</b> tick{stats.latency === 1 ? '' : 's'} ({(stats.latency / 60).toFixed(2)} s)
                      {best[level.id]?.latency !== undefined && <span className="text-zinc-500"> · best {best[level.id].latency}</span>}
                    </div>
                  )}
                </div>
              )}
              {report.log.map((l, i) => (
                <div key={i} className="flex gap-1.5">
                  {l.ok ? <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0 mt-0.5" /> : <XCircle className="w-3 h-3 text-red-400 shrink-0 mt-0.5" />}
                  <button onClick={() => onStep(undefined, l.tick)} title={`Show tick ${l.tick} on the board`} className={`text-left hover:underline ${l.ok ? 'text-zinc-300' : 'text-red-200'}`}>
                    {l.text}
                  </button>
                </div>
              ))}
              {report.passed && idx < PUZZLE_LEVELS.length - 1 && (
                <button onClick={() => start(PUZZLE_LEVELS[idx + 1].id)} className="mt-2 w-full py-1 rounded bg-amber-600 hover:bg-amber-500 text-zinc-950 font-semibold">
                  Next challenge →
                </button>
              )}
            </div>
          )}
          <p className="text-[10px] text-zinc-600">Run tests works on a copy of your board. Step shows the test on the board itself.</p>
        </div>
      )}
    </div>
  );
};
