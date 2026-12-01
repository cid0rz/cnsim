import { deflate } from 'pako';
import { MAX_UNPACKED, tooManyBytes, unpack } from '../unpack.js';
import type { BlueprintData } from './serialize.js';

export interface BlueprintRoot {
  blueprint?: BlueprintData;
  blueprint_book?: { label?: string; blueprints?: any[]; active_index?: number; [key: string]: any };
  [key: string]: any;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Decodes a Factorio blueprint string ('0' + base64(zlib(json))) or raw JSON. */
export function decodeBlueprintString(blueprintString: string): BlueprintRoot {
  const trimmed = blueprintString.trim();
  if (trimmed.startsWith('{')) {
    if (trimmed.length > MAX_UNPACKED) throw tooManyBytes('blueprint');
    return JSON.parse(trimmed) as BlueprintRoot;
  }
  const compact = trimmed.replace(/\s+/g, '');
  if (!compact.startsWith('0')) throw new Error('Unsupported blueprint string version (expected it to start with "0").');
  let bytes: Uint8Array;
  try {
    bytes = base64ToUint8Array(compact.substring(1));
  } catch {
    throw new Error('Blueprint string is not valid base64.');
  }
  const json = new TextDecoder().decode(unpack(bytes, 'blueprint'));
  return JSON.parse(json) as BlueprintRoot;
}

/** Encodes a blueprint root into a Factorio-compatible blueprint string. */
export function encodeBlueprintString(data: BlueprintRoot): string {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  return `0${uint8ArrayToBase64(deflate(bytes, { level: 9 }))}`;
}

export interface BlueprintChoice {
  label: string;
  data: BlueprintData;
}

/** Flattens a blueprint or (nested) blueprint book into its blueprints. */
export function extractBlueprints(root: BlueprintRoot): BlueprintChoice[] {
  const out: BlueprintChoice[] = [];
  const walk = (node: any, prefix: string) => {
    if (!node) return;
    if (node.blueprint) {
      out.push({ label: prefix + (node.blueprint.label || `Blueprint ${out.length + 1}`), data: node.blueprint });
    } else if (node.blueprint_book) {
      const book = node.blueprint_book;
      const p = prefix + (book.label ? `${book.label} / ` : '');
      for (const child of book.blueprints ?? []) walk(child, p);
    }
  };
  walk(root, '');
  return out;
}
