import React, { useMemo, useState } from 'react';
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { caseLength, runCase } from '../../core/engine/test-bench.js';
import {
  ChallengeDef, ChallengeInfo, DIFFICULTIES, Difficulty, StoredChallenge, buildChallenge, fixtureIds, solvedAlready
} from '../../core/challenge.js';
import { prettyName } from '../../renderer/circuit-canvas.js';
import { EntityIcon } from './EntityIcon.js';
import { CheckCircle2, XCircle, AlertTriangle, X } from 'lucide-react';

interface Props {
  world: SimulationWorld;
  /** The challenge being changed; none for a new one. */
  existing?: StoredChallenge;
  /** Names a fixture on the board, as it will be shown to players. */
  onLabel: (labels: Map<number, string>) => void;
  /** Keeps the challenge; returns what is wrong when it cannot be kept. */
  onSave: (challenge: StoredChallenge, copyLink: boolean) => string | undefined;
  onClose: () => void;
}

const input = 'w-full bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs outline-none focus:border-amber-500';
const label = 'block text-[10px] uppercase tracking-wider text-zinc-500 font-semibold mb-1';

/** Turns test bench cases of the board on screen into a challenge: the board is the author's solution. */
export const ChallengeEditor: React.FC<Props> = ({ world, existing, onLabel, onSave, onClose }) => {
  const [title, setTitle] = useState(existing?.def.title ?? '');
  const [difficulty, setDifficulty] = useState<Difficulty>(existing?.def.difficulty ?? 'Beginner');
  const [description, setDescription] = useState(existing?.def.description ?? '');
  const [objective, setObjective] = useState(existing?.def.objective ?? '');
  const [hints, setHints] = useState(existing?.def.hints.join('\n') ?? '');
  const [chosen, setChosen] = useState<string[]>(() => world.bench.cases.filter((c) => c.checks.some((k) => k.enabled)).map((c) => c.id));
  const [labels, setLabels] = useState<Map<number, string>>(new Map());
  const [problem, setProblem] = useState<string>();

  const cases = world.bench.cases;
  // the author's circuit has to pass what it asks of others
  const results = useMemo(() => new Map(cases.map((c) => [c.id, runCase(world, c.id)])), [world, world.revision]);
  const picked = cases.filter((c) => chosen.includes(c.id));
  const pieces = fixtureIds(picked).map((id) => ({ id, entity: world.getEntity(id) }));

  const info = (): ChallengeInfo => ({
    title: title.trim() || 'Untitled challenge',
    difficulty,
    description: description.trim(),
    objective: objective.trim(),
    hints: hints.split('\n')
  });

  // what stands in the way, or deserves a second thought
  const draft = useMemo((): { error?: string; trivial?: boolean } => {
    try {
      return { trivial: solvedAlready(buildChallenge(world, info(), chosen, 'draft')) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [world, world.revision, chosen.join()]);
  const failing = picked.filter((c) => !results.get(c.id)?.passed);

  const save = (copyLink: boolean, asNew = false) => {
    let def: ChallengeDef;
    try {
      onLabel(labels);
      def = buildChallenge(world, info(), chosen, asNew ? undefined : existing?.def.id);
    } catch (e) {
      return setProblem((e as Error).message);
    }
    setProblem(onSave({ def, solution: world.serialize(), updatedAt: Date.now() }, copyLink));
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onMouseDown={onClose}>
      <div className="bg-zinc-900 border border-zinc-600 rounded-lg w-full max-w-3xl max-h-full flex flex-col text-xs text-zinc-200" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-4 py-2.5 border-b border-zinc-800">
          <h2 className="text-sm font-semibold flex-1">{existing ? 'Edit challenge' : 'New challenge'}</h2>
          <button onClick={onClose} aria-label="Close" className="text-zinc-500 hover:text-zinc-100">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-4 grid gap-4 md:grid-cols-2">
          <div className="space-y-3">
            <div>
              <span className={label}>Title</span>
              <input autoFocus aria-label="Title" value={title} onChange={(e) => setTitle(e.target.value)} className={input} placeholder="e.g. The comfort zone" />
            </div>
            <div>
              <span className={label}>Difficulty</span>
              <select aria-label="Difficulty" value={difficulty} onChange={(e) => setDifficulty(e.target.value as Difficulty)} className={input}>
                {DIFFICULTIES.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </div>
            <div>
              <span className={label}>Goal</span>
              <textarea aria-label="Goal" value={objective} onChange={(e) => setObjective(e.target.value)} rows={2} className={input} placeholder="What the circuit has to do" />
            </div>
            <div>
              <span className={label}>Story or explanation (optional)</span>
              <textarea aria-label="Description" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className={input} />
            </div>
            <div>
              <span className={label}>Hints, one per line (optional)</span>
              <textarea aria-label="Hints" value={hints} onChange={(e) => setHints(e.target.value)} rows={3} className={input} />
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <span className={label}>Tests (from the test bench)</span>
              {cases.length === 0 && <p className="text-zinc-500">The test bench has no test case yet. Make one with ⚡ stimuli and ✓ checks first.</p>}
              {cases.map((c) => {
                const r = results.get(c.id)!;
                return (
                  <label key={c.id} className="flex items-center gap-2 py-0.5">
                    <input type="checkbox" checked={chosen.includes(c.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, c.id] : chosen.filter((x) => x !== c.id))} />
                    <span className="flex-1 truncate">{c.name}</span>
                    <span className="text-[10px] text-zinc-500">{caseLength(c)} ticks</span>
                    {r.passed ? (
                      <span className="flex items-center gap-1 text-emerald-400" title="Your circuit passes it">
                        <CheckCircle2 className="w-3.5 h-3.5" /> passes
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-red-300" title="Your circuit does not pass it">
                        <XCircle className="w-3.5 h-3.5" /> fails
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
            <div>
              <span className={label}>What players get</span>
              <p className="text-[11px] text-zinc-500 mb-1">
                The pieces your tests use, locked and without wires, each with its settings. Everything else on your board stays with you. Name them so players know which is which.
              </p>
              {pieces.map(({ id, entity }) => (
                <div key={id} className="flex items-center gap-2 py-0.5">
                  {entity && <EntityIcon name={entity.name} size={22} />}
                  <input
                    aria-label={`Name of piece ${id}`}
                    value={labels.get(id) ?? entity?.customName?.split('\n')[0] ?? ''}
                    onChange={(e) => setLabels(new Map(labels).set(id, e.target.value))}
                    placeholder={entity ? prettyName(entity) : 'deleted'}
                    className={`${input} !w-36`}
                  />
                  <span className="flex-1 min-w-0 truncate text-[11px] text-zinc-400" title={entity?.summary()}>
                    {entity ? `${prettyName(entity)}${entity.summary() ? ` · ${entity.summary()}` : ''}` : 'deleted'}
                  </span>
                  {entity?.isCombinator && (
                    <span title="This combinator and its settings go to the player: check the wire after it instead, if it is part of the answer">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                    </span>
                  )}
                </div>
              ))}
              {!pieces.length && <p className="text-zinc-600 italic">choose a test</p>}
            </div>
            {draft.error && <Note tone="red" text={draft.error} />}
            {failing.length > 0 && !draft.error && <Note tone="amber" text="Your circuit does not pass every chosen test, so nothing shows this can be solved." />}
            {draft.trivial && <Note tone="amber" text="The tests pass with nothing built: add a check that needs the circuit." />}
          </div>
        </div>
        <div className="flex items-center gap-2 px-4 py-2.5 border-t border-zinc-800">
          <span className="flex-1 text-red-300">{problem}</span>
          <button onClick={onClose} className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700">
            Cancel
          </button>
          {existing && (
            <button onClick={() => save(false, true)} disabled={!!draft.error} title="Keep the old one as it was" className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40">
              Save as new
            </button>
          )}
          <button onClick={() => save(false)} disabled={!!draft.error} className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40">
            Save
          </button>
          <button onClick={() => save(true)} disabled={!!draft.error} className="px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-zinc-950 font-semibold disabled:opacity-40">
            Save and copy link
          </button>
        </div>
      </div>
    </div>
  );
};

const Note: React.FC<{ tone: 'red' | 'amber'; text: string }> = ({ tone, text }) => (
  <div className={`flex gap-1.5 rounded border px-2 py-1 text-[11px] ${tone === 'red' ? 'border-red-800/60 bg-red-900/20 text-red-200' : 'border-amber-600/50 bg-amber-500/10 text-amber-200'}`}>
    <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {text}
  </div>
);
