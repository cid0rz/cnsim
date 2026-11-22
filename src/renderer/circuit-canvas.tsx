import React, { useRef, useEffect, useState, useCallback } from 'react';
import { SimulationWorld } from '../core/engine/simulation-world.js';
import { BaseEntity, Direction } from '../core/entities/base-entity.js';
import { ConstantCombinator } from '../core/entities/constant-combinator.js';
import { ArithmeticCombinator } from '../core/entities/arithmetic-combinator.js';
import { DeciderCombinator } from '../core/entities/decider-combinator.js';
import { SelectorCombinator } from '../core/entities/selector-combinator.js';
import { SmallLamp } from '../core/entities/small-lamp.js';
import { StorageChest } from '../core/entities/storage-chest.js';
import { PowerPole } from '../core/entities/power-pole.js';
import { WireColor, WireConnectorId } from '../core/graph/connector.js';

export type ToolMode =
  | 'select'
  | 'wire-red'
  | 'wire-green'
  | 'wire-cutter'
  | 'place-constant'
  | 'place-arithmetic'
  | 'place-decider'
  | 'place-selector'
  | 'place-lamp'
  | 'place-chest'
  | 'place-pole';

interface CircuitCanvasProps {
  world: SimulationWorld;
  toolMode: ToolMode;
  onSelectEntity: (entity: BaseEntity | null) => void;
  onEditEntity: (entity: BaseEntity) => void;
  onWorldChange: () => void;
}

const TILE_SIZE = 36; // px per tile

