import type { CustomIconDef, InlineIconKey } from './types';

export const MAX_CUSTOM_ICONS = 32;

export interface IconMetadata {
  key: InlineIconKey;
  token: string;
  label: string;
  fillColor: string;
  strokeColor: string;
  accentColor: string;
}

export const INLINE_ICON_KEYS: InlineIconKey[] = [
  'ATK',
  'DEF',
  'HP',
  'MANA',
  'DMG',
  'FIRE',
  'ICE',
  'POISON',
  'SHIELD',
  'COIN',
  'STAR',
  'DRAW',
  'BOLT',
  'HEAL',
  'SKULL',
  'SPEED',
  'CRIT',
  'MAGIC',
  'TIME',
  'KEY',
];

export const INLINE_ICON_META: Record<InlineIconKey, IconMetadata> = {
  ATK: {
    key: 'ATK',
    token: '{ATK}',
    label: 'Attack',
    fillColor: '#E53935',
    strokeColor: '#111111',
    accentColor: '#FFE082',
  },
  DEF: {
    key: 'DEF',
    token: '{DEF}',
    label: 'Defense',
    fillColor: '#1E88E5',
    strokeColor: '#111111',
    accentColor: '#BBDEFB',
  },
  HP: {
    key: 'HP',
    token: '{HP}',
    label: 'Health',
    fillColor: '#D81B60',
    strokeColor: '#111111',
    accentColor: '#FF80AB',
  },
  MANA: {
    key: 'MANA',
    token: '{MANA}',
    label: 'Mana',
    fillColor: '#00ACC1',
    strokeColor: '#111111',
    accentColor: '#B2EBF2',
  },
  DMG: {
    key: 'DMG',
    token: '{DMG}',
    label: 'Damage',
    fillColor: '#FF6F00',
    strokeColor: '#111111',
    accentColor: '#FFF176',
  },
  FIRE: {
    key: 'FIRE',
    token: '{FIRE}',
    label: 'Fire',
    fillColor: '#FF3D00',
    strokeColor: '#111111',
    accentColor: '#FFD600',
  },
  ICE: {
    key: 'ICE',
    token: '{ICE}',
    label: 'Ice',
    fillColor: '#29B6F6',
    strokeColor: '#0D47A1',
    accentColor: '#E1F5FE',
  },
  POISON: {
    key: 'POISON',
    token: '{POISON}',
    label: 'Poison',
    fillColor: '#7CB342',
    strokeColor: '#111111',
    accentColor: '#CCFF90',
  },
  SHIELD: {
    key: 'SHIELD',
    token: '{SHIELD}',
    label: 'Shield',
    fillColor: '#546E7A',
    strokeColor: '#111111',
    accentColor: '#CFD8DC',
  },
  COIN: {
    key: 'COIN',
    token: '{COIN}',
    label: 'Coin',
    fillColor: '#FFB300',
    strokeColor: '#111111',
    accentColor: '#FFF59D',
  },
  STAR: {
    key: 'STAR',
    token: '{STAR}',
    label: 'Star',
    fillColor: '#FFD600',
    strokeColor: '#111111',
    accentColor: '#FFFFFF',
  },
  DRAW: {
    key: 'DRAW',
    token: '{DRAW}',
    label: 'Draw',
    fillColor: '#8E24AA',
    strokeColor: '#111111',
    accentColor: '#F3E5F5',
  },
  BOLT: {
    key: 'BOLT',
    token: '{BOLT}',
    label: 'Lightning Bolt',
    fillColor: '#FACC15',
    strokeColor: '#111111',
    accentColor: '#FEF9C3',
  },
  HEAL: {
    key: 'HEAL',
    token: '{HEAL}',
    label: 'Heal Cross',
    fillColor: '#22C55E',
    strokeColor: '#111111',
    accentColor: '#DCFCE7',
  },
  SKULL: {
    key: 'SKULL',
    token: '{SKULL}',
    label: 'Death / Skull',
    fillColor: '#E2E8F0',
    strokeColor: '#111111',
    accentColor: '#111111',
  },
  SPEED: {
    key: 'SPEED',
    token: '{SPEED}',
    label: 'Speed / Haste',
    fillColor: '#06B6D4',
    strokeColor: '#111111',
    accentColor: '#CFFAFE',
  },
  CRIT: {
    key: 'CRIT',
    token: '{CRIT}',
    label: 'Critical Hit',
    fillColor: '#F43F5E',
    strokeColor: '#111111',
    accentColor: '#9F1239',
  },
  MAGIC: {
    key: 'MAGIC',
    token: '{MAGIC}',
    label: 'Arcane Magic',
    fillColor: '#7C3AED',
    strokeColor: '#111111',
    accentColor: '#EDE9FE',
  },
  TIME: {
    key: 'TIME',
    token: '{TIME}',
    label: 'Duration / Turn',
    fillColor: '#D97706',
    strokeColor: '#111111',
    accentColor: '#FEF3C7',
  },
  KEY: {
    key: 'KEY',
    token: '{KEY}',
    label: 'Key / Unlock',
    fillColor: '#EAB308',
    strokeColor: '#111111',
    accentColor: '#FEF08A',
  },
};

