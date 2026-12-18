/**
 * The base of behaviour plugins: an entity of a mod whose own scripts decide what it does, which the
 * simulator can only follow if someone writes down what those scripts do. A plugin extends this,
 * says what the entity puts on its wires each tick given what it reads, and is registered with
 * `registerDriver` (registry.ts) for the mod it stands for.
 */
import { GenericEntity } from '../entities/passive.js';
import { Direction, SimulationContext } from '../entities/base-entity.js';
import { SignalMap, createSignalMap } from '../types/signal.js';

/** What an entity reads on its input wires: the red network and the green one. */
export interface Inputs {
  red: SignalMap;
  green: SignalMap;
}

/** What the panels show of an entity that runs a program the player writes. */
export interface ProgramDebug {
  status: 'running' | 'halted' | 'sleeping' | 'error';
  /** The line the processor is at (or stopped at). */
  line: number;
  message?: string;
  lines: number;
  registers: { name: string; text: string }[];
  outputs: { name: string; text: string }[];
  clock: number;
  stack: number;
}

/** An entity with a program: the editor and the state panel work with any that says so. */
export interface Programmable {
  readonly programmable: true;
  /** The language, for the editor's heading. */
  readonly language: string;
  programText: string;
  /** What is wrong with a text, line by line, without using it. */
  check(text: string): { line: number; message: string }[];
  /** Uses a text as the program; it starts again from its first line. */
  setProgram(text: string): void;
  debug(): ProgramDebug;
  control(action: 'run' | 'halt' | 'step' | 'restart'): void;
}

export const isProgrammable = (e: unknown): e is ScriptedEntity & Programmable => !!e && (e as { programmable?: boolean }).programmable === true;

export abstract class ScriptedEntity extends GenericEntity {
  /** What the entity puts on its output wires from the next tick on. */
  protected scriptOutput: SignalMap = createSignalMap();

  constructor(id: number, name: string, position: { x: number; y: number }, direction: Direction = 0, combinatorLike = true) {
    super(id, name, position, direction);
    this.combinatorLike = combinatorLike;
  }

  /** One tick of the entity: given what it reads now, what it will put out. */
  protected abstract run(inputs: Inputs, ctx: SimulationContext): SignalMap;
  /** Back to how it was when the simulation began. */
  protected abstract reset(): void;

  get isStaticSource(): boolean {
    return false;
  }

  public evaluate(ctx: SimulationContext): void {
    this.scriptOutput = this.run(this.readInputs(ctx), ctx);
  }

  public getEmittedSignals(): SignalMap {
    return this.scriptOutput;
  }

  public ownSignals(): SignalMap {
    return this.scriptOutput;
  }

  public resetSimulationState(): void {
    super.resetSimulationState();
    this.scriptOutput = createSignalMap();
    this.reset();
  }
}
