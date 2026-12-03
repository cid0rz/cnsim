import React, { useMemo, useState } from 'react';
import { tileBlueprint, tileStep } from '../../../core/blueprint/workbench/arrange.js';
import { layoutOf } from '../../../core/blueprint/workbench/layout.js';
import { NumberInput } from '../SignalPicker.js';
import { LayoutPreview } from './LayoutPreview.js';
import { Button } from './shared.js';

interface Props {
  bp: any;
  onChange: (bp: any, done: string) => void;
}

export const TileTab: React.FC<Props> = ({ bp, onChange }) => {
  const [grid, setGrid] = useState({ columns: 2, rows: 1, gapX: 0, gapY: 0 });
  const step = useMemo(() => tileStep(bp), [bp]);
  const preview = useMemo(() => {
    try {
      const tiled = tileBlueprint(bp, grid.columns, grid.rows, grid.gapX, grid.gapY);
      return { tiled, layout: layoutOf(tiled) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [bp, grid]);
  const input = (key: keyof typeof grid, label: string, least: number) => (
    <label className="flex items-center gap-2">
      {label} <NumberInput value={grid[key]} onChange={(n) => setGrid((g) => ({ ...g, [key]: Math.max(least, n) }))} className="w-16" />
    </label>
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2">
      <div className="flex items-center gap-4 flex-wrap shrink-0">
        {input('columns', 'Columns', 1)}
        {input('rows', 'Rows', 1)}
        {input('gapX', 'Gap across', -step.x + step.grid)}
        {input('gapY', 'Gap down', -step.y + step.grid)}
        <span className="text-zinc-500">
          One copy is {step.x}×{step.y} tiles{step.grid > 1 ? '; with rails, copies step in 2 tiles' : ''}
        </span>
        <div className="flex-1" />
        <Button
          primary
          disabled={!preview.tiled || grid.columns * grid.rows < 2}
          onClick={() => {
            onChange(preview.tiled, `Repeated ${grid.columns} × ${grid.rows}. Wires between the copies are yours to add.`);
            setGrid({ columns: 1, rows: 1, gapX: 0, gapY: 0 });
          }}
        >
          Make the grid
        </Button>
      </div>
      {preview.error ? <p className="text-red-400">{preview.error}</p> : <LayoutPreview layout={preview.layout!} wires={preview.tiled.wires} fitKey={`${grid.columns}x${grid.rows}:${grid.gapX},${grid.gapY}`} />}
    </div>
  );
};