export function isInlineIconKey(value: string): value is InlineIconKey {
  return Object.prototype.hasOwnProperty.call(INLINE_ICON_META, value);
}

export function normalizeIconKey(raw: string): InlineIconKey | null {
  const upper = raw.trim().toUpperCase();
  return isInlineIconKey(upper) ? upper : null;
}

/**
 * Sanitizes a user-supplied custom icon token key (e.g. `wind-orb.svg` -> `WIND_ORB`),
 * ensuring 2..16 uppercase `[A-Z0-9_]` chars, idempotency on re-sanitization,
 * and collision avoidance against built-in/existing keys.
 */
export function sanitizeCustomIconKey(
  raw: string,
  existingKeys?: ReadonlySet<string>
): string {
  const cleaned = raw
    .replace(/\.[a-z0-9]+$/i, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 16)
    .replace(/^_+|_+$/g, '');
  const stem = cleaned.length >= 2 ? cleaned : 'ICON';
  let candidate = isInlineIconKey(stem) ? `C_${stem}`.slice(0, 16).replace(/_+$/g, '') : stem;
  let idx = 2;
  while (isInlineIconKey(candidate) || existingKeys?.has(candidate)) {
    const suffix = `_${idx++}`;
    const maxStemLen = Math.max(2, 16 - suffix.length);
    const stemSlice = stem.slice(0, maxStemLen).replace(/_+$/g, '') || 'IC';
    candidate = `${stemSlice}${suffix}`;
  }
  return candidate;
}

/**
 * Draws a crisp, deterministic vector icon centered at (cx, cy) with bounding size `size`.
 * Uses pure Canvas 2D geometry so exports stay razor-sharp at 300 DPI.
 */
