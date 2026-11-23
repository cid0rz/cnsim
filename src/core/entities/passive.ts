import { BaseEntity, Direction } from './base-entity.js';
import { catalogEntry } from '../entity-catalog.js';

export const POLE_NAMES = ['small-electric-pole', 'medium-electric-pole', 'big-electric-pole', 'substation'];

/** Electric poles: pure wire junctions (no signals of their own). */
export class PowerPole extends BaseEntity {
  readonly kind = 'pole' as const;
  constructor(id: number, position: { x: number; y: number }, direction: Direction = 0, name = 'medium-electric-pole') {
    super(id, name, position, direction);
  }
}

/**
 * Radar: in Factorio 2.0 (FFF #402) every radar on a surface shares one red and one green
 * channel, so all radars behave as if wired together.
 */
export class Radar extends BaseEntity {
  readonly kind = 'radar' as const;
  constructor(id: number, position: { x: number; y: number }, direction: Direction = 0) {
    super(id, 'radar', position, direction);
  }
  public summary(): string {
    return 'wireless';
  }
}

/** Any blueprint entity the simulator does not model: kept (and re-exported) as an inert junction. */
export class GenericEntity extends BaseEntity {
  readonly kind = 'generic' as const;
  /** Raw blueprint fields preserved for export. */
  public raw: Record<string, any> = {};
  constructor(id: number, name: string, position: { x: number; y: number }, direction: Direction = 0) {
    super(id, name, position, direction);
  }
  get rotatable(): boolean {
    return !!catalogEntry(this.name)?.rotatable;
  }
  public summary(): string {
    return '';
  }
}
