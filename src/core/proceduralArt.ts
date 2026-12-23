import type { ProceduralArtId } from './types';

/**
 * Draws crisp, deterministic procedural artwork into a destination rectangle.
 * Designed to look like published indie tabletop / roguelike card art with
 * zero external network dependencies and crisp vector scaling at 300 DPI.
 */
export function drawProceduralArt(
  ctx: CanvasRenderingContext2D,
  artId: ProceduralArtId,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(w) ||
    !Number.isFinite(h) ||
    w <= 0 ||
    h <= 0
  ) {
    return;
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  switch (artId) {
    case 'solar-flare':
      drawSolarFlare(ctx, x, y, w, h);
      break;
    case 'ironclad-golem':
      drawIroncladGolem(ctx, x, y, w, h);
      break;
    case 'void-breach':
      drawVoidBreach(ctx, x, y, w, h);
      break;
    case 'zine-obelisk':
      drawZineObelisk(ctx, x, y, w, h);
      break;
    default:
      drawSolarFlare(ctx, x, y, w, h);
      break;
  }

  ctx.restore();
}

function drawSolarFlare(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const cx = x + w * 0.5;
  const cy = y + h * 0.44;
  const minDim = Math.min(w, h);

  // Deep volcanic dusk sky gradient
  const sky = ctx.createLinearGradient(x, y, x, y + h);
  sky.addColorStop(0, '#14081E');
  sky.addColorStop(0.42, '#4A102A');
  sky.addColorStop(0.75, '#B72D1C');
  sky.addColorStop(1, '#260B12');
  ctx.fillStyle = sky;
  ctx.fillRect(x, y, w, h);

  // Geometric sunburst rays sized by diagonal so wide/tall cards never cut off mid-canvas
  const rayRadius = Math.hypot(w, h) * 0.85;
  const rayCount = 24;
  for (let i = 0; i < rayCount; i++) {
    const a1 = (i / rayCount) * Math.PI * 2;
    const a2 = ((i + 0.45) / rayCount) * Math.PI * 2;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 214, 51, 0.24)' : 'rgba(255, 110, 26, 0.14)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a1) * rayRadius, cy + Math.sin(a1) * rayRadius);
    ctx.lineTo(cx + Math.cos(a2) * rayRadius, cy + Math.sin(a2) * rayRadius);
    ctx.closePath();
    ctx.fill();
  }

  // Arcane orbital rings around solar core
  ctx.strokeStyle = 'rgba(255, 232, 128, 0.55)';
  ctx.lineWidth = Math.max(1.5, minDim * 0.008);
  ctx.beginPath();
  ctx.arc(cx, cy, minDim * 0.37, 0, Math.PI * 2);
  ctx.stroke();

  ctx.setLineDash([minDim * 0.025, minDim * 0.018]);
  ctx.strokeStyle = 'rgba(255, 196, 61, 0.72)';
  ctx.beginPath();
  ctx.arc(cx, cy, minDim * 0.43, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Solar corona glow
  const glow = ctx.createRadialGradient(cx, cy, minDim * 0.06, cx, cy, minDim * 0.45);
  glow.addColorStop(0, '#FFFCE0');
  glow.addColorStop(0.28, '#FFD026');
  glow.addColorStop(0.58, 'rgba(255, 82, 18, 0.75)');
  glow.addColorStop(1, 'rgba(180, 20, 10, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, minDim * 0.45, 0, Math.PI * 2);
  ctx.fill();

  // Sharp stylized solar flame petals
  const petals = 12;
  for (let i = 0; i < petals; i++) {
    const angle = (i / petals) * Math.PI * 2 - Math.PI / 2;
    const outerR = i % 2 === 0 ? minDim * 0.34 : minDim * 0.27;
    const sideR = minDim * 0.16;
    ctx.fillStyle = i % 2 === 0 ? '#FFE600' : '#FF5E1A';
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * outerR, cy + Math.sin(angle) * outerR);
    ctx.lineTo(cx + Math.cos(angle - 0.22) * sideR, cy + Math.sin(angle - 0.22) * sideR);
    ctx.lineTo(cx + Math.cos(angle + 0.22) * sideR, cy + Math.sin(angle + 0.22) * sideR);
    ctx.closePath();
    ctx.fill();
  }

  // Radiant incandescent sun core
  const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, minDim * 0.2);
  core.addColorStop(0, '#FFFFFF');
  core.addColorStop(0.5, '#FFF275');
  core.addColorStop(0.85, '#FF9E00');
  core.addColorStop(1, '#FF3D00');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(cx, cy, minDim * 0.2, 0, Math.PI * 2);
  ctx.fill();

  // Stylized fiery solar prominence arcs & 4-point star flare
  ctx.strokeStyle = '#FFE600';
  ctx.lineWidth = Math.max(2, minDim * 0.014);
  ctx.beginPath();
  ctx.arc(cx, cy, minDim * 0.25, -Math.PI * 0.85, -Math.PI * 0.15);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, minDim * 0.27, Math.PI * 0.12, Math.PI * 0.72);
  ctx.stroke();

  // Sharp 4-point starburst glint
  ctx.fillStyle = 'rgba(255, 255, 235, 0.92)';
  ctx.beginPath();
  ctx.moveTo(cx, cy - minDim * 0.34);
  ctx.lineTo(cx + minDim * 0.045, cy - minDim * 0.045);
  ctx.lineTo(cx + minDim * 0.34, cy);
  ctx.lineTo(cx + minDim * 0.045, cy + minDim * 0.045);
  ctx.lineTo(cx, cy + minDim * 0.34);
  ctx.lineTo(cx - minDim * 0.045, cy + minDim * 0.045);
  ctx.lineTo(cx - minDim * 0.34, cy);
  ctx.lineTo(cx - minDim * 0.045, cy - minDim * 0.045);
  ctx.closePath();
  ctx.fill();

  // Obsidian craggy peaks foreground
  ctx.fillStyle = '#190812';
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + h * 0.72);
  ctx.lineTo(x + w * 0.16, y + h * 0.56);
  ctx.lineTo(x + w * 0.3, y + h * 0.76);
  ctx.lineTo(x + w * 0.44, y + h * 0.66);
  ctx.lineTo(x + w * 0.56, y + h * 0.78);
  ctx.lineTo(x + w * 0.74, y + h * 0.54);
  ctx.lineTo(x + w * 0.88, y + h * 0.7);
  ctx.lineTo(x + w, y + h * 0.62);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
  ctx.fill();

  // Molten rim highlights along mountain ridges
  ctx.strokeStyle = '#FF9E1B';
  ctx.lineWidth = Math.max(1.5, minDim * 0.008);
  ctx.beginPath();
  ctx.moveTo(x + w * 0.16, y + h * 0.56);
  ctx.lineTo(x + w * 0.3, y + h * 0.76);
  ctx.moveTo(x + w * 0.74, y + h * 0.54);
  ctx.lineTo(x + w * 0.56, y + h * 0.78);
  ctx.stroke();

  // Deterministic floating ember sparks
  const sparks = [
    [0.18, 0.24, 0.015],
    [0.28, 0.36, 0.01],
    [0.78, 0.2, 0.014],
    [0.84, 0.38, 0.012],
    [0.22, 0.62, 0.01],
    [0.68, 0.64, 0.013],
    [0.42, 0.16, 0.011],
    [0.61, 0.18, 0.009],
    [0.12, 0.45, 0.008],
    [0.9, 0.48, 0.01],
  ];
  for (const [sx, sy, sr] of sparks) {
    ctx.fillStyle = '#FFF59D';
    ctx.beginPath();
    ctx.arc(x + w * sx, y + h * sy, minDim * sr, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawIroncladGolem(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  // Aspect-preserving pixel-art canvas: cover-fit cavern backdrop + contain-fit Golem sprite so head/shield never clip
  const cols = 32;
  const rows = 24;
  const coverCell = Math.max(w / cols, h / rows);
  const spriteCell = Math.max(1, Math.min(w / cols, h / rows));
  const bgOx = x + (w - cols * coverCell) * 0.5;
  const bgOy = y + (h - rows * coverCell) * 0.5;
  const spOx = x + (w - cols * spriteCell) * 0.5;
  // Anchor golem boots onto the dungeon floor (floor begins near y + h * 0.79, boots end at gy=21)
  const floorTopY = y + h * 0.79;
  const maxSpOy = y + h - 22.5 * spriteCell;
  const spOy = Math.min(maxSpOy, Math.max(y - 2.2 * spriteCell, floorTopY - 19 * spriteCell));

  const bgPx = (gx: number, gy: number, gw: number, gh: number, color: string) => {
    ctx.fillStyle = color;
    const x0 = Math.round(bgOx + gx * coverCell);
    const y0 = Math.round(bgOy + gy * coverCell);
    const x1 = Math.round(bgOx + (gx + gw) * coverCell);
    const y1 = Math.round(bgOy + (gy + gh) * coverCell);
    ctx.fillRect(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
  };

  const px = (gx: number, gy: number, gw: number, gh: number, color: string) => {
    ctx.fillStyle = color;
    const x0 = Math.round(spOx + gx * spriteCell);
    const y0 = Math.round(spOy + gy * spriteCell);
    const x1 = Math.round(spOx + (gx + gw) * spriteCell);
    const y1 = Math.round(spOy + (gy + gh) * spriteCell);
    ctx.fillRect(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
  };

  // Cavern background bands filling full artRect height
  ctx.fillStyle = '#0B1120';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#0F1A30';
  ctx.fillRect(x, y + h * 0.08, w, h * 0.25);
  ctx.fillStyle = '#162440';
  ctx.fillRect(x, y + h * 0.33, w, h * 0.34);
  ctx.fillStyle = '#1E293B';
  ctx.fillRect(x, y + h * 0.67, w, h * 0.33);

  // Pixelated dungeon brick columns anchored to left & right edges
  const brickW = Math.max(4, Math.round(spriteCell));
  const colW = Math.min(w * 0.14, brickW * 4);
  const brickRows = Math.max(4, Math.floor((floorTopY - y) / (brickW * 2)));
  for (let row = 0; row < brickRows; row++) {
    const by = y + row * brickW * 2;
    const bh = Math.min(brickW * 2, floorTopY - by);
    if (bh <= 0) break;
    ctx.fillStyle = row % 2 === 0 ? '#1E293B' : '#273549';
    ctx.fillRect(x, by, colW, bh);
    ctx.fillStyle = row % 2 === 0 ? '#273549' : '#1E293B';
    ctx.fillRect(x + w - colW, by, colW, bh);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(x + colW - brickW, by, brickW, bh);
    ctx.fillRect(x + w - colW, by, brickW, bh);
  }

  // Glowing cavern rune crystals in background
  bgPx(5, 14, 2, 5, '#0284C7');
  bgPx(6, 13, 1, 5, '#38BDF8');
  bgPx(25, 13, 2, 6, '#0284C7');
  bgPx(25, 12, 1, 6, '#7DD3FC');

  // Stone dungeon floor with dither highlights anchored cleanly to bottom
  ctx.fillStyle = '#334155';
  ctx.fillRect(x, floorTopY, w, y + h - floorTopY);
  ctx.fillStyle = '#64748B';
  ctx.fillRect(x, floorTopY, w, Math.max(2, Math.round(spriteCell)));
  for (let gx = 0; gx < 32; gx += 2) {
    bgPx(gx, 20, 1, 1, '#475569');
    bgPx(gx + 1, 22, 1, 1, '#1E293B');
  }

  // Golem ground shadow
  px(8, 20, 16, 2, '#0B1120');

  // Golem legs (armored iron boots)
  px(10, 15, 4, 5, '#475569');
  px(18, 15, 4, 5, '#475569');
  px(10, 15, 1, 5, '#94A3B8');
  px(18, 15, 1, 5, '#94A3B8');
  px(9, 19, 5, 2, '#334155');
  px(18, 19, 5, 2, '#334155');

  // Massive Armored Torso
  px(9, 7, 14, 9, '#475569');
  px(10, 7, 12, 8, '#64748B');
  // Top shoulder bevels
  px(9, 7, 14, 1, '#CBD5E1');
  px(9, 15, 14, 1, '#1E293B');

  // Huge pauldrons (shoulders)
  px(5, 6, 5, 6, '#334155');
  px(6, 6, 4, 5, '#64748B');
  px(6, 6, 4, 1, '#E2E8F0');
  px(22, 6, 5, 6, '#334155');
  px(22, 6, 4, 5, '#64748B');
  px(22, 6, 4, 1, '#E2E8F0');

  // Left & Right Heavy Gauntlets
  px(4, 11, 4, 7, '#475569');
  px(5, 11, 2, 6, '#94A3B8');
  px(4, 16, 5, 2, '#1E293B');
  // Shield plate on right arm
  px(23, 10, 5, 8, '#1E3A8A');
  px(24, 11, 3, 6, '#38BDF8');
  px(25, 12, 1, 4, '#E0F2FE');

  // Golem Helmet / Head
  px(12, 3, 8, 5, '#334155');
  px(13, 3, 6, 4, '#94A3B8');
  px(13, 3, 6, 1, '#F8FAFC');
  // Visor slit + glowing cyan eyes
  px(13, 5, 6, 2, '#0F172A');
  px(14, 5, 2, 1, '#38BDF8');
  px(17, 5, 2, 1, '#38BDF8');
  px(14, 5, 1, 1, '#E0F2FE');
  px(17, 5, 1, 1, '#E0F2FE');

  // Glowing Arcane Rune Core on Chest
  px(14, 9, 4, 4, '#0369A1');
  px(15, 9, 2, 4, '#38BDF8');
  px(14, 10, 4, 2, '#38BDF8');
  px(15, 10, 2, 2, '#FFE600');

  // Gold rivets on armor
  px(10, 8, 1, 1, '#FACC15');
  px(21, 8, 1, 1, '#FACC15');
  px(10, 14, 1, 1, '#FACC15');
  px(21, 14, 1, 1, '#FACC15');

  // Floating pixel magic motes
  px(7, 3, 1, 1, '#38BDF8');
  px(24, 4, 1, 1, '#FFE600');
  px(26, 8, 1, 1, '#7DD3FC');
  px(4, 9, 1, 1, '#38BDF8');
}

function drawVoidBreach(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  const minDim = Math.min(w, h);

  // Deep cyber void background
  ctx.fillStyle = '#070A14';
  ctx.fillRect(x, y, w, h);

  // Perspective tactical grid (batched into a single stroke)
  ctx.strokeStyle = 'rgba(0, 240, 255, 0.16)';
  ctx.lineWidth = Math.max(1, minDim * 0.004);
  const step = Math.max(4, minDim * 0.08);
  ctx.beginPath();
  for (let gx = x; gx <= x + w; gx += step) {
    ctx.moveTo(gx, y);
    ctx.lineTo(gx, y + h);
  }
  for (let gy = y; gy <= y + h; gy += step) {
    ctx.moveTo(x, gy);
    ctx.lineTo(x + w, gy);
  }
  ctx.stroke();

  // Diagonal brutalist hazard slash band
  ctx.fillStyle = 'rgba(255, 46, 147, 0.22)';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.12, y + h);
  ctx.lineTo(x + w * 0.65, y);
  ctx.lineTo(x + w * 0.88, y);
  ctx.lineTo(x + w * 0.35, y + h);
  ctx.closePath();
  ctx.fill();

  // Concentric telemetry target rings
  ctx.strokeStyle = '#00F0FF';
  ctx.lineWidth = Math.max(1.5, minDim * 0.007);
  ctx.beginPath();
  ctx.arc(cx, cy, minDim * 0.38, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#FF2E93';
  ctx.setLineDash([minDim * 0.04, minDim * 0.025]);
  ctx.lineWidth = Math.max(2, minDim * 0.01);
  ctx.beginPath();
  ctx.arc(cx, cy, minDim * 0.3, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Shattered geometric monolith framing the dimensional rift
  ctx.fillStyle = '#111827';
  ctx.strokeStyle = '#00F0FF';
  ctx.lineWidth = Math.max(1.8, minDim * 0.008);

  // Left shard
  ctx.beginPath();
  ctx.moveTo(cx - minDim * 0.32, cy - minDim * 0.28);
  ctx.lineTo(cx - minDim * 0.08, cy - minDim * 0.34);
  ctx.lineTo(cx - minDim * 0.14, cy + minDim * 0.32);
  ctx.lineTo(cx - minDim * 0.36, cy + minDim * 0.18);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Right shard
  ctx.beginPath();
  ctx.moveTo(cx + minDim * 0.1, cy - minDim * 0.32);
  ctx.lineTo(cx + minDim * 0.34, cy - minDim * 0.18);
  ctx.lineTo(cx + minDim * 0.3, cy + minDim * 0.28);
  ctx.lineTo(cx + minDim * 0.06, cy + minDim * 0.34);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Glowing Void Rift Tear in center
  const riftGlow = ctx.createRadialGradient(cx, cy, 0, cx, cy, minDim * 0.34);
  riftGlow.addColorStop(0, '#FFFFFF');
  riftGlow.addColorStop(0.28, '#FF2E93');
  riftGlow.addColorStop(0.62, 'rgba(139, 92, 246, 0.55)');
  riftGlow.addColorStop(1, 'rgba(0, 240, 255, 0)');
  ctx.fillStyle = riftGlow;
  ctx.beginPath();
  ctx.arc(cx, cy, minDim * 0.34, 0, Math.PI * 2);
  ctx.fill();

  // Razor-sharp rift lightning polygon
  ctx.fillStyle = '#FFE600';
  ctx.beginPath();
  ctx.moveTo(cx + minDim * 0.04, cy - minDim * 0.42);
  ctx.lineTo(cx - minDim * 0.05, cy - minDim * 0.08);
  ctx.lineTo(cx + minDim * 0.09, cy - minDim * 0.04);
  ctx.lineTo(cx - minDim * 0.06, cy + minDim * 0.42);
  ctx.lineTo(cx + minDim * 0.03, cy + minDim * 0.06);
  ctx.lineTo(cx - minDim * 0.1, cy + minDim * 0.02);
  ctx.closePath();
  ctx.fill();

  // White hot inner fracture
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(cx + minDim * 0.02, cy - minDim * 0.3);
  ctx.lineTo(cx - minDim * 0.02, cy - minDim * 0.04);
  ctx.lineTo(cx + minDim * 0.04, cy - minDim * 0.01);
  ctx.lineTo(cx - minDim * 0.03, cy + minDim * 0.3);
  ctx.lineTo(cx + minDim * 0.01, cy + minDim * 0.04);
  ctx.lineTo(cx - minDim * 0.04, cy + minDim * 0.01);
  ctx.closePath();
  ctx.fill();

  // Crosshair ticks
  ctx.strokeStyle = '#FFE600';
  ctx.lineWidth = Math.max(1.5, minDim * 0.006);
  const t = minDim * 0.07;
  ctx.beginPath();
  ctx.moveTo(x + w * 0.08, y + h * 0.12);
  ctx.lineTo(x + w * 0.08 + t, y + h * 0.12);
  ctx.moveTo(x + w * 0.08, y + h * 0.12);
  ctx.lineTo(x + w * 0.08, y + h * 0.12 + t);

  ctx.moveTo(x + w * 0.92, y + h * 0.88);
  ctx.lineTo(x + w * 0.92 - t, y + h * 0.88);
  ctx.moveTo(x + w * 0.92, y + h * 0.88);
  ctx.lineTo(x + w * 0.92, y + h * 0.88 - t);
  ctx.stroke();
}

function drawZineObelisk(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const cx = x + w * 0.5;
  const cy = y + h * 0.52;
  const minDim = Math.min(w, h);

  // High-contrast stark paper white & yellow zine backdrop
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(x, y, w, h);

  // Bold risograph halftone dot pattern (batched into a single fill pass)
  ctx.fillStyle = '#000000';
  const dotStep = Math.max(8, minDim * 0.045);
  ctx.beginPath();
  for (let gx = x + dotStep * 0.5; gx < x + w; gx += dotStep) {
    for (let gy = y + dotStep * 0.5; gy < y + h; gy += dotStep) {
      const dist = Math.hypot(gx - cx, gy - cy) / (minDim * 0.65);
      const r = Math.max(0.8, (1 - Math.min(dist, 0.9)) * dotStep * 0.24);
      ctx.moveTo(gx + r, gy);
      ctx.arc(gx, gy, r, 0, Math.PI * 2);
    }
  }
  ctx.fill();

  // Hot pink brutalist sun block
  ctx.fillStyle = '#FF2E93';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = Math.max(3, minDim * 0.018);
  ctx.beginPath();
  ctx.arc(cx, cy - minDim * 0.08, minDim * 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Stark black obelisk silhouette
  ctx.fillStyle = '#000000';
  ctx.beginPath();
  ctx.moveTo(cx, y + h * 0.14);
  ctx.lineTo(cx + minDim * 0.15, y + h * 0.32);
  ctx.lineTo(cx + minDim * 0.22, y + h);
  ctx.lineTo(cx - minDim * 0.22, y + h);
  ctx.lineTo(cx - minDim * 0.15, y + h * 0.32);
  ctx.closePath();
  ctx.fill();

  // Yellow geometric eye sigil inside obelisk
  ctx.fillStyle = '#FFE600';
  ctx.beginPath();
  ctx.moveTo(cx - minDim * 0.12, cy);
  ctx.quadraticCurveTo(cx, cy - minDim * 0.12, cx + minDim * 0.12, cy);
  ctx.quadraticCurveTo(cx, cy + minDim * 0.12, cx - minDim * 0.12, cy);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#000000';
  ctx.beginPath();
  ctx.arc(cx, cy, minDim * 0.045, 0, Math.PI * 2);
  ctx.fill();
}
