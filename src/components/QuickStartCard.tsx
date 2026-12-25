import { memo } from 'react';
import { HelpCircle, X } from 'lucide-react';

export interface QuickStartCardProps {
  expanded: boolean;
  onExpand: () => void;
  onDismiss: () => void;
}

export const QuickStartCard = memo(function QuickStartCard({
  expanded,
  onExpand,
  onDismiss,
}: QuickStartCardProps) {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onDismiss();
    }
  };

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={onExpand}
        data-testid="btn-quickstart-chip"
        aria-label="Open quick start guide"
        className="absolute bottom-3 left-3 z-30 nb-btn-sm bg-[#FFE600] text-black hover:bg-black hover:text-[#FFE600] px-2.5 py-1 text-[10px] font-bold uppercase inline-flex items-center gap-1 cursor-pointer select-none"
      >
        <HelpCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>QUICK START</span>
      </button>
    );
  }

  return (
    <section
      aria-label="DeckSlab quick start"
      data-testid="quickstart-card"
      onKeyDown={handleKeyDown}
      className="absolute bottom-4 left-4 z-30 w-[292px] max-w-[calc(100%-32px)] bg-white border-4 border-black shadow-[5px_5px_0_0_#000] text-black select-none"
    >
      <div className="bg-[#FFE600] border-b-[3px] border-black px-2.5 py-1.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <HelpCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <h2 className="text-[11px] font-bold uppercase tracking-tight">Quick Start (3 Steps)</h2>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          data-testid="btn-dismiss-quickstart-x"
          aria-label="Close quick start"
          className="nb-btn-sm bg-white text-black px-1.5 py-0.5 text-[10px] font-bold flex items-center cursor-pointer"
        >
          <X className="w-3 h-3" aria-hidden="true" />
        </button>
      </div>

      <div className="p-2.5 bg-[#FFF6B3] space-y-2 text-[11px] leading-snug">
        <ol className="space-y-1.5 list-decimal list-inside">
          <li>
            <strong>Edit a starter card:</strong> Pick a sample on the left or click directly on the card to drag and type.
          </li>
          <li>
            <strong>Check 3D Foil &amp; bleed:</strong> Toggle <strong>3D FOIL</strong> or <strong>+Bleed</strong> at the top before exporting.
          </li>
          <li>
            <strong>Export 300 DPI PNG:</strong> Click <strong>EXPORT PNG</strong> for a clean print-ready file.
          </li>
        </ol>

        <div className="border-t-2 border-black pt-2 flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold">
            Ctrl+Z/Y · Ctrl+S · Del
          </span>
          <button
            type="button"
            onClick={onDismiss}
            data-testid="btn-dismiss-quickstart"
            className="nb-btn-sm bg-[#FF2E93] text-black px-2.5 py-1 text-[10px] font-bold uppercase cursor-pointer shrink-0"
          >
            Got it
          </button>
        </div>
      </div>
    </section>
  );
});
