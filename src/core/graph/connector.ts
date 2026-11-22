/**
 * Factorio 2.0 defines.wire_connector_id mapping:
 * - circuit_red = 1
 * - circuit_green = 2
 * - combinator_input_red = 1
 * - combinator_input_green = 2
 * - combinator_output_red = 3
 * - combinator_output_green = 4
 */

export const WireConnectorId = {
  CircuitRed: 1,
  CircuitGreen: 2,
  CombinatorInputRed: 1,
  CombinatorInputGreen: 2,
  CombinatorOutputRed: 3,
  CombinatorOutputGreen: 4,
  CopperWire: 5
} as const;

export type WireColor = 'red' | 'green' | 'copper';

export type WirePortType = 'input' | 'output' | 'io';

export interface ConnectorDef {
  connectorId: number;
  color: WireColor;
  portType: WirePortType;
  label: string;
}

export function isCombinatorConnector(connectorId: number, isOutput: boolean): number {
  return isOutput ? connectorId + 2 : connectorId;
}

export function getConnectorColor(connectorId: number, isCombinator: boolean): WireColor {
  if (isCombinator) {
    if (connectorId === WireConnectorId.CombinatorInputRed || connectorId === WireConnectorId.CombinatorOutputRed) {
      return 'red';
    }
    return 'green';
  }
  return connectorId === WireConnectorId.CircuitRed ? 'red' : 'green';
}
