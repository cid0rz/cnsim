import { BaseEntity, Direction, SimulationContext, StatusAspect, StatusValue } from './base-entity.js';
import { SignalID, getSignal } from '../types/signal.js';
import { signalDisplay } from '../types/signal-catalog.js';
import type { LiveEntity } from '../live.js';
import { CircuitCondition, evaluateCircuitCondition } from '../math/conditions.js';

export interface DisplayMessage {
  condition?: CircuitCondition;
  icon?: SignalID;
  text: string;
}

/**
 * Display panel (Factorio 2.0). When wired it shows the first message whose condition
 * holds; unwired it shows its static text/icon. The icon's live value is shown too,
 * which mirrors the in-game "show value" behaviour for debugging.
 */
export class DisplayPanel extends BaseEntity {
  readonly kind = 'display' as const;
  public staticText = '';
  public staticIcon?: SignalID;
  public messages: DisplayMessage[] = [];

  public shownText = '';
  public shownIcon?: SignalID;
  public shownValue?: number;
  /** Which message is shown, counted from 1; 0 for none of them. */
  public shownMessage = 0;

  constructor(id: number, position: { x: number; y: number }, direction: Direction = 0, messages?: DisplayMessage[], name = 'display-panel') {
    super(id, name, position, direction);
    if (messages) this.messages = messages;
  }

  get rotatable(): boolean {
    return true;
  }

  public updateSink(ctx: SimulationContext): void {
    const ids = this.inputConnectorIds();
    const wired = ctx.isWired(this.id, ids.red) || ctx.isWired(this.id, ids.green);
    const inputs = this.readMerged(ctx);
    let msg: DisplayMessage | undefined;
    if (wired) msg = this.messages.find((m) => evaluateCircuitCondition(m.condition, inputs));
    else msg = { text: this.staticText, icon: this.staticIcon };
    this.shownText = msg?.text ?? '';
    this.shownIcon = msg?.icon;
    this.shownMessage = msg ? this.messages.indexOf(msg) + 1 : 0;
  }

  public updateView(ctx: SimulationContext): void {
    this.shownValue = this.shownIcon ? getSignal(this.readMerged(ctx), this.shownIcon) : undefined;
  }

  public showLive(sample: LiveEntity, ctx: SimulationContext): void {
    this.shownText = sample.text ?? '';
    // the game names only the icon: take its signal type from the matching message
    const known = [...this.messages.map((m) => m.icon), this.staticIcon].find((i) => i?.name === sample.icon?.name);
    this.shownIcon = sample.icon ? known ?? sample.icon : undefined;
    this.shownMessage = this.messages.findIndex((m) => m.text === this.shownText && m.icon?.name === this.shownIcon?.name) + 1;
    this.updateView(ctx);
  }

  public saveState(): unknown {
    return { t: this.shownText, i: this.shownIcon, v: this.shownValue, m: this.shownMessage };
  }
  public loadState(s: any): void {
    if (!s) return;
    this.shownText = s.t;
    this.shownIcon = s.i;
    this.shownValue = s.v;
    this.shownMessage = s.m ?? 0;
  }

  public statusAspects(): StatusAspect[] {
    return this.messages.length ? [{ key: 'message', label: 'Shown message' }] : [];
  }
  public statusFrom(state: any, key: string): StatusValue | undefined {
    if (key !== 'message' || !state) return undefined;
    return { value: state.m ?? 0, text: state.t || (state.i ? signalDisplay(state.i).label : 'blank') };
  }

  public summary(): string {
    return this.shownText || (this.shownIcon ? this.shownIcon.name : '');
  }
}
