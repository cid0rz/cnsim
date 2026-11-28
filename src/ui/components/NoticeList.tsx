import React from 'react';
import { TriangleAlert, X } from 'lucide-react';

/** Messages that stay until dismissed: they concern the user's work. */
export const NoticeList: React.FC<{ notices: string[]; onDismiss: (notice: string) => void }> = ({ notices, onDismiss }) => (
  <div className="absolute top-10 right-2 z-30 flex flex-col gap-2 max-w-sm">
    {notices.map((n) => (
      <div key={n} className="flex items-start gap-2 rounded-lg border border-amber-500/70 bg-zinc-900/95 px-3 py-2 text-xs text-zinc-200 shadow-lg">
        <TriangleAlert className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
        <span>{n}</span>
        <button onClick={() => onDismiss(n)} title="Dismiss" className="text-zinc-500 hover:text-zinc-200">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    ))}
  </div>
);
