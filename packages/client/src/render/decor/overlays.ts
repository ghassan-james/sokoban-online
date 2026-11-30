// Images posées sur les cases animées pendant la partie (trappe ouverte, piques, porte fermée,
// bouton allumé, tourelle, bulles de lave, chevrons du tapis), dessinées par le code dans une
// planche, une fois par taille de case. Chaque image fait une case de large et 1,5 case de haut :
// la case elle-même occupe le bas (de 0,5 à 1,5 case), le haut sert aux objets qui dépassent.

import { LAVA, METAL, SPIKE_COLS, SPIKE_ROWS } from './terrain';

type Ctx = CanvasRenderingContext2D;

export const LAVA_FRAMES = 4;
export const CONVEYOR_FRAMES = 8;

/** Toutes les images de la planche, dans l'ordre. */
export const OVERLAY_FRAMES: readonly string[] = [
  'trapOpen',
  'trapWarn',
  'spikesOut',
  'spikesWarn',
  'doorClosed',
  'buttonLit',
  'turret',
  'turretCharge',
  ...Array.from({ length: LAVA_FRAMES }, (_, k) => `lava${k}`),
  ...Array.from({ length: CONVEYOR_FRAMES }, (_, k) => `conveyor${k}`),
];

/** Hauteur d'une image, en cases. */
export const OVERLAY_H = 1.5;
/** Colonnes de la planche. */
export const OVERLAY_COLS = 8;

/** Taille de la planche pour des cases de `c` pixels. */
export function overlaySheetSize(c: number): { w: number; h: number } {
  const rows = Math.ceil(OVERLAY_FRAMES.length / OVERLAY_COLS);
  return { w: Math.ceil(OVERLAY_COLS * c), h: Math.ceil(rows * OVERLAY_H * c) };
}

/** Coin haut-gauche de l'image `index` dans la planche. */
export function overlayOrigin(index: number, c: number): { x: number; y: number } {
  return { x: (index % OVERLAY_COLS) * c, y: Math.floor(index / OVERLAY_COLS) * OVERLAY_H * c };
}

/** Dessine toute la planche. */
export function paintOverlaySheet(ctx: Ctx, c: number): void {
  const { w, h } = overlaySheetSize(c);
  ctx.clearRect(0, 0, w, h);
  OVERLAY_FRAMES.forEach((name, i) => {
    const o = overlayOrigin(i, c);
    ctx.save();
    ctx.beginPath();
    ctx.rect(o.x, o.y, c, OVERLAY_H * c);
    ctx.clip();
    paintOverlay(ctx, name, o.x, o.y, c);
    ctx.restore();
  });
}