export const CircuitCanvas: React.FC<CircuitCanvasProps> = ({
  world,
  toolMode,
  onSelectEntity,
  onEditEntity,
  onWorldChange
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Camera Pan and Zoom
  const [camera, setCamera] = useState({ x: 100, y: 100, zoom: 1.0 });
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });

  // Selected Entity
  const [selectedEntityId, setSelectedEntityId] = useState<number | null>(null);
  const [draggingEntityId, setDraggingEntityId] = useState<number | null>(null);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });

  // Wire creation state
  const [wireStart, setWireStart] = useState<{
    entityId: number;
    connectorId: number;
    color: WireColor;
  } | null>(null);

  // Ghost entity placement rotation
  const [placementRotation, setPlacementRotation] = useState<Direction>(0);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [hoveredPin, setHoveredPin] = useState<{
    entityId: number;
    connectorId: number;
    color: WireColor;
  } | null>(null);

  // Convert screen coordinates to world tile coordinates
  const screenToWorld = useCallback(
    (screenX: number, screenY: number) => {
      return {
        x: (screenX - camera.x) / (TILE_SIZE * camera.zoom),
        y: (screenY - camera.y) / (TILE_SIZE * camera.zoom)
      };
    },
    [camera]
  );

  // Convert world tile coordinates to screen pixels
  const worldToScreen = useCallback(
    (tileX: number, tileY: number) => {
      return {
        x: tileX * TILE_SIZE * camera.zoom + camera.x,
        y: tileY * TILE_SIZE * camera.zoom + camera.y
      };
    },
    [camera]
  );

  // Rotate hotkey (R)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'r' || e.key === 'R') {
        setPlacementRotation((prev) => (((prev + 2) % 8) as Direction));
        if (selectedEntityId) {
          const entity = world.getEntity(selectedEntityId);
          if (entity) {
            entity.direction = (((entity.direction + 2) % 8) as Direction);
            onWorldChange();
          }
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedEntityId) {
          world.removeEntity(selectedEntityId);
          setSelectedEntityId(null);
          onSelectEntity(null);
          onWorldChange();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedEntityId, world, onWorldChange, onSelectEntity]);

  // Compute pin screen positions for an entity
  const getEntityPins = useCallback(
    (entity: BaseEntity) => {
      const isCombinator = [
        'arithmetic-combinator',
        'decider-combinator',
        'selector-combinator'
      ].includes(entity.name);

      const pins: {
        connectorId: number;
        color: WireColor;
        portType: 'input' | 'output' | 'io';
        worldX: number;
        worldY: number;
      }[] = [];

      if (isCombinator) {
        // Combinator: 2 tiles wide, 1 tile tall in East/West or 1x2 in North/South
        const isHorizontal = entity.direction === 0 || entity.direction === 4;
        const width = isHorizontal ? 2 : 1;
        const height = isHorizontal ? 1 : 2;

        // Input side & Output side based on direction
        // In Factorio:
        // Dir 0 (North): Inputs at bottom (Y+1), Outputs at top (Y)
        // Dir 2 (East): Inputs at left (X), Outputs at right (X+1)
        // Dir 4 (South): Inputs at top (Y), Outputs at bottom (Y+1)
        // Dir 6 (West): Inputs at right (X+1), Outputs at left (X)

        let inX = entity.position.x + width / 4;
        let inY = entity.position.y + height - 0.2;
        let outX = entity.position.x + width / 4;
        let outY = entity.position.y + 0.2;

        if (entity.direction === 2) {
          inX = entity.position.x + 0.2;
          inY = entity.position.y + height / 4;
          outX = entity.position.x + width - 0.2;
          outY = entity.position.y + height / 4;
        } else if (entity.direction === 4) {
          inX = entity.position.x + width / 4;
          inY = entity.position.y + 0.2;
          outX = entity.position.x + width / 4;
          outY = entity.position.y + height - 0.2;
        } else if (entity.direction === 6) {
          inX = entity.position.x + width - 0.2;
          inY = entity.position.y + height / 4;
          outX = entity.position.x + 0.2;
          outY = entity.position.y + height / 4;
        }

        const offset = isHorizontal ? 0.5 : 0.5;

        // Input Red & Input Green
        pins.push({
          connectorId: WireConnectorId.CombinatorInputRed,
          color: 'red',
          portType: 'input',
          worldX: inX,
          worldY: inY
        });
        pins.push({
          connectorId: WireConnectorId.CombinatorInputGreen,
          color: 'green',
          portType: 'input',
          worldX: isHorizontal ? inX + offset : inX,
          worldY: isHorizontal ? inY : inY + offset
        });

        // Output Red & Output Green
        pins.push({
          connectorId: WireConnectorId.CombinatorOutputRed,
          color: 'red',
          portType: 'output',
          worldX: outX,
          worldY: outY
        });
        pins.push({
          connectorId: WireConnectorId.CombinatorOutputGreen,
          color: 'green',
          portType: 'output',
          worldX: isHorizontal ? outX + offset : outX,
          worldY: isHorizontal ? outY : outY + offset
        });
      } else {
        // 1x1 Entity (Lamp, Chest, Pole, Constant)
        pins.push({
          connectorId: WireConnectorId.CircuitRed,
          color: 'red',
          portType: 'io',
          worldX: entity.position.x + 0.25,
          worldY: entity.position.y + 0.5
        });
        pins.push({
          connectorId: WireConnectorId.CircuitGreen,
          color: 'green',
          portType: 'io',
          worldX: entity.position.x + 0.75,
          worldY: entity.position.y + 0.5
        });
      }

      return pins;
    },
    []
  );

  // Main canvas render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;

    // Background
    ctx.fillStyle = '#121214';
    ctx.fillRect(0, 0, width, height);

    // 1. Draw Factorio Coordinate Grid
    ctx.save();
    const startTileX = Math.floor(-camera.x / (TILE_SIZE * camera.zoom));
    const endTileX = Math.ceil((width - camera.x) / (TILE_SIZE * camera.zoom));
    const startTileY = Math.floor(-camera.y / (TILE_SIZE * camera.zoom));
    const endTileY = Math.ceil((height - camera.y) / (TILE_SIZE * camera.zoom));

    ctx.strokeStyle = '#1e1e24';
    ctx.lineWidth = 1;

    for (let x = startTileX; x <= endTileX; x++) {
      const screenX = x * TILE_SIZE * camera.zoom + camera.x;
      ctx.beginPath();
      ctx.moveTo(screenX, 0);
      ctx.lineTo(screenX, height);
      ctx.stroke();
    }

    for (let y = startTileY; y <= endTileY; y++) {
      const screenY = y * TILE_SIZE * camera.zoom + camera.y;
      ctx.beginPath();
      ctx.moveTo(0, screenY);
      ctx.lineTo(width, screenY);
      ctx.stroke();
    }

    // Origin crosshair
    const origin = worldToScreen(0, 0);
    ctx.strokeStyle = '#3f3f46';
    ctx.beginPath();
    ctx.moveTo(origin.x - 10, origin.y);
    ctx.lineTo(origin.x + 10, origin.y);
    ctx.moveTo(origin.x, origin.y - 10);
    ctx.lineTo(origin.x, origin.y + 10);
    ctx.stroke();
    ctx.restore();

    // 2. Draw Entities
    for (const entity of world.entities.values()) {
      drawEntity(ctx, entity, entity.id === selectedEntityId);
    }

    // 3. Draw Wires (Catenary Droop Physics)
    for (const wire of world.getAllWires()) {
      const fromEntity = world.getEntity(wire.fromEntityId);
      const toEntity = world.getEntity(wire.toEntityId);
      if (!fromEntity || !toEntity) continue;

      const fromPins = getEntityPins(fromEntity);
      const toPins = getEntityPins(toEntity);

      const p1 = fromPins.find((p) => p.connectorId === wire.fromConnectorId);
      const p2 = toPins.find((p) => p.connectorId === wire.toConnectorId);

      if (p1 && p2) {
        const s1 = worldToScreen(p1.worldX, p1.worldY);
        const s2 = worldToScreen(p2.worldX, p2.worldY);
        drawWire(ctx, s1.x, s1.y, s2.x, s2.y, wire.color);
      }
    }

    // 4. Draw Wire currently being dragged
    if (wireStart) {
      const fromEntity = world.getEntity(wireStart.entityId);
      if (fromEntity) {
        const pins = getEntityPins(fromEntity);
        const p1 = pins.find((p) => p.connectorId === wireStart.connectorId);
        if (p1) {
          const s1 = worldToScreen(p1.worldX, p1.worldY);
          drawWire(ctx, s1.x, s1.y, mousePos.x, mousePos.y, wireStart.color, true);
        }
      }
    }

    // 5. Draw Entity Ghost Preview (when in placement mode)
    if (toolMode.startsWith('place-')) {
      const tile = screenToWorld(mousePos.x, mousePos.y);
      const snapX = Math.floor(tile.x);
      const snapY = Math.floor(tile.y);
      drawGhostPreview(ctx, snapX, snapY, toolMode, placementRotation);
    }
  }, [
    world,
    camera,
    selectedEntityId,
    wireStart,
    mousePos,
    toolMode,
    placementRotation,
    worldToScreen,
    screenToWorld,
    getEntityPins
  ]);

  // Helper: Draw Entity
  const drawEntity = (
    ctx: CanvasRenderingContext2D,
    entity: BaseEntity,
    isSelected: boolean
  ) => {
    const isCombinator = [
      'arithmetic-combinator',
      'decider-combinator',
      'selector-combinator'
    ].includes(entity.name);

    const isHorizontal = entity.direction === 0 || entity.direction === 4;
    const tileW = isCombinator ? (isHorizontal ? 2 : 1) : 1;
    const tileH = isCombinator ? (isHorizontal ? 1 : 2) : 1;

    const screenPos = worldToScreen(entity.position.x, entity.position.y);
    const pixelW = tileW * TILE_SIZE * camera.zoom;
    const pixelH = tileH * TILE_SIZE * camera.zoom;

    ctx.save();

    // Selection outline
    if (isSelected) {
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2 * camera.zoom;
      ctx.strokeRect(screenPos.x - 3, screenPos.y - 3, pixelW + 6, pixelH + 6);
    }

    // Body shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.fillRect(screenPos.x + 4, screenPos.y + 4, pixelW, pixelH);

    // Entity Body base
    let bodyColor = '#27272a';
    let borderColor = '#52525b';
    let label = entity.name.split('-')[0].toUpperCase();
    let sublabel = '';

    if (entity instanceof ConstantCombinator) {
      bodyColor = '#1e293b'; // slate dark
      borderColor = '#38bdf8';
      label = 'CONST';
      sublabel = entity.enabled ? 'ON' : 'OFF';
    } else if (entity instanceof ArithmeticCombinator) {
      bodyColor = '#3f2212'; // rust brown
      borderColor = '#f97316';
      label = 'ARITH';
      sublabel = entity.params.operation;
    } else if (entity instanceof DeciderCombinator) {
      bodyColor = '#143825'; // dark green
      borderColor = '#22c55e';
      label = 'DECIDE';
      sublabel = entity.params.conditions[0]?.comparator ?? '>';
    } else if (entity instanceof SelectorCombinator) {
      bodyColor = '#3b1842'; // purple
      borderColor = '#c084fc';
      label = 'SELECT';
      sublabel = entity.params.mode.toUpperCase();
    } else if (entity instanceof SmallLamp) {
      bodyColor = '#1c1917';
      borderColor = entity.isActive ? '#fbbf24' : '#44403c';
      label = 'LAMP';
      sublabel = entity.isActive ? '●' : '○';
    } else if (entity instanceof StorageChest) {
      bodyColor = '#334155';
      borderColor = '#94a3b8';
      label = 'CHEST';
    } else if (entity instanceof PowerPole) {
      bodyColor = '#27272a';
      borderColor = '#71717a';
      label = 'POLE';
    }

    ctx.fillStyle = bodyColor;
    ctx.fillRect(screenPos.x, screenPos.y, pixelW, pixelH);

    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.5 * camera.zoom;
    ctx.strokeRect(screenPos.x, screenPos.y, pixelW, pixelH);

    // Direction arrow indicator (for combinators)
    if (isCombinator) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
      const cx = screenPos.x + pixelW / 2;
      const cy = screenPos.y + pixelH / 2;
      ctx.beginPath();
      // Arrow pointing towards output side
      if (entity.direction === 0) {
        ctx.moveTo(cx, cy - pixelH * 0.3);
        ctx.lineTo(cx - 6 * camera.zoom, cy + 4 * camera.zoom);
        ctx.lineTo(cx + 6 * camera.zoom, cy + 4 * camera.zoom);
      } else if (entity.direction === 2) {
        ctx.moveTo(cx + pixelW * 0.3, cy);
        ctx.lineTo(cx - 4 * camera.zoom, cy - 6 * camera.zoom);
        ctx.lineTo(cx - 4 * camera.zoom, cy + 6 * camera.zoom);
      } else if (entity.direction === 4) {
        ctx.moveTo(cx, cy + pixelH * 0.3);
        ctx.lineTo(cx - 6 * camera.zoom, cy - 4 * camera.zoom);
        ctx.lineTo(cx + 6 * camera.zoom, cy - 4 * camera.zoom);
      } else if (entity.direction === 6) {
        ctx.moveTo(cx - pixelW * 0.3, cy);
        ctx.lineTo(cx + 4 * camera.zoom, cy - 6 * camera.zoom);
        ctx.lineTo(cx + 4 * camera.zoom, cy + 6 * camera.zoom);
      }
      ctx.fill();
    }

    // Text Label inside entity
    if (camera.zoom > 0.5) {
      ctx.fillStyle = '#f4f4f5';
      ctx.font = `bold ${Math.max(9, 11 * camera.zoom)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, screenPos.x + pixelW / 2, screenPos.y + pixelH / 2 - (sublabel ? 5 * camera.zoom : 0));

      if (sublabel) {
        ctx.fillStyle = '#a1a1aa';
        ctx.font = `bold ${Math.max(8, 10 * camera.zoom)}px monospace`;
        ctx.fillText(sublabel, screenPos.x + pixelW / 2, screenPos.y + pixelH / 2 + 7 * camera.zoom);
      }
    }

    // Lamp Glow effect
    if (entity instanceof SmallLamp && entity.isActive) {
      ctx.save();
      ctx.fillStyle = entity.activeColor === 'white' ? '#fef08a' : entity.activeColor;
      ctx.shadowColor = entity.activeColor === 'white' ? '#fef08a' : entity.activeColor;
      ctx.shadowBlur = 15 * camera.zoom;
      ctx.beginPath();
      ctx.arc(screenPos.x + pixelW / 2, screenPos.y + pixelH / 2, 8 * camera.zoom, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Custom Name Badge
    if (entity.customName && camera.zoom > 0.6) {
      ctx.fillStyle = '#f59e0b';
      ctx.font = `italic ${Math.max(8, 9 * camera.zoom)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(entity.customName, screenPos.x + pixelW / 2, screenPos.y - 6);
    }

    // Draw connection pins
    const pins = getEntityPins(entity);
    for (const pin of pins) {
      const pinScreen = worldToScreen(pin.worldX, pin.worldY);
      const isHovered =
        hoveredPin?.entityId === entity.id && hoveredPin?.connectorId === pin.connectorId;

      ctx.beginPath();
      ctx.arc(pinScreen.x, pinScreen.y, (isHovered ? 5 : 3.5) * camera.zoom, 0, Math.PI * 2);
      ctx.fillStyle = pin.color === 'red' ? '#ef4444' : '#22c55e';
      ctx.fill();
      ctx.strokeStyle = '#09090b';
      ctx.lineWidth = 1;
      ctx.stroke();

      if (isHovered) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    ctx.restore();
  };

  // Helper: Draw Wire with realistic drooping catenary curve
  const drawWire = (
    ctx: CanvasRenderingContext2D,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: WireColor,
    isDangling: boolean = false
  ) => {
    ctx.save();

    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);

    // Catenary droop sag: depends on horizontal span
    const sag = Math.min(60, dist * 0.15 + 10) * camera.zoom;
    const midX = (x1 + x2) / 2;
    const midY = (y1 + y2) / 2 + sag;

    // Drop shadow
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.lineWidth = 3 * camera.zoom;
    ctx.beginPath();
    ctx.moveTo(x1, y1 + 3);
    ctx.quadraticCurveTo(midX, midY + 3, x2, y2 + 3);
    ctx.stroke();

    // Wire line
    ctx.strokeStyle = color === 'red' ? '#ef4444' : color === 'green' ? '#22c55e' : '#d97706';
    ctx.lineWidth = 2 * camera.zoom;
    if (isDangling) {
      ctx.setLineDash([4 * camera.zoom, 2 * camera.zoom]);
    }
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(midX, midY, x2, y2);
    ctx.stroke();

    ctx.restore();
  };

  // Helper: Draw Ghost Preview when placing new entities
  const drawGhostPreview = (
    ctx: CanvasRenderingContext2D,
    tileX: number,
    tileY: number,
    mode: ToolMode,
    dir: Direction
  ) => {
    const isCombinator = [
      'place-arithmetic',
      'place-decider',
      'place-selector'
    ].includes(mode);

    const isHorizontal = dir === 0 || dir === 4;
    const tileW = isCombinator ? (isHorizontal ? 2 : 1) : 1;
    const tileH = isCombinator ? (isHorizontal ? 1 : 2) : 1;

    const screenPos = worldToScreen(tileX, tileY);
    const pixelW = tileW * TILE_SIZE * camera.zoom;
    const pixelH = tileH * TILE_SIZE * camera.zoom;

    ctx.save();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.fillRect(screenPos.x, screenPos.y, pixelW, pixelH);
    ctx.strokeRect(screenPos.x, screenPos.y, pixelW, pixelH);

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Press R to Rotate', screenPos.x + pixelW / 2, screenPos.y + pixelH / 2);
    ctx.restore();
  };

  // Mouse Handlers
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const clientX = e.clientX - rect.left;
    const clientY = e.clientY - rect.top;

    // Middle click or Space+Click: Pan
    if (e.button === 1 || e.shiftKey) {
      setIsPanning(true);
      setPanStart({ x: clientX - camera.x, y: clientY - camera.y });
      return;
    }

    if (e.button === 0) {
      // 1. Check if clicked a connection pin
      if (hoveredPin) {
        if (toolMode === 'wire-red' || toolMode === 'wire-green') {
          const wireColor: WireColor = toolMode === 'wire-red' ? 'red' : 'green';
          if (!wireStart) {
            // Start wire
            setWireStart({
              entityId: hoveredPin.entityId,
              connectorId: hoveredPin.connectorId,
              color: wireColor
            });
          } else {
            // Finish wire
            if (
              wireStart.entityId !== hoveredPin.entityId ||
              wireStart.connectorId !== hoveredPin.connectorId
            ) {
              world.addWire(
                wireStart.entityId,
                wireStart.connectorId,
                hoveredPin.entityId,
                hoveredPin.connectorId,
                wireColor
              );
              onWorldChange();
            }
            setWireStart(null);
          }
          return;
        }
      }

      // If wire in progress and clicked elsewhere, cancel
      if (wireStart) {
        setWireStart(null);
        return;
      }

      // 2. Check if in placement mode
      if (toolMode.startsWith('place-')) {
        const tile = screenToWorld(clientX, clientY);
        const snapX = Math.floor(tile.x);
        const snapY = Math.floor(tile.y);
        const nextId = world.getNextEntityId();

        let newEntity: BaseEntity | null = null;
        if (toolMode === 'place-constant') {
          newEntity = new ConstantCombinator(nextId, { x: snapX, y: snapY }, placementRotation);
        } else if (toolMode === 'place-arithmetic') {
          newEntity = new ArithmeticCombinator(nextId, { x: snapX, y: snapY }, placementRotation);
        } else if (toolMode === 'place-decider') {
          newEntity = new DeciderCombinator(nextId, { x: snapX, y: snapY }, placementRotation);
        } else if (toolMode === 'place-selector') {
          newEntity = new SelectorCombinator(nextId, { x: snapX, y: snapY }, placementRotation);
        } else if (toolMode === 'place-lamp') {
          newEntity = new SmallLamp(nextId, { x: snapX, y: snapY }, placementRotation);
        } else if (toolMode === 'place-chest') {
          newEntity = new StorageChest(nextId, { x: snapX, y: snapY }, placementRotation);
        } else if (toolMode === 'place-pole') {
          newEntity = new PowerPole(nextId, { x: snapX, y: snapY }, placementRotation);
        }

        if (newEntity) {
          world.addEntity(newEntity);
          onWorldChange();
        }
        return;
      }

      // 3. Selection / Moving
      const tile = screenToWorld(clientX, clientY);
      let clickedEntity: BaseEntity | null = null;

      for (const ent of world.entities.values()) {
        const isCombinator = [
          'arithmetic-combinator',
          'decider-combinator',
          'selector-combinator'
        ].includes(ent.name);
        const isHorizontal = ent.direction === 0 || ent.direction === 4;
        const w = isCombinator ? (isHorizontal ? 2 : 1) : 1;
        const h = isCombinator ? (isHorizontal ? 1 : 2) : 1;

        if (
          tile.x >= ent.position.x &&
          tile.x <= ent.position.x + w &&
          tile.y >= ent.position.y &&
          tile.y <= ent.position.y + h
        ) {
          clickedEntity = ent;
          break;
        }
      }

      if (clickedEntity) {
        setSelectedEntityId(clickedEntity.id);
        onSelectEntity(clickedEntity);
        setDraggingEntityId(clickedEntity.id);
        setDragOffset({
          x: tile.x - clickedEntity.position.x,
          y: tile.y - clickedEntity.position.y
        });
      } else {
        setSelectedEntityId(null);
        onSelectEntity(null);
        setIsPanning(true);
        setPanStart({ x: clientX - camera.x, y: clientY - camera.y });
      }
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const clientX = e.clientX - rect.left;
    const clientY = e.clientY - rect.top;

    setMousePos({ x: clientX, y: clientY });

    if (isPanning) {
      setCamera((prev) => ({
        ...prev,
        x: clientX - panStart.x,
        y: clientY - panStart.y
      }));
      return;
    }

    if (draggingEntityId) {
      const tile = screenToWorld(clientX, clientY);
      const entity = world.getEntity(draggingEntityId);
      if (entity) {
        entity.position = {
          x: Math.round(tile.x - dragOffset.x),
          y: Math.round(tile.y - dragOffset.y)
        };
      }
      return;
    }

    // Pin hover detection
    let foundPin: { entityId: number; connectorId: number; color: WireColor } | null = null;
    const snapRadius = 12 * camera.zoom;

    for (const ent of world.entities.values()) {
      const pins = getEntityPins(ent);
      for (const pin of pins) {
        const pinScreen = worldToScreen(pin.worldX, pin.worldY);
        const dist = Math.hypot(clientX - pinScreen.x, clientY - pinScreen.y);
        if (dist <= snapRadius) {
          foundPin = {
            entityId: ent.id,
            connectorId: pin.connectorId,
            color: pin.color
          };
          break;
        }
      }
      if (foundPin) break;
    }
    setHoveredPin(foundPin);
  };

  const handleMouseUp = () => {
    setIsPanning(false);
    if (draggingEntityId) {
      setDraggingEntityId(null);
      onWorldChange();
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const zoomFactor = e.deltaY < 0 ? 1.15 : 0.85;
    const newZoom = Math.min(3.0, Math.max(0.3, camera.zoom * zoomFactor));

    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const clientX = e.clientX - rect.left;
    const clientY = e.clientY - rect.top;

    // Zoom towards cursor
    setCamera((prev) => ({
      zoom: newZoom,
      x: clientX - (clientX - prev.x) * (newZoom / prev.zoom),
      y: clientY - (clientY - prev.y) * (newZoom / prev.zoom)
    }));
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const clientX = e.clientX - rect.left;
    const clientY = e.clientY - rect.top;
    const tile = screenToWorld(clientX, clientY);

    for (const ent of world.entities.values()) {
      const isCombinator = [
        'arithmetic-combinator',
        'decider-combinator',
        'selector-combinator'
      ].includes(ent.name);
      const isHorizontal = ent.direction === 0 || ent.direction === 4;
      const w = isCombinator ? (isHorizontal ? 2 : 1) : 1;
      const h = isCombinator ? (isHorizontal ? 1 : 2) : 1;

      if (
        tile.x >= ent.position.x &&
        tile.x <= ent.position.x + w &&
        tile.y >= ent.position.y &&
        tile.y <= ent.position.y + h
      ) {
        onEditEntity(ent);
        break;
      }
    }
  };

  return (
    <div className="relative w-full h-full flex-1 overflow-hidden select-none bg-zinc-950">
      <canvas
        ref={canvasRef}
        width={window.innerWidth}
        height={window.innerHeight - 200}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onWheel={handleWheel}
        onDoubleClick={handleDoubleClick}
        className="w-full h-full block cursor-crosshair"
      />

      {/* Canvas Tooltips & Mini HUD */}
      <div className="absolute top-3 left-3 bg-zinc-900/90 backdrop-blur-md px-3 py-1.5 rounded border border-zinc-800 text-[11px] text-zinc-300 font-sans shadow-lg pointer-events-none flex items-center gap-3">
        <span>
          <strong className="text-amber-400">R:</strong> Rotate Entity
        </span>
        <span>
          <strong className="text-amber-400">Del:</strong> Delete Entity
        </span>
        <span>
          <strong className="text-amber-400">Double Click:</strong> Configure Combinator
        </span>
        <span>
          <strong className="text-amber-400">Scroll:</strong> Zoom ({(camera.zoom * 100).toFixed(0)}%)
        </span>
      </div>
    </div>
  );
};
