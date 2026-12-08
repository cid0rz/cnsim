import React, { useMemo } from 'react';
import { boardWorld } from '../../../core/blueprint/workbench/board-sync.js';
import { Bounds, layoutOf } from '../../../core/blueprint/workbench/layout.js';
import { WireConnection } from '../../../core/graph/wire-network.js';
import { CircuitCanvas } from '../../../renderer/circuit-canvas.js';
import { catalogEntry } from '../../../core/entity-catalog.js';
import { signalDisplay } from '../../../core/types/signal-catalog.js';

export const labelOf = (name: string) => catalogEntry(name)?.label ?? signalDisplay({ type: 'entity', name }).label;

const SELECT = { mode: 'select' } as const;
const NONE: number[] = [];
const PROBES: never[] = [];
const nothing = () => {};

interface Props {
  bp: any;
  /** Changing it fits the view anew. */
  fitKey?: string;
  fitBounds?: Bounds;
  tint?: Map<number, string>;
  wireTint?: (wire: WireConnection) => string | undefined;
  view?: React.MutableRefObject<{ x: number; y: number; zoom: number }>;
  /** An entity was right-clicked: its number in the blueprint, and where in the window. */
  onEntityMenu?: (n: number, x: number, y: number) => void;
}

/** A blueprint on a board, to look at: drag to pan, scroll to zoom, hover to read. */
export const BlueprintBoard: React.FC<Props> = ({ bp, fitKey, fitBounds, tint, wireTint, view, onEntityMenu }) => {
  const world = useMemo(() => boardWorld(bp), [bp]);
  const layout = useMemo(() => layoutOf(bp), [bp]);
  return (
    <div className="flex-1 min-w-0 min-h-0 rounded border border-zinc-800 overflow-hidden">
      <CircuitCanvas
        key={fitKey}
        world={world}
        readOnly
        view={view}
        fitBounds={fitBounds ?? layout.bounds}
        tiles={layout.tiles}
        tint={tint}
        wireTint={wireTint}
        tool={SELECT}
        placeDirection={0}
        selectedId={null}
        selection={NONE}
        onSelectMany={nothing}
        clip={null}
        altMode
        wireView="normal"
        probes={PROBES}
        liveTrain={null}
        onSelectLiveTrain={nothing}
        onSelect={nothing}
        onEdit={nothing}
        onBeforeChange={nothing}
        onChange={nothing}
        onEntityMenu={onEntityMenu}
      />
    </div>
  );
};
