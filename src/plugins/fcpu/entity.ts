/**
 * The fCPU on the board: the processor wired to the entity's input and output sides, with its
 * program kept where the mod keeps it in blueprints (the entity's tags, as `fcpu.t`), so that boards
 * and blueprints carry programs both ways.
 */
import { Direction, SimulationContext } from '../../core/entities/base-entity.js';
import { Inputs, Programmable, ProgramDebug, ScriptedEntity } from '../../core/mods/scripted.js';
import { SignalMap, signalKey } from '../../core/types/signal.js';
import { signalDisplay } from '../../core/types/signal-catalog.js';
import { FcpuCore, Sig } from './core.js';

const show = (s: Sig): string => {
  if (!s.type && !s.count) return '';
  const v = Number.isInteger(s.count) ? String(s.count) : String(Math.round(s.count * 1000) / 1000);
  return s.type ? `${v} ${signalDisplay(s.type).label}` : v;
};

export class FcpuEntity extends ScriptedEntity implements Programmable {
  readonly programmable = true as const;
  readonly language = 'fCPU assembly';
  private core = new FcpuCore();
  /** The text the processor was loaded with: when the entity's tags say another, it is loaded again. */
  private loaded: string | undefined;

  constructor(id: number, name: string, position: { x: number; y: number }, direction: Direction = 0) {
    super(id, name, position, direction, true);
  }

  private tag(): { t?: string; n?: string; d?: boolean; r?: boolean; s?: number } {
    return (this.raw.tags?.fcpu as { t?: string }) ?? {};
  }

  get programText(): string {
    return this.tag().t ?? '';
  }
  set programText(text: string) {
    this.setProgram(text);
  }

  private sync(): void {
    const text = this.programText;
    if (text !== this.loaded) {
      this.loaded = text;
      this.core = new FcpuCore(undefined, this.tag().s ?? this.id);
      this.core.load(text);
      this.start();
    }
  }

  /** The mod keeps whether the processor was running in the blueprint's tag (`r`): a fCPU built without it begins halted. */
  private start(): void {
    if (this.tag().r !== true) this.core.control('halt');
  }

  check(text: string): { line: number; message: string }[] {
    return [...new FcpuCore().load(text)].map(([line, message]) => ({ line, message }));
  }

  setProgram(text: string): void {
    // a program that is typed in is running, as it is in the game once the player presses run
    this.raw = { ...this.raw, tags: { ...(this.raw.tags ?? {}), fcpu: { ...this.tag(), t: text, r: this.tag().r ?? true } } };
    this.loaded = undefined;
    this.sync();
    this.scriptOutput = {};
  }

  control(action: 'run' | 'halt' | 'step' | 'restart'): void {
    this.sync();
    this.core.control(action);
  }

  protected run(inputs: Inputs, ctx: SimulationContext): SignalMap {
    this.sync();
    if (this.tag().d) return {};
    return this.core.tick(inputs, ctx.tick);
  }

  protected reset(): void {
    this.sync();
    this.core.reset();
    this.start();
  }

  debug(): ProgramDebug {
    this.sync();
    const c = this.core;
    return {
      status: c.error ? 'error' : c.status,
      line: c.ip,
      message: c.error?.message,
      lines: c.program.lines.length,
      registers: c.regs
        .map((r, i) => ({ name: `r${i}`, text: show(r) }))
        .filter((r, i) => i > 0 && r.text),
      outputs: [...c.out].sort((a, b) => a[0] - b[0]).map(([n, s]) => ({ name: `out${n}`, text: show(s) })),
      clock: c.clock,
      stack: 4096 - c.sp
    };
  }

  saveState(): unknown {
    this.sync();
    return { core: this.core.snapshot(), out: { ...this.scriptOutput } };
  }
  loadState(state: any): void {
    if (!state) return;
    this.sync();
    this.core.restore(state.core);
    this.scriptOutput = { ...state.out };
  }

  public summary(): string {
    const d = this.debug();
    return d.status === 'error' ? `error, line ${d.line}` : `${d.status} · line ${d.line}`;
  }
}

/** The key under which the processor reports an error, for tests. */
export const ERROR_KEY = signalKey({ type: 'virtual', name: 'signal-fcpu-error' });
