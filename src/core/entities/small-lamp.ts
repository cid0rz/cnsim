import { BaseEntity, Direction, SimulationContext, StatusAspect, StatusValue, sigLabel } from './base-entity.js';
import { SignalID, SignalMap, getSignal } from '../types/signal.js';
import type { LiveEntity } from '../live.js';
import { CircuitCondition, evaluateCircuitCondition } from '../math/conditions.js';

export type LampColorMode = 'color_mapping' | 'components' | 'packed_rgb';

/** Colour-mapping priority: the first colour signal with a value > 0 wins. */
export const LAMP_COLOR_SIGNALS: { name: string; css: string }[] = [
  { name: 'signal-red', css: '#ff3b30' },
  { name: 'signal-green', css: '#34d399' },
  { name: 'signal-blue', css: '#3b82f6' },
  { name: 'signal-yellow', css: '#facc15' },
  { name: 'signal-pink', css: '#f472b6' },
  { name: 'signal-cyan', css: '#22d3ee' },
  { name: 'signal-white', css: '#fff7d6' },
  { name: 'signal-grey', css: '#9ca3af' },
  { name: 'signal-black', css: '#27272a' }
];

const DEFAULT_LAMP_COLOR = '#fff1a8';

/**
 * Small lamp. When wired and "enable/disable" is set, the lamp is on while its circuit
 * condition holds. On/off follows the network one tick late; the colour follows it at once.
 */
export class SmallLamp extends BaseEntity {
  readonly kind = 'lamp' as const;
  public condition: CircuitCondition;
  public circuitEnableDisable = true;
  public useColors = false;
  public colorMode: LampColorMode = 'color_mapping';
  public redSignal: SignalID = { type: 'virtual', name: 'signal-red' };
  public greenSignal: SignalID = { type: 'virtual', name: 'signal-green' };
  public blueSignal: SignalID = { type: 'virtual', name: 'signal-blue' };
  public rgbSignal: SignalID = { type: 'virtual', name: 'signal-white' };

  public isActive = true;
  public activeColor = DEFAULT_LAMP_COLOR;
  /** Whether any wire is attached (set by the world each tick). */
  public connected = false;

  constructor(id: number, position: { x: number; y: number }, direction: Direction = 0, condition?: CircuitCondition, name = 'small-lamp') {
    super(id, name, position, direction);
    this.condition = condition ?? { first_signal: undefined, comparator: '>', constant: 0 };
  }

  public updateSink(ctx: SimulationContext): void {
    const inputs = this.readMerged(ctx);
    const ids = this.inputConnectorIds();
    this.connected = ctx.isWired(this.id, ids.red) || ctx.isWired(this.id, ids.green);
    this.isActive = !this.circuitEnableDisable || !this.connected ? true : evaluateCircuitCondition(this.condition, inputs);
  }

  /** What the lamp is about to show for these input signals (it gets there one tick later). */
  public stateFor(inputs: SignalMap): string {
    const on = !this.circuitEnableDisable || evaluateCircuitCondition(this.condition, inputs);
    return `${on}:${on && this.useColors ? this.resolveColor(inputs) : ''}`;
  }

  public updateView(ctx: SimulationContext): void {
    this.activeColor = this.isActive && this.useColors ? this.resolveColor(this.readMerged(ctx)) : DEFAULT_LAMP_COLOR;
  }

  public showLive(sample: LiveEntity, ctx: SimulationContext): void {
    const ids = this.inputConnectorIds();
    this.connected = ctx.isWired(this.id, ids.red) || ctx.isWired(this.id, ids.green);
    this.isActive = !sample.unbuilt && sample.power !== 'none' && sample.disabled !== true;
    this.activeColor = this.isActive && this.useColors && sample.color ? sample.color : DEFAULT_LAMP_COLOR;
  }

  private resolveColor(inputs: SignalMap): string {
    const clamp = (v: number) => Math.max(0, Math.min(255, v));
    if (this.colorMode === 'components') {
      const r = clamp(getSignal(inputs, this.redSignal));
      const g = clamp(getSignal(inputs, this.greenSignal));
      const b = clamp(getSignal(inputs, this.blueSignal));
      return `rgb(${r},${g},${b})`;
    }
    if (this.colorMode === 'packed_rgb') {
      const v = getSignal(inputs, this.rgbSignal);
      return `rgb(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255})`;
    }
    for (const c of LAMP_COLOR_SIGNALS) {
      if ((inputs[`virtual:${c.name}`] ?? 0) > 0) return c.css;
    }
    return DEFAULT_LAMP_COLOR;
  }

  public resetSimulationState(): void {
    super.resetSimulationState();
    this.isActive = true;
    this.activeColor = DEFAULT_LAMP_COLOR;
  }

  public saveState(): unknown {
    return { a: this.isActive, c: this.activeColor };
  }
  public loadState(s: any): void {
    if (!s) return;
    this.isActive = s.a;
    this.activeColor = s.c;
  }

  public statusAspects(): StatusAspect[] {
    return [{ key: 'lit', label: 'Lamp', digital: true }];
  }
  public statusFrom(state: any, key: string): StatusValue | undefined {
    if (key !== 'lit' || !state) return undefined;
    if (!state.a) return { value: 0, text: 'off' };
    const color: string = this.useColors ? state.c : DEFAULT_LAMP_COLOR;
    // a lamp that shows colours is described by the one it has
    const named = LAMP_COLOR_SIGNALS.find((c) => c.css === color)?.name.replace('signal-', '');
    const text = !this.useColors || color === DEFAULT_LAMP_COLOR ? 'on' : named ?? color;
    return { value: 1, text, color };
  }

  public summary(): string {
    if (!this.circuitEnableDisable) return 'always on';
    const c = this.condition;
    return `${sigLabel(c.first_signal)} ${c.comparator} ${c.second_signal ? sigLabel(c.second_signal) : c.constant ?? 0}`;
  }
}
