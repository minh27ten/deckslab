import { memo } from 'react';
import { HelpCircle, X } from 'lucide-react';

export interface QuickStartCardProps {
  forceVisible?: boolean;
  onDismiss: () => void;
}

export const QuickStartCard = memo(function QuickStartCard({
  forceVisible = false,
  onDismiss,
}: QuickStartCardProps) {
  return (
    <section
      aria-label="DeckSlab quick start"
      data-testid="quickstart-card"
      className={`shrink-0 bg-[#FFF6B3] border-b-[3px] border-black px-3 py-1 items-center justify-between gap-x-3 gap-y-1 text-[11px] text-black select-none ${
        forceVisible ? 'flex flex-wrap' : 'hidden min-[1200px]:flex'
      }`}
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0 flex-1 leading-snug">
        <span className="inline-flex items-center gap-1 bg-[#FFE600] border-2 border-black px-1.5 py-0.5 text-[10px] font-bold uppercase shrink-0">
          <HelpCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>QUICK START</span>
        </span>
        <span><strong>1.</strong> Pick a sample (left) or click the card to edit.</span>
        <span><strong>2.</strong> Toggle <strong>3D FOIL</strong> / <strong>+Bleed</strong> (top).</span>
        <span><strong>3.</strong> Click <strong>EXPORT PNG</strong> for 300 DPI.</span>
        <span className="text-[10px] font-bold whitespace-nowrap">
          [Ctrl+Z/Y] · [Ctrl+S] · [Ctrl+D] · [Del] · [[ / ]]
        </span>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        data-testid="btn-dismiss-quickstart"
        aria-label="Got it, close quick start"
        title="Close quick start (Esc to close, ? button to reopen)"
        className="nb-btn-sm min-h-[24px] min-w-[24px] bg-[#FF2E93] text-black px-2 py-0.5 text-[10px] font-bold uppercase inline-flex items-center justify-center gap-1 cursor-pointer shrink-0"
      >
        <span>GOT IT</span>
        <X className="w-3 h-3 shrink-0" aria-hidden="true" />
      </button>
    </section>
  );
});
