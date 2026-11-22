import { BaseEntity, Direction, SimulationContext } from './base-entity.js';
import { ConnectorDef, WireConnectorId } from '../graph/connector.js';
import { SignalID, SignalMap, createSignalMap, setSignal, signalKey } from '../types/signal.js';

export interface ConstantFilter {
  signal: SignalID;
  count: number;
}

export interface ConstantSection {
  id?: string;
  name?: string;
  enabled: boolean;
  filters: ConstantFilter[];
}

export class ConstantCombinator extends BaseEntity {
  public enabled: boolean = true;
  public sections: ConstantSection[] = [];

  constructor(
    id: number,
    position: { x: number; y: number },
    direction: Direction = 0,
    sections?: ConstantSection[]
  ) {
    super(id, 'constant-combinator', position, direction);
    if (sections) {
      this.sections = sections;
    } else {
      this.sections = [{ enabled: true, filters: [] }];
    }
    this.commitOutputs();
  }

  public getConnectors(): ConnectorDef[] {
    return [
      {
        connectorId: WireConnectorId.CircuitRed,
        color: 'red',
        portType: 'io',
        label: 'Red Port'
      },
      {
        connectorId: WireConnectorId.CircuitGreen,
        color: 'green',
        portType: 'io',
        label: 'Green Port'
      }
    ];
  }

  public setFilter(sectionIdx: number, filterIdx: number, signal: SignalID, count: number): void {
    if (!this.sections[sectionIdx]) {
      this.sections[sectionIdx] = { enabled: true, filters: [] };
    }
    this.sections[sectionIdx].filters[filterIdx] = { signal, count: count | 0 };
  }

  public getEmittedSignals(): SignalMap {
    const map = createSignalMap();
    if (!this.enabled) return map;

    for (const section of this.sections) {
      if (!section.enabled) continue;
      for (const filter of section.filters) {
        if (!filter || !filter.signal) continue;
        const current = map[signalKey(filter.signal)] ?? 0;
        setSignal(map, filter.signal, current + filter.count);
      }
    }
    return map;
  }

  public evaluate(_ctx: SimulationContext): void {
    // Constant combinator emits continuously (0-tick delay source)
    const emitted = this.getEmittedSignals();
    // In Factorio, constant combinator signals are emitted on both connected Red and Green terminals
    this.nextTickOutputs.set(WireConnectorId.CircuitRed, emitted);
    this.nextTickOutputs.set(WireConnectorId.CircuitGreen, emitted);
  }

  // Override commit to immediately apply emitted signals (constant combinators don't wait 1 tick to emit their settings)
  public commitOutputs(): void {
    const emitted = this.getEmittedSignals();
    this.activeOutputs.set(WireConnectorId.CircuitRed, emitted);
    this.activeOutputs.set(WireConnectorId.CircuitGreen, emitted);
  }
}
