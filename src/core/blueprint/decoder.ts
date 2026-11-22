import { deflate, inflate } from 'pako';

export interface BlueprintSignal {
  type?: 'item' | 'fluid' | 'virtual';
  name: string;
  quality?: string;
}

export interface BlueprintEntity {
  entity_number: number;
  name: string;
  position: { x: number; y: number };
  direction?: number;
  control_behavior?: any;
  connections?: any; // 1.1 format
}

export interface FactorioBlueprintData {
  item?: string;
  label?: string;
  description?: string;
  version?: number;
  entities?: BlueprintEntity[];
  wires?: number[][]; // 2.0 format: [ [from_entity, from_connector, to_entity, to_connector], ... ]
  icons?: { index: number; signal: BlueprintSignal }[];
}

export interface BlueprintRoot {
  blueprint?: FactorioBlueprintData;
  blueprint_book?: any;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(base64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.length);
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Decodes a Factorio blueprint string (or raw JSON) into BlueprintRoot.
 */
export function decodeBlueprintString(blueprintString: string): BlueprintRoot {
  const trimmed = blueprintString.trim();

  // If raw JSON string
  if (trimmed.startsWith('{')) {
    return JSON.parse(trimmed) as BlueprintRoot;
  }

  // Factorio blueprint string starts with '0' followed by base64
  let base64Data = trimmed;
  if (base64Data.startsWith('0')) {
    base64Data = base64Data.substring(1);
  }

  const bytes = base64ToUint8Array(base64Data);
  const decompressed = inflate(bytes);
  const jsonString = new TextDecoder().decode(decompressed);
  return JSON.parse(jsonString) as BlueprintRoot;
}

/**
 * Encodes BlueprintRoot into a Factorio-compatible blueprint string ('0' + base64(zlib(json))).
 */
export function encodeBlueprintString(data: BlueprintRoot): string {
  const jsonString = JSON.stringify(data);
  const jsonBytes = new TextEncoder().encode(jsonString);
  const compressed = deflate(jsonBytes);
  const base64 = uint8ArrayToBase64(compressed);
  return `0${base64}`;
}
