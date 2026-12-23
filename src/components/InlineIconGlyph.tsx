import { memo } from 'react';
import { INLINE_ICON_META } from '../core/iconLibrary';
import type { InlineIconKey } from '../core/types';

interface InlineIconGlyphProps {
  iconKey: InlineIconKey;
  size?: number;
}

function renderGlyphShape(iconKey: InlineIconKey) {
  const meta = INLINE_ICON_META[iconKey];
  if (!meta) return null;
  const stroke = meta.strokeColor;
  switch (iconKey) {
    case 'ATK':
      return (
        <>
          <path
            d="M20.5 3.5L14.5 3.8L7.5 12.5L11.5 16.5L20.2 9.5Z"
            fill={meta.fillColor}
            stroke={stroke}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M4.8 10.5L13.5 19.2L11.5 21L3 12.5Z"
            fill={meta.accentColor}
            stroke={stroke}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path d="M8.5 15.5L3.8 20.2" stroke={stroke} strokeWidth="2.8" strokeLinecap="round" />
        </>
      );
    case 'DEF':
      return (
        <>
          <path
            d="M12 2.8L20.2 6.8L18.8 14.8L12 21.5L5.2 14.8L3.8 6.8Z"
            fill={meta.fillColor}
            stroke={stroke}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path d="M12 4.5L18.2 7.8L17 14L12 19.2Z" fill={meta.accentColor} />
        </>
      );
    case 'HP':
      return (
        <>
          <path
            d="M12 21C12 21 3 15.2 3 8.8C3 5.7 5.4 3.5 8.2 3.5C10 3.5 11.4 4.5 12 5.8C12.6 4.5 14 3.5 15.8 3.5C18.6 3.5 21 5.7 21 8.8C21 15.2 12 21 12 21Z"
            fill={meta.fillColor}
            stroke={stroke}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <circle cx="8" cy="8" r="1.4" fill={meta.accentColor} />
        </>
      );
    case 'MANA':
      return (
        <>
          <polygon
            points="12,2 20,12 12,22 4,12"
            fill={meta.fillColor}
            stroke={stroke}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <polygon points="12,5.4 15.9,12 12,14.5 8.1,12" fill={meta.accentColor} />
        </>
      );
    case 'DMG':
      return (
        <>
          <polygon
            points="12,2 14.3,7.2 19.2,4.8 16.8,9.7 22,12 16.8,14.3 19.2,19.2 14.3,16.8 12,22 9.7,16.8 4.8,19.2 7.2,14.3 2,12 7.2,9.7 4.8,4.8 9.7,7.2"
            fill={meta.fillColor}
            stroke={stroke}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="12" r="2.2" fill={meta.accentColor} />
        </>
      );
    case 'FIRE':
      return (
        <>
          <path
            d="M12 2C15.5 6.2 19 9.6 19 14C19 18.2 15.9 21.5 12 21.5C8.1 21.5 5 18.2 5 14C5 10.7 6.8 8.2 9.4 6.4C9.1 9 10.5 9.8 12 2Z"
            fill={meta.fillColor}
            stroke={stroke}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M12 10.5C13.8 12.6 14.8 14.2 14.8 16C14.8 17.8 13.6 19.2 12 19.2C10.4 19.2 9.2 17.8 9.2 16C9.2 14.4 10.1 12.8 12 10.5Z"
            fill={meta.accentColor}
          />
        </>
      );
    case 'ICE':
      return (
        <g stroke={meta.fillColor} strokeWidth="2" strokeLinecap="round">
          <line x1="3" y1="12" x2="21" y2="12" />
          <line x1="7.5" y1="4.2" x2="16.5" y2="19.8" />
          <line x1="16.5" y1="4.2" x2="7.5" y2="19.8" />
          <path
            d="M19.4 10.3L17.5 12L19.4 13.7M4.6 10.3L6.5 12L4.6 13.7M14.1 19.1L14.8 16.8L17.3 17.5M6.7 6.5L9.2 7.2L9.9 4.9M6.7 17.5L9.2 16.8L9.9 19.1M14.1 4.9L14.8 7.2L17.3 6.5"
            fill="none"
          />
          <circle cx="12" cy="12" r="2.8" fill={meta.accentColor} stroke={stroke} strokeWidth="1.4" />
        </g>
      );
    case 'POISON':
      return (
        <>
          <path
            d="M12 2.8C12 2.8 19 10.2 19 15C19 18.9 15.9 21.5 12 21.5C8.1 21.5 5 18.9 5 15C5 10.2 12 2.8 12 2.8Z"
            fill={meta.fillColor}
            stroke={stroke}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <circle cx="10" cy="15.6" r="1.8" fill={meta.accentColor} />
          <circle cx="14.2" cy="13.4" r="1.2" fill={meta.accentColor} />
        </>
      );
    case 'SHIELD':
      return (
        <>
          <circle cx="12" cy="12" r="9" fill={meta.fillColor} stroke={stroke} strokeWidth="2" />
          <line x1="5" y1="12" x2="19" y2="12" stroke={meta.accentColor} strokeWidth="2" />
          <line x1="12" y1="5" x2="12" y2="19" stroke={meta.accentColor} strokeWidth="2" />
          <circle cx="12" cy="12" r="3" fill={meta.accentColor} stroke={stroke} strokeWidth="1.5" />
        </>
      );
    case 'COIN':
      return (
        <>
          <circle cx="12" cy="12" r="8.8" fill={meta.fillColor} stroke={stroke} strokeWidth="2" />
          <circle cx="12" cy="12" r="6" fill="none" stroke={meta.accentColor} strokeWidth="1.4" />
          <polygon points="12,8.4 14.8,12 12,15.6 9.2,12" fill={meta.accentColor} />
        </>
      );
    case 'STAR':
      return (
        <polygon
          points="12,2 15,8.8 22,9.5 16.8,14.2 18.2,21.5 12,17.8 5.8,21.5 7.2,14.2 2,9.5 9,8.8"
          fill={meta.fillColor}
          stroke={stroke}
          strokeWidth="2"
          strokeLinejoin="round"
        />
      );
    case 'DRAW':
      return (
        <>
          <rect
            x="4.8"
            y="3.5"
            width="9.5"
            height="12.5"
            fill={meta.accentColor}
            stroke={stroke}
            strokeWidth="2"
          />
          <rect
            x="9.8"
            y="7.8"
            width="9.5"
            height="12.5"
            fill={meta.fillColor}
            stroke={stroke}
            strokeWidth="2"
          />
          <circle cx="14.5" cy="14" r="1.6" fill={meta.accentColor} />
        </>
      );
    case 'BOLT':
      return (
        <polygon
          points="14,2 5,13 11,13 9,22 19,10 13,10"
          fill={meta.fillColor}
          stroke={stroke}
          strokeWidth="2"
          strokeLinejoin="round"
        />
      );
    case 'HEAL':
      return (
        <path
          d="M9 3H15V9H21V15H15V21H9V15H3V9H9V3Z"
          fill={meta.fillColor}
          stroke={stroke}
          strokeWidth="2"
          strokeLinejoin="round"
        />
      );
    case 'SKULL':
      return (
        <>
          <path
            d="M5 11A7 7 0 0 1 19 11L17 16L16 20H8L7 16Z"
            fill={meta.fillColor}
            stroke={stroke}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <circle cx="9.5" cy="11" r="1.5" fill={meta.accentColor} />
          <circle cx="14.5" cy="11" r="1.5" fill={meta.accentColor} />
        </>
      );
    case 'SPEED':
      return (
        <>
          <polygon
            points="3,5 12,12 3,19 7,12"
            fill={meta.fillColor}
            stroke={stroke}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <polygon
            points="12,5 21,12 12,19 16,12"
            fill={meta.fillColor}
            stroke={stroke}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </>
      );
    case 'CRIT':
      return (
        <>
          <circle cx="12" cy="12" r="7.2" fill={meta.fillColor} stroke={stroke} strokeWidth="2" />
          <path
            d="M12 2V8.8M12 15.2V22M2 12H8.8M15.2 12H22"
            stroke={meta.accentColor}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </>
      );
    case 'MAGIC':
      return (
        <>
          <path
            d="M12 2Q13.8 10.2 22 12Q13.8 13.8 12 22Q10.2 13.8 2 12Q10.2 10.2 12 2Z"
            fill={meta.fillColor}
            stroke={stroke}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="12" r="2" fill={meta.accentColor} />
        </>
      );
    case 'TIME':
      return (
        <polygon
          points="5,3 19,3 13.5,12 19,21 5,21 10.5,12"
          fill={meta.fillColor}
          stroke={stroke}
          strokeWidth="2"
          strokeLinejoin="round"
        />
      );
    case 'KEY':
      return (
        <>
          <path
            d="M11.5 12H21V16M17.5 12V15"
            stroke={stroke}
            strokeWidth="3.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M11.5 12H21V16M17.5 12V15"
            stroke={meta.fillColor}
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="8" cy="12" r="4.5" fill={meta.fillColor} stroke={stroke} strokeWidth="2" />
        </>
      );
  }
}

/**
 * Crisp SVG preview matching the Canvas 2D vector icons in src/core/iconLibrary.ts.
 */
export const InlineIconGlyph = memo(function InlineIconGlyph({
  iconKey,
  size = 14,
}: InlineIconGlyphProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      {renderGlyphShape(iconKey)}
    </svg>
  );
});
