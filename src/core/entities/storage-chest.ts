import { BaseEntity, Direction } from './base-entity.js';
import { SignalID, SignalMap, createSignalMap, addKey, signalKey } from '../types/signal.js';

export interface InventoryItem {
  signal: SignalID;
  count: number;
}

export const CHEST_NAMES = [
  'wooden-chest',
  'iron-chest',
  'steel-chest',
  'storage-chest',
  'passive-provider-chest',
  'active-provider-chest',
  'buffer-chest',
  'requester-chest'
];

/**
 * A container whose contents are always read onto connected wires (Factorio 2.0 behaviour).
 * Contents are edited by hand in the simulator to act as a test stimulus.
 */
export class StorageChest extends BaseEntity {
  readonly kind = 'chest' as const;
  public inventory: InventoryItem[];
  /** Blueprint fields the simulator does not model (request filters...), preserved for export. */
  public raw: Record<string, any> = {};
  /** What is inside once inserters have moved items; `inventory` is what a reset starts with. */
  public held?: InventoryItem[];

  constructor(id: number, position: { x: number; y: number }, direction: Direction = 0, inventory: InventoryItem[] = [], name = 'steel-chest') {
    super(id, name, position, direction);
    this.inventory = inventory;
    this.commitOutputs();
  }

  get isStaticSource(): boolean {
    return true;
  }

  public contents(): InventoryItem[] {
    return this.held ?? this.inventory;
  }

  public getEmittedSignals(): SignalMap {
    const map = createSignalMap();
    for (const item of this.contents()) {
      if (!item?.signal || item.count <= 0) continue;
      addKey(map, signalKey(item.signal), item.count);
    }
    return map;
  }

  public commitOutputs(): void {
    this.writeSource(this.getEmittedSignals());
  }

  public resetSimulationState(): void {
    super.resetSimulationState();
    this.held = undefined;
    this.commitOutputs();
  }

  public ownSignals(): SignalMap {
    return this.liveOutput ?? this.getEmittedSignals();
  }

  public summary(): string {
    const total = Object.values(this.ownSignals()).reduce((a, n) => a + n, 0);
    return total > 0 ? `${total} items` : 'empty';
  }
}
