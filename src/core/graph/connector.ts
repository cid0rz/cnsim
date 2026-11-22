/**
 * Factorio 2.0 defines.wire_connector_id:
 *   circuit_red = 1, circuit_green = 2
 *   combinator_input_red = 1, combinator_input_green = 2
 *   combinator_output_red = 3, combinator_output_green = 4
 *   pole_copper = 5 (power only - ignored by the simulator)
 */
export const WireConnectorId = {
  CircuitRed: 1,
  CircuitGreen: 2,
  CombinatorInputRed: 1,
  CombinatorInputGreen: 2,
  CombinatorOutputRed: 3,
  CombinatorOutputGreen: 4
} as const;

export type WireColor = 'red' | 'green';

export type TerminalKind = 'input' | 'output' | 'io';

export interface ConnectorDef {
  connectorId: number;
  color: WireColor;
  terminal: TerminalKind;
  label: string;
}

/** Colour of a circuit connector id (odd = red, even = green). Returns undefined for copper / unknown ids. */
export function connectorColor(connectorId: number): WireColor | undefined {
  if (connectorId < 1 || connectorId > 4) return undefined;
  return connectorId % 2 === 1 ? 'red' : 'green';
}

export function connectorFor(terminal: TerminalKind, color: WireColor): number {
  const base = terminal === 'output' ? 3 : 1;
  return color === 'red' ? base : base + 1;
}

export function terminalOf(connectorId: number, isCombinator: boolean): TerminalKind {
  if (!isCombinator) return 'io';
  return connectorId >= 3 ? 'output' : 'input';
}