export function drawCanvasIcon(
  ctx: CanvasRenderingContext2D,
  key: InlineIconKey,
  cx: number,
  cy: number,
  size: number,
  onDarkBg = false
): void {
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(size) || size <= 0) return;
  if (!isInlineIconKey(key)) return;
  const meta = INLINE_ICON_META[key];
  const r = size * 0.48;

  const outlineColor = onDarkBg ? '#0B1120' : meta.strokeColor;
  const fillColor =
    onDarkBg && key === 'SHIELD'
      ? '#90A4AE'
      : onDarkBg && key === 'DRAW'
        ? '#CE93D8'
        : onDarkBg && key === 'ICE'
          ? '#38BDF8'
          : meta.fillColor;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.2, size * 0.085);
  ctx.strokeStyle = outlineColor;
  ctx.fillStyle = fillColor;
  if (onDarkBg) {
    const ctm = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
    const ctmScale = ctm ? Math.max(0.05, Math.hypot(ctm.a, ctm.b)) : 1;
    ctx.shadowColor = 'rgba(255, 255, 255, 0.55)';
    ctx.shadowBlur = Math.max(1.0, size * 0.1 * ctmScale);
  }
  const clearDarkShadow = () => {
    if (onDarkBg) {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
    }
  };

  switch (key) {
    case 'ATK': {
      ctx.beginPath();
      ctx.moveTo(r * 0.85, -r * 0.85);
      ctx.lineTo(r * 0.25, -r * 0.82);
      ctx.lineTo(-r * 0.45, r * 0.05);
      ctx.lineTo(-r * 0.05, r * 0.45);
      ctx.lineTo(r * 0.82, -r * 0.25);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = meta.accentColor;
      ctx.beginPath();
      ctx.moveTo(-r * 0.72, -r * 0.15);
      ctx.lineTo(r * 0.15, r * 0.72);
      ctx.lineTo(-r * 0.05, r * 0.9);
      ctx.lineTo(-r * 0.9, r * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-r * 0.35, r * 0.35);
      ctx.lineTo(-r * 0.82, r * 0.82);
      ctx.lineWidth = Math.max(2, size * 0.14);
      ctx.stroke();
      break;
    }

    case 'DEF': {
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.92);
      ctx.lineTo(r * 0.82, -r * 0.52);
      ctx.lineTo(r * 0.68, r * 0.28);
      ctx.lineTo(0, r * 0.95);
      ctx.lineTo(-r * 0.68, r * 0.28);
      ctx.lineTo(-r * 0.82, -r * 0.52);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      clearDarkShadow();
      ctx.fillStyle = meta.accentColor;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.75);
      ctx.lineTo(r * 0.62, -r * 0.42);
      ctx.lineTo(r * 0.5, r * 0.2);
      ctx.lineTo(0, r * 0.72);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'HP': {
      ctx.beginPath();
      ctx.moveTo(0, r * 0.88);
      ctx.bezierCurveTo(-r * 1.05, r * 0.22, -r * 1.05, -r * 0.72, -r * 0.45, -r * 0.82);
      ctx.bezierCurveTo(-r * 0.15, -r * 0.86, 0, -r * 0.55, 0, -r * 0.4);
      ctx.bezierCurveTo(0, -r * 0.55, r * 0.15, -r * 0.86, r * 0.45, -r * 0.82);
      ctx.bezierCurveTo(r * 1.05, -r * 0.72, r * 1.05, r * 0.22, 0, r * 0.88);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      clearDarkShadow();
      ctx.fillStyle = meta.accentColor;
      ctx.beginPath();
      ctx.arc(-r * 0.38, -r * 0.32, r * 0.18, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'MANA': {
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.95);
      ctx.lineTo(r * 0.72, 0);
      ctx.lineTo(0, r * 0.95);
      ctx.lineTo(-r * 0.72, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      clearDarkShadow();
      ctx.fillStyle = meta.accentColor;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.58);
      ctx.lineTo(r * 0.34, 0);
      ctx.lineTo(0, r * 0.22);
      ctx.lineTo(-r * 0.34, 0);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'DMG': {
      const spikes = 8;
      ctx.beginPath();
      for (let i = 0; i < spikes * 2; i++) {
        const angle = (i * Math.PI) / spikes - Math.PI / 2;
        const dist = i % 2 === 0 ? r * 0.96 : r * 0.44;
        const x = Math.cos(angle) * dist;
        const y = Math.sin(angle) * dist;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      clearDarkShadow();
      ctx.fillStyle = meta.accentColor;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'FIRE': {
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.96);
      ctx.bezierCurveTo(r * 0.55, -r * 0.45, r * 0.92, r * 0.18, r * 0.52, r * 0.72);
      ctx.bezierCurveTo(r * 0.25, r * 0.98, -r * 0.25, r * 0.98, -r * 0.52, r * 0.72);
      ctx.bezierCurveTo(-r * 0.92, r * 0.2, -r * 0.6, -r * 0.35, -r * 0.22, -r * 0.55);
      ctx.bezierCurveTo(-r * 0.28, -r * 0.2, -r * 0.12, -r * 0.15, 0, -r * 0.96);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      clearDarkShadow();
      ctx.fillStyle = meta.accentColor;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.2);
      ctx.bezierCurveTo(r * 0.32, r * 0.15, r * 0.32, r * 0.62, 0, r * 0.72);
      ctx.bezierCurveTo(-r * 0.32, r * 0.62, -r * 0.32, r * 0.15, 0, -r * 0.2);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'ICE': {
      const traceSnowflake = () => {
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const angle = (i * Math.PI) / 3;
          const x = Math.cos(angle) * r * 0.88;
          const y = Math.sin(angle) * r * 0.88;
          ctx.moveTo(0, 0);
          ctx.lineTo(x, y);

          const bx = Math.cos(angle) * r * 0.55;
          const by = Math.sin(angle) * r * 0.55;
          for (const offset of [-0.65, 0.65]) {
            ctx.moveTo(bx, by);
            ctx.lineTo(
              bx + Math.cos(angle + offset) * r * 0.3,
              by + Math.sin(angle + offset) * r * 0.3
            );
          }
        }
      };
      if (!onDarkBg) {
        traceSnowflake();
        ctx.strokeStyle = outlineColor;
        ctx.lineWidth = Math.max(3.0, size * 0.21);
        ctx.stroke();
      }
      traceSnowflake();
      ctx.strokeStyle = fillColor;
      ctx.lineWidth = Math.max(1.8, size * 0.11);
      ctx.stroke();
      clearDarkShadow();
      ctx.fillStyle = meta.accentColor;
      ctx.strokeStyle = onDarkBg ? '#E0F2FE' : outlineColor;
      ctx.lineWidth = Math.max(1.2, size * 0.07);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }

    case 'POISON': {
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.92);
      ctx.bezierCurveTo(r * 0.55, -r * 0.25, r * 0.86, r * 0.15, r * 0.65, r * 0.62);
      ctx.bezierCurveTo(r * 0.42, r * 0.98, -r * 0.42, r * 0.98, -r * 0.65, r * 0.62);
      ctx.bezierCurveTo(-r * 0.86, r * 0.15, -r * 0.55, -r * 0.25, 0, -r * 0.92);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      clearDarkShadow();
      ctx.fillStyle = meta.accentColor;
      ctx.beginPath();
      ctx.arc(-r * 0.2, r * 0.36, r * 0.18, 0, Math.PI * 2);
      ctx.moveTo(r * 0.22 + r * 0.12, r * 0.14);
      ctx.arc(r * 0.22, r * 0.14, r * 0.12, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'SHIELD': {
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.88, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      clearDarkShadow();
      ctx.strokeStyle = meta.accentColor;
      ctx.lineWidth = Math.max(1.5, size * 0.1);
      ctx.beginPath();
      ctx.moveTo(-r * 0.62, 0);
      ctx.lineTo(r * 0.62, 0);
      ctx.moveTo(0, -r * 0.62);
      ctx.lineTo(0, r * 0.62);
      ctx.stroke();

      ctx.fillStyle = meta.accentColor;
      ctx.strokeStyle = outlineColor;
      ctx.lineWidth = Math.max(1.2, size * 0.075);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }

    case 'COIN': {
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.88, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      clearDarkShadow();
      ctx.strokeStyle = meta.accentColor;
      ctx.lineWidth = Math.max(1.4, size * 0.08);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.6, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = meta.accentColor;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.36);
      ctx.lineTo(r * 0.28, 0);
      ctx.lineTo(0, r * 0.36);
      ctx.lineTo(-r * 0.28, 0);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'STAR': {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const angle = (i * Math.PI) / 5 - Math.PI / 2;
        const dist = i % 2 === 0 ? r * 0.94 : r * 0.42;
        const x = Math.cos(angle) * dist;
        const y = Math.sin(angle) * dist;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }

    case 'DRAW': {
      ctx.fillStyle = meta.accentColor;
      ctx.beginPath();
      ctx.rect(-r * 0.72, -r * 0.85, r * 0.95, r * 1.25);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = fillColor;
      ctx.beginPath();
      ctx.rect(-r * 0.22, -r * 0.42, r * 0.95, r * 1.25);
      ctx.fill();
      ctx.stroke();
      clearDarkShadow();

      ctx.fillStyle = meta.accentColor;
      ctx.beginPath();
      ctx.arc(r * 0.25, r * 0.2, r * 0.16, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'BOLT': {
      ctx.beginPath();
      ctx.moveTo(r * 0.18, -r * 0.95);
      ctx.lineTo(-r * 0.58, r * 0.08);
      ctx.lineTo(-r * 0.06, r * 0.08);
      ctx.lineTo(-r * 0.24, r * 0.95);
      ctx.lineTo(r * 0.6, -r * 0.12);
      ctx.lineTo(r * 0.08, -r * 0.12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }

    case 'HEAL': {
      const arm = r * 0.32;
      const len = r * 0.86;
      ctx.beginPath();
      ctx.moveTo(-arm, -len);
      ctx.lineTo(arm, -len);
      ctx.lineTo(arm, -arm);
      ctx.lineTo(len, -arm);
      ctx.lineTo(len, arm);
      ctx.lineTo(arm, arm);
      ctx.lineTo(arm, len);
      ctx.lineTo(-arm, len);
      ctx.lineTo(-arm, arm);
      ctx.lineTo(-len, arm);
      ctx.lineTo(-len, -arm);
      ctx.lineTo(-arm, -arm);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }

    case 'SKULL': {
      ctx.beginPath();
      ctx.arc(0, -r * 0.14, r * 0.72, Math.PI, 0, false);
      ctx.lineTo(r * 0.55, r * 0.45);
      ctx.lineTo(r * 0.38, r * 0.85);
      ctx.lineTo(-r * 0.38, r * 0.85);
      ctx.lineTo(-r * 0.55, r * 0.45);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      clearDarkShadow();
      ctx.fillStyle = meta.accentColor;
      ctx.beginPath();
      ctx.arc(-r * 0.26, -r * 0.08, r * 0.16, 0, Math.PI * 2);
      ctx.moveTo(r * 0.26 + r * 0.16, -r * 0.08);
      ctx.arc(r * 0.26, -r * 0.08, r * 0.16, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'SPEED': {
      ctx.beginPath();
      ctx.moveTo(-r * 0.85, -r * 0.65);
      ctx.lineTo(r * 0.05, 0);
      ctx.lineTo(-r * 0.85, r * 0.65);
      ctx.lineTo(-r * 0.48, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-r * 0.05, -r * 0.65);
      ctx.lineTo(r * 0.88, 0);
      ctx.lineTo(-r * 0.05, r * 0.65);
      ctx.lineTo(r * 0.32, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }

    case 'CRIT': {
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      clearDarkShadow();
      ctx.strokeStyle = onDarkBg ? '#FFE4E6' : meta.accentColor;
      ctx.lineWidth = Math.max(1.5, size * 0.1);
      ctx.beginPath();
      ctx.moveTo(-r * 0.96, 0);
      ctx.lineTo(-r * 0.35, 0);
      ctx.moveTo(r * 0.35, 0);
      ctx.lineTo(r * 0.96, 0);
      ctx.moveTo(0, -r * 0.96);
      ctx.lineTo(0, -r * 0.35);
      ctx.moveTo(0, r * 0.35);
      ctx.lineTo(0, r * 0.96);
      ctx.stroke();
      break;
    }

    case 'MAGIC': {
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.95);
      ctx.quadraticCurveTo(r * 0.16, -r * 0.16, r * 0.95, 0);
      ctx.quadraticCurveTo(r * 0.16, r * 0.16, 0, r * 0.95);
      ctx.quadraticCurveTo(-r * 0.16, r * 0.16, -r * 0.95, 0);
      ctx.quadraticCurveTo(-r * 0.16, -r * 0.16, 0, -r * 0.95);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      clearDarkShadow();
      ctx.fillStyle = meta.accentColor;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'TIME': {
      ctx.beginPath();
      ctx.moveTo(-r * 0.68, -r * 0.85);
      ctx.lineTo(r * 0.68, -r * 0.85);
      ctx.lineTo(r * 0.18, 0);
      ctx.lineTo(r * 0.68, r * 0.85);
      ctx.lineTo(-r * 0.68, r * 0.85);
      ctx.lineTo(-r * 0.18, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }

    case 'KEY': {
      ctx.beginPath();
      ctx.moveTo(-r * 0.04, 0);
      ctx.lineTo(r * 0.88, 0);
      ctx.lineTo(r * 0.88, r * 0.38);
      ctx.moveTo(r * 0.54, 0);
      ctx.lineTo(r * 0.54, r * 0.28);
      // Outer dark stroke + bow ring drawn with dark halo before inner gold fill
      ctx.lineWidth = Math.max(2.6, size * 0.16);
      ctx.strokeStyle = outlineColor;
      ctx.stroke();

      ctx.lineWidth = Math.max(1.2, size * 0.085);
      ctx.strokeStyle = outlineColor;
      ctx.fillStyle = fillColor;
      ctx.beginPath();
      ctx.arc(-r * 0.42, 0, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      clearDarkShadow();
      ctx.beginPath();
      ctx.moveTo(-r * 0.04, 0);
      ctx.lineTo(r * 0.88, 0);
      ctx.lineTo(r * 0.88, r * 0.38);
      ctx.moveTo(r * 0.54, 0);
      ctx.lineTo(r * 0.54, r * 0.28);
      ctx.lineWidth = Math.max(1.4, size * 0.09);
      ctx.strokeStyle = fillColor;
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}


export function mergeCustomIcons(
  incoming: readonly CustomIconDef[],
  existing: readonly CustomIconDef[]
): CustomIconDef[] {
  const out: CustomIconDef[] = [];
  const seen = new Set<string>();
  for (const list of [incoming, existing]) {
    for (const ic of list) {
      const k = ic.key.toUpperCase();
      if (!k || seen.has(k)) continue;
      seen.add(k);
      out.push({ ...ic, key: k });
      if (out.length >= MAX_CUSTOM_ICONS) return out;
    }
  }
  return out;
}