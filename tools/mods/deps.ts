/**
 * What a mod needs: Factorio's dependency strings ("? flib >= 0.17", "(?) booktorio", "! other"),
 * and the set of installed mods that satisfies a choice, in the order the game loads them.
 */
export type DependencyKind = 'required' | 'optional' | 'hidden-optional' | 'incompatible';

export interface Dependency {
  name: string;
  kind: DependencyKind;
  /** The game loads this mod's data after it, but it need not be present, as with a "~" prefix. */
  noOrder?: boolean;
  op?: '<' | '<=' | '=' | '>=' | '>';
  version?: string;
}

/** "(?) name >= 1.2" and the other forms in a mod's info.json. */
export function parseDependency(text: string): Dependency | undefined {
  const m = /^\s*(\(\?\)|[!?~])?\s*([^\s<>=]+(?:[ ][^\s<>=]+)*?)\s*(?:(<=|>=|=|<|>)\s*(\d+(?:\.\d+){0,2}))?\s*$/.exec(text);
  if (!m) return undefined;
  const [, prefix, name, op, version] = m;
  return {
    name: name.trim(),
    kind: prefix === '!' ? 'incompatible' : prefix === '?' ? 'optional' : prefix === '(?)' ? 'hidden-optional' : 'required',
    noOrder: prefix === '~' || undefined,
    op: op as Dependency['op'],
    version
  };
}

/** Parses "1.2.3", "1.2" or "1" to [major, minor, patch]; undefined for anything else. */
export function versionParts(text: string | undefined): [number, number, number] | undefined {
  const m = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(text ?? '');
  return m ? [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)] : undefined;
}