/** Une image ; (x, y) : coin haut-gauche de l'image (la case commence 0,5 case plus bas). */
export function paintOverlay(ctx: Ctx, name: string, x: number, y: number, c: number): void {
  const a = c / 16;
  const fy = y + (OVERLAY_H - 1) * c; // haut de la case
  if (name.startsWith('lava')) return lavaBubbles(ctx, Number(name.slice(4)), x, fy, c, a);
  if (name.startsWith('conveyor')) return chevrons(ctx, Number(name.slice(8)), x, fy, c, a);
  switch (name) {
    case 'trapOpen': {
      ctx.fillStyle = '#0b0705';
      ctx.fillRect(x + 3 * a, fy + 3 * a, c - 6 * a, c - 6 * a);
      const g = ctx.createLinearGradient(0, fy + 3 * a, 0, fy + c * 0.55);
      g.addColorStop(0, '#3d2d27');
      g.addColorStop(1, 'rgba(11,7,5,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x + 3 * a, fy + 3 * a, c - 6 * a, c * 0.55 - 3 * a);
      // Battants rabattus contre le cadre.
      ctx.fillStyle = METAL.dark;
      ctx.fillRect(x + 3 * a, fy + 3 * a, a * 1.5, c - 6 * a);
      ctx.fillRect(x + c - 4.5 * a, fy + 3 * a, a * 1.5, c - 6 * a);
      return;
    }
    case 'trapWarn':
      ctx.fillStyle = METAL.outline;
      ctx.fillRect(x + c / 2 - 1.5 * a, fy + 3 * a, 3 * a, c - 6 * a);
      ctx.fillStyle = 'rgba(255,80,40,0.85)';
      ctx.fillRect(x + c / 2 - a / 2, fy + 4 * a, a, c - 8 * a);
      return;
    case 'spikesWarn':
      for (const sy of SPIKE_ROWS) for (const sx of SPIKE_COLS) spike(ctx, x + c * sx, fy + c * sy + a / 2, a * 2, a * 1.6, a);
      return;
    case 'spikesOut':
      for (const sy of SPIKE_ROWS) for (const sx of SPIKE_COLS) spike(ctx, x + c * sx, fy + c * sy + a / 2, a * 2.8, a * 6, a);
      return;
    case 'doorClosed':
      return portcullis(ctx, x, fy, c, a);
    case 'buttonLit': {
      const cx = x + c / 2;
      const cy = fy + c / 2;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, c * 0.5);
      g.addColorStop(0, 'rgba(140,233,154,0.55)');
      g.addColorStop(1, 'rgba(140,233,154,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, fy, c, c);
      ctx.fillStyle = '#2b8a3e';
      ctx.beginPath();
      ctx.ellipse(cx, cy + a * 0.5, c * 0.23, c * 0.19, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#51cf66';
      ctx.beginPath();
      ctx.ellipse(cx, cy - a * 0.5, c * 0.23, c * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fillRect(cx - c * 0.12, cy - c * 0.13, a * 2, a);
      return;
    }
    case 'turret':
      return turret(ctx, x, fy, c, a, false);
    case 'turretCharge':
      return turret(ctx, x, fy, c, a, true);
    default:
      return;
  }
}

/** Une pique : triangle de métal, éclairé à gauche ; (x, base) : milieu de sa base. */
function spike(ctx: Ctx, x: number, base: number, w: number, h: number, a: number): void {
  ctx.fillStyle = METAL.outline;
  ctx.beginPath();
  ctx.moveTo(x - w / 2 - a / 2, base + a / 2);
  ctx.lineTo(x, base - h - a / 2);
  ctx.lineTo(x + w / 2 + a / 2, base + a / 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = METAL.light;
  ctx.beginPath();
  ctx.moveTo(x - w / 2, base);
  ctx.lineTo(x, base - h);
  ctx.lineTo(x, base);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = METAL.base;
  ctx.beginPath();
  ctx.moveTo(x, base);
  ctx.lineTo(x, base - h);
  ctx.lineTo(x + w / 2, base);
  ctx.closePath();
  ctx.fill();
}

/** Porte fermée : herse de fer dressée sur le rail (milieu de la case). */
function portcullis(ctx: Ctx, x: number, fy: number, c: number, a: number): void {
  const rail = fy + c * 0.5 + a;
  const top = rail - c * 0.72;
  // Ombre au sol.
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(x, rail - a, c, a * 3);
  const bars = 4;
  const bw = a * 2;
  for (let k = 0; k < bars; k++) {
    const bx = x + a * 1.5 + (k * (c - 3 * a - bw)) / (bars - 1);
    ctx.fillStyle = METAL.outline;
    ctx.fillRect(bx - a / 2, top, bw + a, rail - top + a / 2);
    ctx.fillStyle = METAL.base;
    ctx.fillRect(bx, top, bw, rail - top);
    ctx.fillStyle = METAL.light;
    ctx.fillRect(bx, top, a * 0.8, rail - top);
    // Pointe en bas.
    ctx.fillStyle = METAL.dark;
    ctx.fillRect(bx, rail - a, bw, a);
  }
  for (const by of [top, top + (rail - top) * 0.45]) {
    ctx.fillStyle = METAL.outline;
    ctx.fillRect(x, by - a / 2, c, a * 3);
    ctx.fillStyle = '#6b7380';
    ctx.fillRect(x, by, c, a * 2);
    ctx.fillStyle = METAL.light;
    ctx.fillRect(x, by, c, a * 0.7);
    ctx.fillStyle = METAL.dark;
    for (const rx of [0.25, 0.75]) ctx.fillRect(x + c * rx - a / 2, by + a / 2, a, a);
  }
}

/** Tourelle : socle, corps rond, quatre canons, œil rouge qui s'allume avant le tir. */
function turret(ctx: Ctx, x: number, fy: number, c: number, a: number, charging: boolean): void {
  const cx = x + c / 2;
  const body = { x: x + c * 0.2, y: fy + c * 0.12, w: c * 0.6, h: c * 0.66 };
  ctx.fillStyle = METAL.outline;
  // Canons gauche et droite.
  ctx.fillRect(x + c * 0.04, fy + c * 0.4, c * 0.92, a * 3.2);
  ctx.fillStyle = '#4d5468';
  ctx.fillRect(x + c * 0.05, fy + c * 0.4 + a * 0.6, c * 0.9, a * 2);
  // Canon du haut.
  ctx.fillStyle = METAL.outline;
  ctx.fillRect(cx - a * 1.6, fy - c * 0.12, a * 3.2, c * 0.3);
  ctx.fillStyle = '#4d5468';
  ctx.fillRect(cx - a, fy - c * 0.11, a * 2, c * 0.28);
  // Corps.
  ctx.fillStyle = METAL.outline;
  roundRect(ctx, body.x - a, body.y - a, body.w + 2 * a, body.h + 2 * a, c * 0.18);
  ctx.fill();
  ctx.fillStyle = '#5c6380';
  roundRect(ctx, body.x, body.y, body.w, body.h, c * 0.16);
  ctx.fill();
  ctx.fillStyle = '#7d86a8';
  roundRect(ctx, body.x, body.y, body.w, body.h * 0.45, c * 0.16);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(body.x + a * 2, body.y + a, a * 3, a);
  // Bouche du canon avant.
  ctx.fillStyle = METAL.outline;
  ctx.beginPath();
  ctx.ellipse(cx, body.y + body.h - a * 1.5, a * 2.2, a * 1.4, 0, 0, Math.PI * 2);
  ctx.fill();
  // Œil.
  const ey = body.y + body.h * 0.42;
  if (charging) {
    const g = ctx.createRadialGradient(cx, ey, 0, cx, ey, c * 0.45);
    g.addColorStop(0, 'rgba(255,80,60,0.75)');
    g.addColorStop(1, 'rgba(255,80,60,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, fy - c * 0.2, c, c * 1.2);
  }
  ctx.fillStyle = METAL.outline;
  ctx.fillRect(cx - a * 2, ey - a * 2, a * 4, a * 4);
  ctx.fillStyle = charging ? '#ff8787' : '#a61e1e';
  ctx.fillRect(cx - a * 1.5, ey - a * 1.5, a * 3, a * 3);
  ctx.fillStyle = charging ? '#ffffff' : '#e03131';
  ctx.fillRect(cx - a * 1.5, ey - a * 1.5, a, a);
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Bulles de lave : elles gonflent puis éclatent sur LAVA_FRAMES images. */
function lavaBubbles(ctx: Ctx, k: number, x: number, fy: number, c: number, a: number): void {
  const spots: [number, number, number][] = [
    [0.3, 0.35, 0],
    [0.68, 0.62, 2],
    [0.45, 0.8, 1],
  ];
  for (const [sx, sy, phase] of spots) {
    const f = (k + phase) % LAVA_FRAMES;
    const bx = x + c * sx;
    const by = fy + c * sy;
    if (f === LAVA_FRAMES - 1) {
      // Éclatement : petit anneau clair.
      ctx.strokeStyle = 'rgba(255,224,138,0.8)';
      ctx.lineWidth = a * 0.8;
      ctx.beginPath();
      ctx.arc(bx, by, a * 2.6, 0, Math.PI * 2);
      ctx.stroke();
      continue;
    }
    const r = a * (0.9 + f * 0.8);
    ctx.fillStyle = LAVA.dark;
    ctx.beginPath();
    ctx.arc(bx, by + a * 0.4, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = LAVA.light;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = LAVA.glow;
    ctx.fillRect(bx - r * 0.5, by - r * 0.6, a, a);
  }
}

/** Chevrons du tapis vers la droite, décalés de k/CONVEYOR_FRAMES d'un intervalle. */
function chevrons(ctx: Ctx, k: number, x: number, fy: number, c: number, a: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, fy + a * 1.5, c, c - a * 3);
  ctx.clip();
  const gap = c / 2;
  const shift = (k / CONVEYOR_FRAMES) * gap;
  const cy = fy + c / 2;
  const h = c * 0.2;
  const w = c * 0.12;
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'butt';
  for (let cxp = x - gap + shift; cxp < x + c + gap; cxp += gap) {
    for (const [color, width] of [
      ['rgba(20,22,28,0.9)', a * 3.2],
      ['#d5dae3', a * 1.8],
    ] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(cxp - w / 2, cy - h);
      ctx.lineTo(cxp + w / 2, cy);
      ctx.lineTo(cxp - w / 2, cy + h);
      ctx.stroke();
    }
  }
  ctx.restore();
}
