import { ProgramState, isProgrammable } from './ProgramPanel.js';
import React from 'react';
import { catalogEntry } from '../../core/entity-catalog.js';
import { SimulationWorld } from '../../core/engine/simulation-world.js';
import { BaseEntity, CombinatorBase } from '../../core/entities/base-entity.js';
import { SmallLamp } from '../../core/entities/small-lamp.js';
import { DisplayPanel } from '../../core/entities/display-panel.js';
import { ConstantCombinator } from '../../core/entities/constant-combinator.js';
import { StorageChest } from '../../core/entities/storage-chest.js';
import { SignalID } from '../../core/types/signal.js';
import { TerminalKind, WireColor, connectorFor } from '../../core/graph/connector.js';
import { terminals } from '../../core/geometry.js';
import { prettyName } from '../../renderer/circuit-canvas.js';
import { SignalIcon } from './SignalPicker.js';
import { SignalList } from './SignalList.js';
import { LiveTrainCard, TrainCard } from './TrainCard.js';
import { DescriptionFields } from './DescriptionFields.js';
import { ROLLING_STOCK } from '../../core/trains/train-system.js';
import { Settings2, RotateCw, Trash2, LineChart, Lock, MousePointerClick } from 'lucide-react';

interface Props {
  world: SimulationWorld;
  entityId: number | null;
  /** The game's train picked on the board, in the live view. */
  liveTrain: number | null;
  tick: number;
  /** Bring the entity to the middle of the board. */
  onShow?: (entityId: number) => void;
  /** Without a signal the whole pin is plotted. */
  onProbe: (entityId: number, connectorId: number, signal: SignalID | undefined, mode: 'network' | 'output') => void;
  /** Plot a state of the entity that follows the circuit (lit, enabled...). */
  onProbeStatus: (entityId: number, status: string) => void;
  /** Add a ⚡ stimulus / ✓ check for a pin (or the lamp) to the active test case. */
  onStimulus: (entityId: number, connectorId: number) => void;
  onCheck: (entityId: number, connectorId: number, mode: 'network' | 'lamp') => void;
  onEdit: (id: number) => void;
  onRotate: (id: number) => void;
  onDelete: (id: number) => void;
  /** Takes an undo step, before the description changes. */
  onBeforeEdit: () => void;
  onDescribe: (change: () => void) => void;
}

const WIRE = { red: '#e5484d', green: '#30a46c' };

