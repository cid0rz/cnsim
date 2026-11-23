import React from 'react';
import { entityIconUrl, iconCss } from '../../assets/factorio-icons.js';

/** The game's icon for an entity, or a short text fallback when assets are not imported. */
export const EntityIcon: React.FC<{ name: string; size?: number; fallback?: string }> = ({ name, size = 28, fallback }) => {
  const url = entityIconUrl(name);
  if (url) return <span className="inline-block shrink-0" style={iconCss(url, size)} />;
  const txt = fallback ?? name.split('-').map((p) => p[0]).join('').toUpperCase();
  return (
    <span className="font-mono font-bold text-[11px] inline-flex items-center justify-center" style={{ width: size, height: size }}>
      {txt}
    </span>
  );
};
