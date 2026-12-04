import React from 'react';
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { parseNodeKey, WireConnection } from '../../core/graph/wire-network.js';
import { prettyName } from '../../renderer/circuit-canvas.js';
import { SignalList } from './SignalList.js';
import { X } from 'lucide-react';

const WIRE = { red: '#e5484d', green: '#30a46c' };

interface Props {
  world: SimulationWorld;
  wire: WireConnection;
  /** The entity of the list last clicked. */
  shownId?: number;
  onShow: (entityId: number) => void;
  onInspect: (entityId: number) => void;
  /** What the button that calls `onInspect` says. */
  inspectLabel?: string;
  onClose: () => void;
}

/** The network a wire belongs to: what it carries and everything it joins. */
export const WireInspector: React.FC<Props> = ({ world, wire, shownId, onShow, onInspect, inspectLabel = 'Inspect', onClose }) => {
  const net = world.wireGraph.getNetworkForNode(wire.fromEntityId, wire.fromConnectorId);
  const wires = world.getAllWires();
  const side = (entityId: number, connectorId: number) => (world.getEntity(entityId)?.isCombinator ? (connectorId >= 3 ? ' output' : ' input') : '');

  const pins = [...(net?.nodes ?? [])]
    .map(parseNodeKey)
    .filter((n) => world.getEntity(n.entityId))
    .sort((a, b) => a.entityId - b.entityId || a.connectorId - b.connectorId)
    .map((node) => {
      const to = wires.flatMap((w) => {
        if (w.fromEntityId === node.entityId && w.fromConnectorId === node.connectorId) return [`#${w.toEntityId}${side(w.toEntityId, w.toConnectorId)}`];
        if (w.toEntityId === node.entityId && w.toConnectorId === node.connectorId) return [`#${w.fromEntityId}${side(w.fromEntityId, w.fromConnectorId)}`];
        return [];
      });
      return { ...node, entity: world.getEntity(node.entityId)!, to };
    });
  const source = world.getEntity(wire.fromEntityId);

  return (
    <div className="flex flex-col text-zinc-100 text-[11px]">
      <div className="p-3 border-b border-zinc-800 flex items-start gap-2">
        <div className="flex-1">
          <div className="font-semibold text-sm flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full" style={{ background: WIRE[wire.color] }} />
            {wire.color === 'red' ? 'Red' : 'Green'} wire · net #{net?.id ?? '?'}
          </div>
          <div className="text-[10px] text-zinc-500">
            {pins.length} connection{pins.length === 1 ? '' : 's'} on this network
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close the wire" className="p-1 rounded hover:bg-zinc-700 text-zinc-400">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="border-b border-zinc-800 py-1.5">
        <div className="px-3 pb-1 text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">Connections</div>
        <ul>
          {pins.map((p) => (
            <li key={`${p.entityId}:${p.connectorId}`} className={`flex items-start gap-1 px-1 ${p.entityId === shownId ? 'bg-zinc-800' : ''}`}>
              <button type="button" data-connection={p.entityId} onClick={() => onShow(p.entityId)} title="Centre the board on it" className="flex-1 min-w-0 text-left px-2 py-1 hover:bg-zinc-800 rounded">
                <span className="block truncate">
                  {prettyName(p.entity)}
                  {side(p.entityId, p.connectorId) && <span className="text-zinc-400"> ·{side(p.entityId, p.connectorId)}</span>}
                </span>
                {p.entity.customName && <span className="block truncate text-amber-300">{p.entity.customName}</span>}
                <span className="block text-[10px] text-zinc-500">{p.to.length ? `wired to ${p.to.join(', ')}` : 'joined by radar'}</span>
              </button>
              <button type="button" onClick={() => onInspect(p.entityId)} className="text-sky-300 hover:underline px-1 py-1">
                {inspectLabel}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="py-1.5">
        <div className="px-3 pb-1 text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">Carries</div>
        {net && source ? (
          <SignalList
            key={wire.id}
            world={world}
            entity={source}
            place={`${wire.color} pin ${wire.fromConnectorId}`}
            signals={net.signals}
            at={(s) => world.sampleNetwork(s, wire.fromEntityId, wire.fromConnectorId)}
          />
        ) : (
          <div className="px-3 text-zinc-600 italic">no signals</div>
        )}
      </div>
    </div>
  );
};
