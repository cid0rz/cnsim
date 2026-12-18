import { BaseEntity, Direction, sigLabel } from './base-entity.js';
import { WireConnectorId } from '../graph/connector.js';
import { SignalID, SignalMap, createSignalMap, addKey, signalKey } from '../types/signal.js';

export interface ConstantFilter {
  signal: SignalID;
  count: number;
}

export interface ConstantSection {
  enabled: boolean;
  filters: ConstantFilter[];
  /** Logistic group name (informational only). */
  group?: string;
  multiplier?: number;
}

/**
 * Constant combinator: a 0-latency source. Its configured signals are on the wire
 * immediately, on both the red and green connector.
 */
export class ConstantCombinator extends BaseEntity {
  readonly kind = 'constant' as const;
  public enabled = true;
  public sections: ConstantSection[];

  constructor(id: number, position: { x: number; y: number }, direction: Direction = 0, sections?: ConstantSection[], name = 'constant-combinator') {
    super(id, name, position, direction);
    this.sections = sections && sections.length > 0 ? sections : [{ enabled: true, filters: [] }];
    this.commitOutputs();
  }

  get isStaticSource(): boolean {
    return true;
  }
  get rotatable(): boolean {
    return true;
  }

  public getEmittedSignals(): SignalMap {
    const map = createSignalMap();
    if (!this.enabled) return map;
    for (const section of this.sections) {
      if (!section.enabled) continue;
      const mult = section.multiplier ?? 1;
      for (const f of section.filters) {
        if (!f?.signal) continue;
        addKey(map, signalKey(f.signal), Math.imul(f.count | 0, mult | 0));
      }
    }
    return map;
  }

  /** Sources publish their state immediately (no tick delay). */
  public commitOutputs(): void {
    const emitted = this.getEmittedSignals();
    this.activeOutputs.set(WireConnectorId.CircuitRed, emitted);
    this.activeOutputs.set(WireConnectorId.CircuitGreen, emitted);
  }

  public resetSimulationState(): void {
    super.resetSimulationState();
    this.commitOutputs();
  }

  public ownSignals(): SignalMap {
    return this.liveOutput ?? this.getEmittedSignals();
  }

  public summary(): string {
    if (!this.liveOutput && !this.enabled) return 'OFF';
    const sigs = this.ownSignals();
    const parts = Object.keys(sigs)
      .slice(0, 3)
      .map((k) => `${sigLabel({ name: k.split(':')[1] })}=${sigs[k]}`);
    const more = Object.keys(sigs).length - parts.length;
    return parts.join(' ') + (more > 0 ? ` +${more}` : '');
  }
}