export function compareVersionText(a: string | undefined, b: string | undefined): number {
  const x = versionParts(a) ?? [0, 0, 0];
  const y = versionParts(b) ?? [0, 0, 0];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/** Whether a version satisfies a dependency's comparison; true when the dependency states none. */
export function satisfies(version: string, dep: Pick<Dependency, 'op' | 'version'>): boolean {
  if (!dep.op || !dep.version) return true;
  const c = compareVersionText(version, dep.version);
  return dep.op === '<' ? c < 0 : dep.op === '<=' ? c <= 0 : dep.op === '=' ? c === 0 : dep.op === '>=' ? c >= 0 : c > 0;
}

/** What the planner needs to know about an installed mod. */
export interface Installed {
  name: string;
  version: string;
  factorioVersion?: string;
  dependencies: string[];
}

export type Problem =
  | { kind: 'missing'; mod: string; neededBy: string; wanted?: string }
  | { kind: 'too-old'; mod: string; neededBy: string; have: string; wanted: string }
  | { kind: 'too-new'; mod: string; neededBy: string; have: string; wanted: string }
  | { kind: 'game'; mod: string; have: string; game: string }
  | { kind: 'incompatible'; mod: string; with: string }
  | { kind: 'cycle'; mod: string };

export interface Plan {
  /** The mods to load, those that others need first. */
  order: Installed[];
  problems: Problem[];
  /** Optional dependencies that are installed but not loaded: they could be added. */
  optional: string[];
}

/** Mods that belong to the game itself, loaded without anyone asking. */
export const OFFICIAL = ['base', 'core', 'elevated-rails', 'quality', 'space-age', 'recycler'];

/** Whether a mod's `factorio_version` ("2.0") fits the game ("2.1.24"): major and minor are the same. */
export function fitsGame(mod: string | undefined, game: string): boolean {
  const a = versionParts(mod);
  const b = versionParts(game);
  return !a || !b || (a[0] === b[0] && a[1] === b[1]);
}

/**
 * Chooses what to load for the wanted mods: the newest installed version of each that every
 * requirement allows, with the requirements, in load order. Problems are listed, not thrown, so that
 * the wizard can show them all at once.
 */
export function plan(wanted: string[], installed: Map<string, Installed[]>, game: string, official: string[] = OFFICIAL): Plan {
  const problems: Problem[] = [];
  const chosen = new Map<string, Installed>();
  const order: Installed[] = [];
  const visiting = new Set<string>();
  const optional = new Set<string>();
  const isOfficial = (name: string) => official.includes(name);

  const newest = (name: string) => [...(installed.get(name) ?? [])].sort((x, y) => compareVersionText(y.version, x.version));
  const choose = (name: string, neededBy: string, constraints: Dependency[]): Installed | undefined => {
    const candidates = newest(name);
    if (!candidates.length) {
      problems.push({ kind: 'missing', mod: name, neededBy, wanted: constraints.map((c) => (c.op ? `${c.op} ${c.version}` : '')).filter(Boolean).join(', ') || undefined });
      return undefined;
    }
    const ok = candidates.find((c) => constraints.every((k) => satisfies(c.version, k)));
    if (!ok) {
      const c = constraints.find((k) => !satisfies(candidates[0].version, k))!;
      const text = `${c.op} ${c.version}`;
      problems.push({ kind: c.op === '<' || c.op === '<=' ? 'too-new' : 'too-old', mod: name, neededBy, have: candidates[0].version, wanted: text } as Problem);
      return undefined;
    }
    return ok;
  };

  const visit = (name: string, neededBy: string, constraints: Dependency[]) => {
    if (isOfficial(name)) {
      // the game's own mods are not installed in the mods folder: only their version counts, and only base's is known
      if (name === 'base') {
        for (const c of constraints) {
          if (!satisfies(game, c)) problems.push({ kind: 'too-old', mod: 'base', neededBy, have: game, wanted: `${c.op} ${c.version}` });
        }
      }
      return;
    }
    // a mod that is still being worked through needs itself, by way of others
    if (visiting.has(name)) return void problems.push({ kind: 'cycle', mod: name });
    const known = chosen.get(name);
    if (known) {
      for (const c of constraints) {
        if (!satisfies(known.version, c)) problems.push({ kind: 'too-old', mod: name, neededBy, have: known.version, wanted: `${c.op} ${c.version}` });
      }
      return;
    }
    const mod = choose(name, neededBy, constraints);
    if (!mod) return;
    visiting.add(name);
    chosen.set(name, mod);
    if (!fitsGame(mod.factorioVersion, game)) problems.push({ kind: 'game', mod: name, have: mod.factorioVersion ?? '?', game });
    const deps = mod.dependencies.map(parseDependency).filter((d): d is Dependency => !!d);
    for (const d of deps) {
      if (d.kind === 'required') visit(d.name, mod.name, [d]);
      else if (d.kind !== 'incompatible' && !isOfficial(d.name) && installed.has(d.name)) optional.add(d.name);
    }
    visiting.delete(name);
    order.push(mod);
  };

  for (const name of wanted) visit(name, 'your choice', []);

  // incompatibilities between what is going to be loaded
  for (const mod of order) {
    for (const d of mod.dependencies.map(parseDependency)) {
      if (d?.kind === 'incompatible' && chosen.has(d.name) && satisfies(chosen.get(d.name)!.version, d)) problems.push({ kind: 'incompatible', mod: mod.name, with: d.name });
    }
  }
  return { order, problems, optional: [...optional].filter((n) => !chosen.has(n)).sort() };
}

/** What the player can do about a problem. */
export function fixProblem(p: Problem): string {
  switch (p.kind) {
    case 'missing':
      return `Install ${p.mod} from the game's mod list (Mods > Install), with its version${p.wanted ? ` ${p.wanted}` : ''}, then open this window again.`;
    case 'too-old':
      return p.mod === 'base' ? 'Update the game.' : `Update ${p.mod} in the game (Mods > Updates), then open this window again.`;
    case 'too-new':
      return `Install an older ${p.mod}, or a newer version of ${p.neededBy} that accepts this one.`;
    case 'game':
      return `Look for a version of ${p.mod} made for this game, or tick “Try anyway” below.`;
    case 'incompatible':
      return `Untick one of the two: ${p.mod} or ${p.with}.`;
    case 'cycle':
      return 'Only the mod\'s author can fix this.';
  }
}

/** A sentence for a problem, as the wizard shows it. */
export function describeProblem(p: Problem): string {
  switch (p.kind) {
    case 'missing':
      return `${p.mod}${p.wanted ? ` ${p.wanted}` : ''} is needed by ${p.neededBy} and is not installed.`;
    case 'too-old':
      return `${p.neededBy} needs ${p.mod} ${p.wanted}, and ${p.have} is what is installed: an update is needed.`;
    case 'too-new':
      return `${p.neededBy} needs ${p.mod} ${p.wanted}, and ${p.have} is installed: it is too new.`;
    case 'game':
      return `${p.mod} is made for Factorio ${p.have}, and the game here is ${p.game}.`;
    case 'incompatible':
      return `${p.mod} cannot be used together with ${p.with}.`;
    case 'cycle':
      return `${p.mod} needs itself, through other mods.`;
  }
}
