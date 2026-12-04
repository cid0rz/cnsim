import React, { useRef } from 'react';
import { BaseEntity, descriptionBody, setDescription } from '../../core/entities/base-entity.js';
import { field } from './workbench/shared.js';

/**
 * An entity's label and the description under it: together they are the game's description, whose
 * first line CNSim shows as the entity's name.
 */
export const DescriptionFields: React.FC<{ entity: BaseEntity; onEdit: (change: () => void) => void; onBeforeEdit?: () => void }> = ({ entity, onEdit, onBeforeEdit }) => {
  // one undo step for each visit to a field, taken at its first change
  const changing = useRef<number | null>(null);
  const edit = (label: string, body: string) => {
    if (changing.current !== entity.id) onBeforeEdit?.();
    changing.current = entity.id;
    onEdit(() => setDescription(entity, label, body));
  };
  const done = () => (changing.current = null);
  const body = descriptionBody(entity);
  return (
    <div className="space-y-1">
      <input
        aria-label="Label"
        value={entity.customName ?? ''}
        placeholder="label (optional)"
        readOnly={entity.locked}
        onBlur={done}
        onChange={(e) => edit(e.target.value, body)}
        className={`${field} w-full text-amber-300`}
      />
      <textarea
        aria-label="Description"
        value={body}
        placeholder="description (optional)"
        readOnly={entity.locked}
        onBlur={done}
        onChange={(e) => edit(entity.customName ?? '', e.target.value)}
        rows={Math.min(8, Math.max(2, body.split('\n').length))}
        className={`${field} w-full resize-y leading-relaxed`}
      />
    </div>
  );
};
