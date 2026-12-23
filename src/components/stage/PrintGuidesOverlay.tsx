import type { CardFormatSpec } from '../../core/types';

interface PrintGuidesOverlayProps {
  previewHasBleed: boolean;
  bleedInsetX: number;
  bleedInsetY: number;
  safeInsetX: number;
  safeInsetY: number;
  spec: CardFormatSpec;
}

export function PrintGuidesOverlay({
  previewHasBleed,
  bleedInsetX,
  bleedInsetY,
  safeInsetX,
  safeInsetY,
  spec,
}: PrintGuidesOverlayProps) {
  return (
    <div
      data-testid="print-guides-overlay"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0"
    >
      {previewHasBleed && (
        <div
          className="absolute inset-0"
          style={{
            border: '2px dashed #EF4444',
            boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.75)',
          }}
        />
      )}

      <div
        className="absolute"
        style={{
          left: `${bleedInsetX}%`,
          right: `${bleedInsetX}%`,
          top: `${bleedInsetY}%`,
          bottom: `${bleedInsetY}%`,
          border: '2px solid #000000',
          boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.65)',
        }}
      />

      <svg
        viewBox={`0 0 ${spec.trimWidthPx} ${spec.trimHeightPx}`}
        preserveAspectRatio="none"
        className="absolute"
        style={{
          left: `${bleedInsetX}%`,
          width: `${100 - bleedInsetX * 2}%`,
          top: `${bleedInsetY}%`,
          height: `${100 - bleedInsetY * 2}%`,
        }}
      >
        <rect
          x={1.5}
          y={1.5}
          width={spec.trimWidthPx - 3}
          height={spec.trimHeightPx - 3}
          rx={spec.cornerRadiusPx}
          ry={spec.cornerRadiusPx}
          fill="none"
          stroke="#A855F7"
          strokeWidth={3}
          strokeDasharray="10 8"
          vectorEffect="non-scaling-stroke"
        />
      </svg>

      <div
        className="absolute"
        style={{
          left: `${safeInsetX}%`,
          right: `${safeInsetX}%`,
          top: `${safeInsetY}%`,
          bottom: `${safeInsetY}%`,
          border: '2px dashed #06B6D4',
        }}
      />
    </div>
  );
}