export const EntityInspector: React.FC<Props> = ({ world, entityId, liveTrain, tick, onShow, onProbe, onProbeStatus, onEdit, onRotate, onDelete, onStimulus, onCheck, onBeforeEdit, onDescribe }) => {
  const entity: BaseEntity | undefined = entityId !== null ? world.getEntity(entityId) : undefined;
  const inGame = world.liveTrains?.find((t) => t.id === liveTrain);
  if (!entity && inGame) {
    return (
      <div className="p-3 space-y-2 text-xs text-zinc-100">
        <LiveTrainCard train={inGame} selected />
        <p className="text-zinc-500">This is a train in your game. Change its schedule there.</p>
        <div className="text-[10px] text-zinc-600">tick {tick}</div>
      </div>
    );
  }
  if (!entity) {
    return (
      <div className="p-4 text-xs text-zinc-500 space-y-3">
        <div className="flex items-center gap-2 text-zinc-400">
          <MousePointerClick className="w-4 h-4" /> Nothing selected
        </div>
        <p>Click an entity to inspect the live signals on each of its red/green connections.</p>
        <p>Hover a wire or terminal on the board for a quick look at its network.</p>
        <p>
          Click <LineChart className="inline w-3 h-3 text-amber-400" /> next to a pin (all it carries), one signal, or a status (lamp, enable
          condition...) to plot it in the logic analyzer, where you can also set breakpoints.
        </p>
      </div>
    );
  }

  const termKinds: TerminalKind[] = terminals(entity).map((t) => t.kind);

  return (
    <div className="flex flex-col text-zinc-100">
      <div className="p-3 border-b border-zinc-800">
        <div className="flex items-start gap-2">
          <div className="flex-1 min-w-0">
            <div className="font-semibold text-sm truncate">{prettyName(entity)}</div>
            <div className="text-[10px] text-zinc-500 font-mono">
              <button
                onClick={() => onShow?.(entity.id)}
                title="Show it in the middle of the board"
                className="hover:text-amber-300 underline decoration-dotted underline-offset-2"
              >
                pos ({entity.position.x}, {entity.position.y}) · dir {entity.direction}
              </button>
              {entity.locked && (
                <span className="ml-1 text-amber-400">
                  <Lock className="inline w-3 h-3" /> fixture
                </span>
              )}
            </div>
          </div>
          <div className="flex gap-1">
            <IconBtn title="Configure (double-click)" onClick={() => onEdit(entity.id)}>
              <Settings2 className="w-4 h-4" />
            </IconBtn>
            {entity.rotatable && !entity.locked && (
              <IconBtn title="Rotate (R)" onClick={() => onRotate(entity.id)}>
                <RotateCw className="w-4 h-4" />
              </IconBtn>
            )}
            {!entity.locked && (
              <IconBtn title="Delete (Del)" onClick={() => onDelete(entity.id)} danger>
                <Trash2 className="w-4 h-4" />
              </IconBtn>
            )}
          </div>
        </div>
        <div className="mt-2">
          <DescriptionFields key={entity.id} entity={entity} onBeforeEdit={onBeforeEdit} onEdit={onDescribe} />
        </div>
        {isProgrammable(entity) && <ProgramState entity={entity} />}
        {entity.kind === 'generic' && !ROLLING_STOCK.has(entity.name) && !isProgrammable(entity) && (
          <div className="mt-2 text-[11px] bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-zinc-400">
            {catalogEntry(entity.name)?.cn
              ? <>Circuit network: {catalogEntry(entity.name)!.cn}. <span className="text-amber-400">Physical behaviour not simulated</span> — its enable condition, controls and stand-in readings are (double-click to edit); other settings are preserved on export.</>
              : catalogEntry(entity.name)
                ? 'Decoration — no circuit connection.'
                : <><span className="text-amber-400">Not simulated</span> — unknown entity kept as a wire junction.</>}
          </div>
        )}
        {entity.power && (
          <p className="text-[11px] text-amber-300">
            {entity.power === 'low'
              ? 'Low on power in the game.'
              : entity.kind === 'arithmetic' || entity.kind === 'decider' || entity.kind === 'selector'
                ? 'No power in the game. It does not compute, and what it last put out stays on the wire.'
                : 'No power in the game.'}
          </p>
        )}
        {entity.unbuilt && (
          <div className="mt-2 text-[11px] bg-sky-950 border border-sky-800 rounded px-2 py-1 text-sky-200">
            {entity.unbuilt === 'ghost' ? 'Still a ghost in the game: it carries no signals until it is built.' : 'Nothing stands here in the game any more.'}
          </div>
        )}
        {entity.summary() && <div className="mt-2 text-[11px] font-mono bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-zinc-300 break-words">{entity.summary()}</div>}
        {entity instanceof SmallLamp && (
          <div className="mt-2 flex items-center gap-2 text-xs">
            <span className="w-3 h-3 rounded-full" style={{ background: entity.isActive ? entity.activeColor : '#3f3f46', boxShadow: entity.isActive ? `0 0 8px ${entity.activeColor}` : undefined }} />
            {entity.isActive ? 'ON' : 'OFF'}
            {!entity.connected && <span className="text-zinc-500">(not wired → always on)</span>}
            <button onClick={() => onCheck(entity.id, 1, 'lamp')} className="ml-auto text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-sky-300" title="Add a check on this lamp to the active test case">
              ✓ check lamp
            </button>
          </div>
        )}
        {entity instanceof DisplayPanel && (
          <div className="mt-2 text-xs flex items-center gap-2">
            {entity.shownIcon && <SignalIcon signal={entity.shownIcon} size={18} />}
            <span>{entity.shownText || <span className="text-zinc-500 italic">blank</span>}</span>
          </div>
        )}
      </div>

      {ROLLING_STOCK.has(entity.name) && (
        <div className="p-3 border-b border-zinc-800 space-y-2 text-xs">
          {world.trains.trainOf(entity.id) >= 0 ? (
            <TrainCard world={world} n={world.trains.trainOf(entity.id)} detail onEdit={() => onEdit(entity.id)} />
          ) : (
            <p className="text-zinc-400">Not part of a train with a schedule.</p>
          )}
          <button onClick={() => onEdit(entity.id)} className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-zinc-950 font-semibold">
            Edit schedule
          </button>
        </div>
      )}

      {entity.statusAspects().length > 0 && (
        <Section title="Status (follows the circuit)">
          {entity.statusAspects().map((aspect) => {
            const now = entity.currentStatus(aspect.key);
            return (
              <div key={aspect.key} className="flex items-center gap-1.5 px-3 py-0.5 text-[11px]">
                {now?.color && <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: now.color }} />}
                <span className="flex-1 truncate text-zinc-300">{aspect.label}</span>
                <span className="font-mono text-zinc-100 truncate max-w-32">{now?.text ?? '—'}</span>
                <PlotButton title={`Plot “${aspect.label}” in the logic analyzer`} onClick={() => onProbeStatus(entity.id, aspect.key)} />
              </div>
            );
          })}
        </Section>
      )}
      {entity instanceof CombinatorBase && (
        <Section title="Own output (on the wire now)" action={<PlotButton title="Plot this output in the logic analyzer" onClick={() => onProbe(entity.id, 3, undefined, 'output')} />}>
          <SignalList
            key={entity.id}
            world={world}
            entity={entity}
            place="own output"
            signals={entity.currentOutput()}
            at={(s) => world.sampleOutput(s, entity.id, 3)}
            empty="outputs nothing"
            onProbe={(s) => onProbe(entity.id, 3, s, 'output')}
          />
        </Section>
      )}
      {(entity instanceof ConstantCombinator || entity instanceof StorageChest) && (
        <Section title="Emitting" action={<PlotButton title="Plot this output in the logic analyzer" onClick={() => onProbe(entity.id, 1, undefined, 'output')} />}>
          <SignalList
            key={entity.id}
            world={world}
            entity={entity}
            place="emitting"
            signals={entity.ownSignals()}
            at={(s) => world.sampleOutput(s, entity.id, 1)}
            empty="emits nothing"
            onProbe={(s) => onProbe(entity.id, 1, s, 'output')}
          />
        </Section>
      )}

      {termKinds.map((kind) => (
        <Section key={kind} title={kind === 'io' ? 'Networks' : kind === 'input' ? 'Input networks' : 'Output networks'}>
          {(['red', 'green'] as WireColor[]).map((color) => {
            const conn = connectorFor(kind, color);
            const net = world.wireGraph.getNetworkForNode(entity.id, conn);
            return (
              <div key={color} className="mb-1">
                <div className="flex items-center justify-between px-2 py-0.5 text-[10px] uppercase tracking-wide" style={{ color: WIRE[color] }}>
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full" style={{ background: WIRE[color] }} /> {color}
                    {entity.inputNetworks?.[color] === false && <span className="normal-case text-amber-400">· not read</span>}
                    {entity.outputNetworks?.[color] === false && <span className="normal-case text-amber-400">· not written</span>}
                  </span>
                  <span className="flex items-center gap-1.5 normal-case">
                    <span className="text-zinc-500 font-mono">{net ? `net #${net.id} · ${net.nodes.size} pin${net.nodes.size === 1 ? '' : 's'}` : 'not connected'}</span>
                    <PlotButton title="Plot this pin in the logic analyzer (every signal it carries)" onClick={() => onProbe(entity.id, conn, undefined, 'network')} />
                    <button onClick={() => onStimulus(entity.id, conn)} title="Inject signals into this pin (test bench stimulus)" className="px-1 rounded bg-zinc-800 hover:bg-zinc-700 text-amber-300">
                      ⚡
                    </button>
                    <button onClick={() => onCheck(entity.id, conn, 'network')} title="Check a value on this pin (test bench)" className="px-1 rounded bg-zinc-800 hover:bg-zinc-700 text-sky-300">
                      ✓
                    </button>
                  </span>
                </div>
                {net && (
                  <SignalList
                    key={entity.id}
                    world={world}
                    entity={entity}
                    place={`${color} pin ${conn}`}
                    signals={net.signals}
                    at={(s) => world.sampleNetwork(s, entity.id, conn)}
                    onProbe={(s) => onProbe(entity.id, conn, s, 'network')}
                  />
                )}
              </div>
            );
          })}
        </Section>
      ))}
      <div className="px-3 py-2 text-[10px] text-zinc-600">tick {tick}</div>
    </div>
  );
};

const PlotButton: React.FC<{ title: string; onClick: () => void }> = ({ title, onClick }) => (
  <button onClick={onClick} title={title} className="px-1 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-amber-300 normal-case">
    <LineChart className="w-3 h-3 inline" />
  </button>
);

const Section: React.FC<{ title: string; children: React.ReactNode; action?: React.ReactNode }> = ({ title, children, action }) => (
  <div className="border-b border-zinc-800 py-1.5">
    <div className="px-3 pb-1 flex items-center justify-between gap-2 text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
      {title}
      {action}
    </div>
    {children}
  </div>
);

const IconBtn: React.FC<{ title: string; onClick: () => void; children: React.ReactNode; danger?: boolean }> = ({ title, onClick, children, danger }) => (
  <button
    title={title}
    onClick={onClick}
    className={`p-1.5 rounded bg-zinc-800 hover:bg-zinc-700 ${danger ? 'text-zinc-400 hover:text-red-400' : 'text-zinc-300'}`}
  >
    {children}
  </button>
);
