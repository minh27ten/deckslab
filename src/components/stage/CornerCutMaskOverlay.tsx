import type { CardFormatSpec } from '../../core/types';

interface CornerCutMaskOverlayProps {
  trimOffsetX: number;
  trimOffsetY: number;
  spec: CardFormatSpec;
  logicalW: number;
  logicalH: number;
}

export function CornerCutMaskOverlay({
  trimOffsetX,
  trimOffsetY,
  spec,
  logicalW,
  logicalH,
}: CornerCutMaskOverlayProps) {
  const tx = trimOffsetX;
  const ty = trimOffsetY;
  const tw = spec.trimWidthPx;
  const th = spec.trimHeightPx;
  const r = Math.max(0, Math.min(spec.cornerRadiusPx, tw / 2, th / 2));
  const maskPath = [
    `M0 0 H${logicalW} V${logicalH} H0 Z`,
    `M${tx + r} ${ty}`,
    `H${tx + tw - r}`,
    `A${r} ${r} 0 0 1 ${tx + tw} ${ty + r}`,
    `V${ty + th - r}`,
    `A${r} ${r} 0 0 1 ${tx + tw - r} ${ty + th}`,
    `H${tx + r}`,
    `A${r} ${r} 0 0 1 ${tx} ${ty + th - r}`,
    `V${ty + r}`,
    `A${r} ${r} 0 0 1 ${tx + r} ${ty}`,
    'Z',
  ].join(' ');

  return (
    <svg
      data-testid="corner-cut-mask-overlay"
      aria-hidden="true"
      viewBox={`0 0 ${logicalW} ${logicalH}`}
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 w-full h-full z-[15]"
    >
      <path d={maskPath} fill="rgba(0, 0, 0, 0.72)" fillRule="evenodd" />
      <rect
        x={tx}
        y={ty}
        width={tw}
        height={th}
        rx={r}
        ry={r}
        fill="none"
        stroke="#FF2E93"
        strokeWidth={2}
        strokeDasharray="8 5"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
