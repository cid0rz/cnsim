/** A blueprint or book exactly as it was given: the workbench never goes through the board. */
import { BlueprintRoot, decodeBlueprintString, encodeBlueprintString } from '../decoder.js';
import { checkParts, TooLargeError } from '../../unpack.js';

export type NodeKind = 'blueprint' | 'blueprint_book' | 'upgrade_planner' | 'deconstruction_planner';
const KINDS: NodeKind[] = ['blueprint', 'blueprint_book', 'upgrade_planner', 'deconstruction_planner'];
/** Tiles are cheap one by one, but a blueprint can still hold absurdly many. */
export const MAX_TILES = 500_000;
const MAX_NODES = 2000;

/** Indices into the `blueprints` lists, outermost first. The root is []. */
export type Path = number[];

export interface DocumentNode {
  path: Path;
  kind: NodeKind;
  label: string;
  /** The object under its kind: the blueprint, the book, the planner. */
  data: any;
}

export function kindOf(node: unknown): NodeKind | undefined {
  return KINDS.find((k) => node && typeof (node as any)[k] === 'object' && (node as any)[k] !== null);
}

/** Every blueprint, book and planner of the document, in the order a book shows them. */
export function listNodes(root: BlueprintRoot): DocumentNode[] {
  const out: DocumentNode[] = [];
  const walk = (node: any, path: Path) => {
    const kind = kindOf(node);
    if (!kind || out.length >= MAX_NODES || path.length > 16) return;
    const data = node[kind];
    out.push({ path, kind, label: String(data.label || DEFAULT_LABEL[kind]), data });
    if (kind === 'blueprint_book') (data.blueprints ?? []).forEach((child: any, i: number) => walk(child, [...path, i]));
  };
  walk(root, []);
  return out;
}

const DEFAULT_LABEL: Record<NodeKind, string> = {
  blueprint: 'Blueprint',
  blueprint_book: 'Blueprint book',
  upgrade_planner: 'Upgrade planner',
  deconstruction_planner: 'Deconstruction planner'
};

export function openDocument(text: string): BlueprintRoot {
  const root = decodeBlueprintString(text);
  if (!kindOf(root)) throw new Error('This is not a blueprint, a book or a planner.');
  checkDocument(root);
  return root;
}

export function checkDocument(root: BlueprintRoot): void {
  for (const node of listNodes(root)) {
    if (node.kind !== 'blueprint') continue;
    checkParts(node.data, 'blueprint');
    if ((node.data.tiles?.length ?? 0) > MAX_TILES) throw new TooLargeError(`This blueprint has more than ${MAX_TILES.toLocaleString('en-US')} tiles.`);
  }
}

export const documentString = (root: BlueprintRoot): string => encodeBlueprintString(root);

const samePath = (a: Path, b: Path) => a.length === b.length && a.every((v, i) => v === b[i]);
export const findNode = (root: BlueprintRoot, path: Path): DocumentNode | undefined => listNodes(root).find((n) => samePath(n.path, path));

/** The string of one node alone: a blueprint out of its book. */
export function nodeString(node: DocumentNode): string {
  return encodeBlueprintString({ [node.kind]: node.data });
}
