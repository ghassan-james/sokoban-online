// Fonds d'écran des mondes, dessinés par le code en pixel art (sans Phaser). Chaque fond est fait
// de couches peintes une fois dans de petits canvas (1 pixel d'art = `s` pixels d'écran, sans
// lissage), puis affichées par Backdrop.ts : un décor lointain fixe, des bandes qui défilent
// lentement à l'horizontale (nuages, îles) et des « champs » répétés dans les deux sens (étoiles,
// neige, braises). Tout est tiré de hash2 : le même fond à chaque fois.
// Pour rester net, on ne dessine qu'avec fillRect sur des coordonnées entières.

import type { WorldId } from '@sokoban/core';
import { hash2 } from './autotile';

type Ctx = Pick<CanvasRenderingContext2D, 'fillRect' | 'clearRect'> & { fillStyle: CanvasRenderingContext2D['fillStyle'] };

export type LayerKind = 'far' | 'band' | 'field';

export interface BackdropLayer {
  id: string;
  /** far : tout l'écran, fixe ; band : bande répétée à l'horizontale ; field : carré répété. */
  kind: LayerKind;
  /** Vitesse de défilement, en pixels d'art par seconde (x vers la droite, y vers le bas). */
  vx: number;
  vy: number;
  /** Scintillement (opacité qui varie lentement). */
  twinkle?: boolean;
}

/** Largeur d'une bande répétée, côté d'un champ répété (pixels d'art). */
export const BAND_W = 256;
export const FIELD = 128;

/** Taille d'un pixel d'art à l'écran : environ 320 pixels d'art sur le grand côté. */
export function backdropScale(viewW: number, viewH: number): number {
  return Math.max(2, Math.min(6, Math.round(Math.max(viewW, viewH) / 320)));
}

/** Taille du fond en pixels d'art (arrondie au-dessus : il couvre tout l'écran). */
export function artSize(viewW: number, viewH: number): { s: number; w: number; h: number } {
  const s = backdropScale(viewW, viewH);
  return { s, w: Math.max(1, Math.ceil(viewW / s)), h: Math.max(1, Math.ceil(viewH / s)) };
}

const LAYERS: Record<WorldId, BackdropLayer[]> = {
  classique: [
    { id: 'far', kind: 'far', vx: 0, vy: 0 },
    { id: 'clouds', kind: 'band', vx: 3, vy: 0 },
  ],
  prairie: [
    { id: 'far', kind: 'far', vx: 0, vy: 0 },
    { id: 'islands', kind: 'band', vx: 1.2, vy: 0 },
    { id: 'clouds', kind: 'band', vx: 4, vy: 0 },
  ],
  canyon: [
    { id: 'far', kind: 'far', vx: 0, vy: 0 },
    { id: 'clouds', kind: 'band', vx: 2.5, vy: 0 },
  ],
  volcan: [
    { id: 'far', kind: 'far', vx: 0, vy: 0 },
    { id: 'smoke', kind: 'band', vx: 2, vy: 0 },
    { id: 'embers', kind: 'field', vx: 1.5, vy: -7 },
  ],
  glace: [
    { id: 'far', kind: 'far', vx: 0, vy: 0 },
    { id: 'clouds', kind: 'band', vx: 2, vy: 0 },
    { id: 'snow', kind: 'field', vx: -2.5, vy: 9 },
  ],
  ciel: [
    { id: 'far', kind: 'far', vx: 0, vy: 0 },
    { id: 'clouds', kind: 'band', vx: 2, vy: 0 },
    { id: 'puffs', kind: 'band', vx: 6, vy: 0 },
  ],
  espace: [
    { id: 'far', kind: 'far', vx: 0, vy: 0 },
    { id: 'stars', kind: 'field', vx: 0.8, vy: 0 },
    { id: 'twinkle', kind: 'field', vx: 0.4, vy: 0, twinkle: true },
  ],
};

export function backdropLayers(world: WorldId): readonly BackdropLayer[] {
  return LAYERS[world];
}

/** Taille du canvas d'une couche, pour un fond de `artW × artH` pixels d'art. */
export function layerSize(layer: BackdropLayer, artW: number, artH: number): { w: number; h: number } {
  if (layer.kind === 'far') return { w: artW, h: artH };
  if (layer.kind === 'band') return { w: BAND_W, h: artH };
  return { w: FIELD, h: FIELD };
}

// --- Couleurs ----------------------------------------------------------------------------

interface CloudColors {
  base: string;
  shade: string;
  light: string;
}

const SKY: Record<WorldId, string[]> = {
  classique: ['#ee9c68', '#f3ae78', '#f6c08b', '#f9d2a2', '#fbe2bc', '#fcefd6'],
  prairie: ['#4fa8e8', '#66b6ed', '#82c5f1', '#a0d4f5', '#c0e3f7', '#ddf1f8'],
  canyon: ['#e4825a', '#eb9563', '#f1a96f', '#f6be82', '#f9d39b', '#fce5bb'],
  volcan: ['#160b11', '#200f18', '#2e1320', '#431827', '#621f2a', '#8c2c28', '#bb4429'],
  glace: ['#6aa2ca', '#7fb3d7', '#99c5e2', '#b4d7eb', '#cfe7f3', '#e8f5fb'],
  ciel: ['#2f8fdc', '#47a2e5', '#64b5ed', '#85c7f3', '#a7d8f7', '#c9e8fa'],
  espace: ['#0a071e', '#0f0b29', '#141034', '#1a143f', '#20184a', '#271d56'],
};

const CLOUDS: Record<WorldId, CloudColors> = {
  classique: { base: '#fff1de', shade: '#f2cfa8', light: '#ffffff' },
  prairie: { base: '#f6fbff', shade: '#cfe6f8', light: '#ffffff' },
  canyon: { base: '#fde7cc', shade: '#f2c49a', light: '#fff6e8' },
  volcan: { base: '#4d3743', shade: '#2e1f28', light: '#6e5160' },
  glace: { base: '#f8fcff', shade: '#cfe5f3', light: '#ffffff' },
  ciel: { base: '#f8fbff', shade: '#d3e1f6', light: '#ffffff' },
  espace: { base: '#ffffff', shade: '#ffffff', light: '#ffffff' },
};

// --- Primitives en pixels d'art ----------------------------------------------------------

function px(ctx: Ctx, x: number, y: number, w: number, h: number, color: string): void {
  const x0 = Math.round(x);
  const y0 = Math.round(y);
  const w0 = Math.round(x + w) - x0;
  const h0 = Math.round(y + h) - y0;
  if (w0 <= 0 || h0 <= 0) return;
  ctx.fillStyle = color;
  ctx.fillRect(x0, y0, w0, h0);
}

/** Ciel en bandes de couleur, avec une trame en damier aux jointures (pas de dégradé lissé). */
function sky(ctx: Ctx, w: number, h: number, colors: readonly string[]): void {
  const n = colors.length;
  const band = h / n;
  for (let i = 0; i < n; i++) px(ctx, 0, i * band, w, band + 1, colors[i]!);
  for (let i = 1; i < n; i++) {
    const y = Math.round(i * band);
    // Deux rangées de damier : la couleur du dessous monte, celle du dessus descend.
    for (let x = 0; x < w; x += 2) {
      px(ctx, x + 1, y - 1, 1, 1, colors[i]!);
      px(ctx, x, y, 1, 1, colors[i - 1]!);
    }
  }
}

/** Disque plein, rangée par rangée. */
function disc(ctx: Ctx, cx: number, cy: number, r: number, color: string): void {
  for (const [dy, half] of discRows(r)) px(ctx, Math.round(cx) - half, Math.round(cy) + dy, half * 2 + 1, 1, color);
}

/** Rangées d'un disque de pixels : [décalage vertical, demi-largeur], sans pointe d'un pixel. */
function discRows(r: number): [number, number][] {
  const R = Math.max(0.5, r);
  const rows: [number, number][] = [];
  for (let dy = -Math.ceil(R); dy <= Math.ceil(R); dy++) {
    const d = Math.abs(dy) + 0.5;
    if (d > R + 0.25) continue;
    rows.push([dy, Math.round(Math.sqrt(Math.max(0, R * R - d * d)))]);
  }
  return rows;
}

/** Disque éclairé en haut à gauche : ombre sur la droite, petit reflet. */
function shadedDisc(ctx: Ctx, cx: number, cy: number, r: number, base: string, shade: string, light: string): void {
  disc(ctx, cx, cy, r, base);
  for (const [dy, half] of discRows(r)) {
    const from = Math.round(half * 0.25 - dy * 0.35);
    if (from < half) px(ctx, Math.round(cx) + from, Math.round(cy) + dy, half - from + 1, 1, shade);
  }
  disc(ctx, cx - r * 0.4, cy - r * 0.4, Math.max(1, r * 0.22), light);
}

/** Bruit lisse 1D entre 0 et 1, périodique si `period` (pour les bandes répétées). */
function noise1(x: number, cell: number, seed: number, period = 0): number {
  const i = Math.floor(x / cell);
  const f = x / cell - i;
  const n = period > 0 ? Math.max(1, Math.round(period / cell)) : 0;
  const at = (k: number): number => hash2(n ? ((k % n) + n) % n : k, 7, seed);
  const t = f * f * (3 - 2 * f);
  return at(i) * (1 - t) + at(i + 1) * t;
}

/** Nuage en boules : l'ombre d'abord (décalée vers le bas), puis le blanc, puis un reflet. */
function cloud(ctx: Ctx, x: number, y: number, r: number, c: CloudColors, seed: number): void {
  const puffs = [
    { dx: -r * 0.95, dy: r * 0.3, k: 0.62 },
    { dx: 0, dy: 0, k: 1 },
    { dx: r * 0.95, dy: r * 0.22, k: 0.72 },
    { dx: r * (1.6 + hash2(seed, 1, 3) * 0.3), dy: r * 0.48, k: 0.45 },
    { dx: -r * 1.6, dy: r * 0.52, k: 0.4 },
  ];
  for (const p of puffs) disc(ctx, x + p.dx, y + p.dy + 2, r * p.k, c.shade);
  px(ctx, x - r * 1.9, y + r * 0.5, r * 3.9, r * 0.45 + 2, c.shade);
  for (const p of puffs) disc(ctx, x + p.dx, y + p.dy, r * p.k, c.base);
  px(ctx, x - r * 1.9, y + r * 0.5, r * 3.9, r * 0.45, c.base);
  disc(ctx, x - r * 0.3, y - r * 0.35, Math.max(1, r * 0.35), c.light);
}

/** Élément d'une bande répétée : dessiné aussi une largeur à gauche et à droite (raccord). */
function wrapped(w: number, draw: (x: number) => void, x: number): void {
  draw(x - w);
  draw(x);
  draw(x + w);
}

/** Colline au relief doux : une colonne par pixel d'art. */
function hills(ctx: Ctx, w: number, h: number, base: number, amp: number, cell: number, seed: number, color: string, top?: string): void {
  for (let x = 0; x < w; x++) {
    const y = Math.round(base - noise1(x, cell, seed) * amp);
    px(ctx, x, y, 1, h - y, color);
    if (top) px(ctx, x, y, 1, 1, top);
  }
}

/** Chaîne de pics (montagnes, volcans) : hauteur min. des cônes ; côté droit dans l'ombre. */
interface Peak {
  x: number;
  y: number;
  slope: number;
}

function peaksAt(w: number, base: number, spread: number, rise: number, seed: number): Peak[] {
  const peaks: Peak[] = [];
  const n = Math.ceil(w / spread) + 2;
  for (let i = -1; i < n; i++) {
    peaks.push({
      x: (i + 0.2 + hash2(i, 1, seed) * 0.6) * spread,
      y: base - rise * (0.55 + 0.45 * hash2(i, 2, seed)),
      slope: 0.8 + hash2(i, 3, seed) * 0.6,
    });
  }
  return peaks;
}

function mountains(
  ctx: Ctx,
  w: number,
  h: number,
  peaks: readonly Peak[],
  colors: { base: string; shade: string; cap?: string; capShade?: string; capH?: number },
): void {
  for (let x = 0; x < w; x++) {
    let best: Peak = peaks[0]!;
    let y = Infinity;
    for (const p of peaks) {
      const py = p.y + Math.abs(x + 0.5 - p.x) * p.slope + (hash2(x, 5, Math.round(p.x)) < 0.2 ? 1 : 0);
      if (py < y) {
        y = py;
        best = p;
      }
    }
    const top = Math.round(y);
    const shadow = x + 0.5 > best.x;
    px(ctx, x, top, 1, h - top, shadow ? colors.shade : colors.base);
    if (colors.cap) {
      const capEnd = Math.round(best.y + (colors.capH ?? 6) + hash2(x, 9, 1) * 2);
      if (capEnd > top) px(ctx, x, top, 1, capEnd - top, shadow ? (colors.capShade ?? colors.cap) : colors.cap);
    }
  }
}

/** Soleil : disque et halo en trame. */
function sun(ctx: Ctx, cx: number, cy: number, r: number, color: string, glow: string): void {
  for (let dy = -r * 2; dy <= r * 2; dy++) {
    for (let dx = -r * 2; dx <= r * 2; dx++) {
      const d = Math.hypot(dx, dy);
      if (d > r && d < r * 1.7 && (dx + dy) % 2 === 0) px(ctx, cx + dx, cy + dy, 1, 1, glow);
    }
  }
  disc(ctx, cx, cy, r, color);
}

// --- Mondes --------------------------------------------------------------------------------

function farClassique(ctx: Ctx, w: number, h: number): void {
  sky(ctx, w, h * 0.72, SKY.classique);
  px(ctx, 0, h * 0.72, w, h, SKY.classique.at(-1)!);
  sun(ctx, w * 0.72, h * 0.5, 9, '#fff3d6', '#fde3b8');
  hills(ctx, w, h, h * 0.74, h * 0.1, 46, 11, '#c2a88c');
  // Petites maisons de briques sur la colline du fond.
  for (let i = 0; i < Math.ceil(w / 70); i++) {
    if (hash2(i, 0, 12) > 0.7) continue;
    const x = i * 70 + hash2(i, 1, 12) * 40;
    const y = Math.round(h * 0.74 - noise1(x, 46, 11) * h * 0.1);
    const bw = 6 + Math.round(hash2(i, 2, 12) * 5);
    const bh = 5 + Math.round(hash2(i, 3, 12) * 3);
    px(ctx, x, y - bh, bw, bh + 2, '#b75d40');
    for (let k = 0; k < Math.ceil(bw / 2) + 1; k++) px(ctx, x - 1 + k, y - bh - k, bw + 2 - 2 * k, 1, '#8f4430');
    px(ctx, x + 2, y - bh + 2, 1, 2, '#ffd98a');
  }
  hills(ctx, w, h, h * 0.86, h * 0.08, 34, 13, '#a38264', '#b9997a');
  hills(ctx, w, h, h * 0.95, h * 0.05, 24, 14, '#8b6c52', '#9c7c60');
}

function farPrairie(ctx: Ctx, w: number, h: number): void {
  sky(ctx, w, h * 0.75, SKY.prairie);
  px(ctx, 0, h * 0.75, w, h, SKY.prairie.at(-1)!);
  sun(ctx, w * 0.78, h * 0.16, 8, '#fff3a8', '#fff9d6');
  hills(ctx, w, h, h * 0.8, h * 0.1, 52, 21, '#a9d9b4');
  hills(ctx, w, h, h * 0.88, h * 0.09, 38, 22, '#80c65c', '#a7e07c');
  // Arbres ronds sur la colline du devant.
  for (let i = 0; i < Math.ceil(w / 23); i++) {
    if (hash2(i, 0, 23) > 0.45) continue;
    const x = i * 23 + hash2(i, 1, 23) * 12;
    const y = Math.round(h * 0.88 - noise1(x, 38, 22) * h * 0.09);
    px(ctx, x, y - 4, 2, 5, '#87593a');
    disc(ctx, x + 1, y - 7, 4, '#4f9a3f');
    disc(ctx, x, y - 8, 2, '#6fb55a');
  }
  hills(ctx, w, h, h * 0.97, h * 0.04, 26, 24, '#5fa84a', '#7cc261');
}

function islandsPrairie(ctx: Ctx, w: number, h: number): void {
  for (let i = 0; i < 3; i++) {
    const iw = 22 + Math.round(hash2(i, 1, 31) * 22);
    const x = Math.round((i + 0.15 + hash2(i, 2, 31) * 0.5) * (w / 3));
    const y = Math.round(h * (0.16 + 0.12 * i + hash2(i, 3, 31) * 0.08));
    wrapped(w, (ox) => island(ctx, ox, y, iw, i), x);
  }
}

function island(ctx: Ctx, x: number, y: number, iw: number, seed: number): void {
  const depth = Math.round(iw * 0.55);
  for (let k = 0; k < depth; k++) {
    const t = k / depth;
    const half = Math.max(1, Math.round((iw / 2) * Math.pow(1 - t, 0.9)));
    px(ctx, x - half, y + 3 + k, half, 1, '#a9774e');
    px(ctx, x, y + 3 + k, half, 1, '#87593a');
  }
  for (let k = 0; k < 4; k++) {
    const rx = x - iw / 3 + hash2(seed, k, 32) * (iw * 0.66);
    px(ctx, rx, y + 3 + depth * 0.4, 1, 3 + Math.round(hash2(seed, k, 33) * 4), '#5a3d24');
  }
  px(ctx, x - iw / 2 - 1, y, iw + 2, 3, '#80c65c');
  px(ctx, x - iw / 2, y, iw, 1, '#a7e07c');
  if (seed % 2 === 0) {
    px(ctx, x + 2, y - 4, 2, 4, '#87593a');
    disc(ctx, x + 3, y - 7, 4, '#4f9a3f');
    disc(ctx, x + 2, y - 8, 2, '#6fb55a');
  }
}

function cloudBand(ctx: Ctx, w: number, h: number, world: WorldId, count: number, rMin: number, rMax: number, yMin: number, yMax: number, seed: number): void {
  for (let i = 0; i < count; i++) {
    const r = rMin + Math.round(hash2(i, 1, seed) * (rMax - rMin));
    const x = Math.round((i + hash2(i, 2, seed) * 0.6) * (w / count));
    const y = Math.round(h * (yMin + (yMax - yMin) * hash2(i, 3, seed)));
    wrapped(w, (ox) => cloud(ctx, ox, y, r, CLOUDS[world], i + seed), x);
  }
}

function farCanyon(ctx: Ctx, w: number, h: number): void {
  sky(ctx, w, h * 0.72, SKY.canyon);
  px(ctx, 0, h * 0.72, w, h, SKY.canyon.at(-1)!);
  sun(ctx, w * 0.25, h * 0.55, 10, '#fff1c9', '#fde3b0');
  mesas(ctx, w, h, h * 0.74, h * 0.16, 41, '#e8ad86', '#e8ad86', null);
  mesas(ctx, w, h, h * 0.84, h * 0.16, 42, '#c97a52', '#b0633e', '#d98a5e');
  mesas(ctx, w, h, h * 0.95, h * 0.12, 43, '#a95a3a', '#924a2e', '#bb6c48');
}

/** Plateaux à sommet plat et parois verticales, avec des strates. */
function mesas(ctx: Ctx, w: number, h: number, base: number, amp: number, seed: number, color: string, shade: string, strata: string | null): void {
  let prev = 0;
  for (let x = 0; x < w; x++) {
    const v = noise1(x, 30, seed);
    const level = Math.floor(v * 4) / 4;
    const y = Math.round(base - level * amp);
    // Paroi éclairée ou à l'ombre selon le sens de la marche.
    const cliff = x > 0 && y > prev;
    px(ctx, x, y, 1, h - y, cliff ? shade : color);
    if (strata) for (let sy = y + 3; sy < h; sy += 5) px(ctx, x, sy, 1, 1, strata);
    prev = y;
  }
}

function farVolcan(ctx: Ctx, w: number, h: number): void {
  sky(ctx, w, h * 0.8, SKY.volcan);
  px(ctx, 0, h * 0.8, w, h, SKY.volcan.at(-1)!);
  const back = peaksAt(w, h * 0.8, 120, h * 0.3, 51);
  mountains(ctx, w, h, back, { base: '#3c2a34', shade: '#2b1e26' });
  // Coulées de lave depuis le haut des volcans du fond.
  for (const p of back) {
    if (p.x < -10 || p.x > w + 10) continue;
    let x = p.x;
    for (let y = Math.round(p.y + 1); y < h * 0.86; y++) {
      x += (hash2(Math.round(p.x), y, 52) - 0.5) * 1.2;
      px(ctx, x, y, 1, 1, '#ff7139');
      if (hash2(Math.round(p.x), y, 53) < 0.3) px(ctx, x, y, 1, 1, '#ffc65c');
    }
    for (let k = 0; k < 10; k++) {
      px(ctx, p.x - 4 + hash2(k, 1, Math.round(p.x)) * 8, p.y - 1 - hash2(k, 2, Math.round(p.x)) * 6, 1, 1, k % 3 ? '#ff7139' : '#ffc65c');
    }
  }
  mountains(ctx, w, h, peaksAt(w, h * 0.9, 80, h * 0.16, 54), { base: '#2b1e26', shade: '#1b1016' });
  // Lac de lave au loin.
  px(ctx, 0, h * 0.93, w, h, '#ff7a3d');
  for (let x = 0; x < w; x++) {
    if (hash2(x, 1, 55) < 0.35) px(ctx, x, h * 0.93 + 1 + Math.floor(hash2(x, 2, 55) * 4), 2, 1, '#ffc65c');
    if (hash2(x, 3, 55) < 0.12) px(ctx, x, h * 0.93 + Math.floor(hash2(x, 4, 55) * 6), 3, 1, '#5a2028');
  }
  px(ctx, 0, Math.round(h * 0.93) - 1, w, 1, '#bb4429');
}

function farGlace(ctx: Ctx, w: number, h: number): void {
  sky(ctx, w, h * 0.75, SKY.glace);
  px(ctx, 0, h * 0.75, w, h, SKY.glace.at(-1)!);
  // Aurore pâle.
  for (let x = 0; x < w; x++) {
    const y = Math.round(h * 0.16 + Math.sin(x / 23) * 6 + noise1(x, 40, 61) * 10);
    for (let k = 0; k < 8; k++) if ((x + k) % 2 === 0) px(ctx, x, y + k, 1, 1, k < 3 ? '#b8f5dd' : '#a6e3e8');
  }
  mountains(ctx, w, h, peaksAt(w, h * 0.78, 90, h * 0.3, 62), {
    base: '#a9cbe2',
    shade: '#93b9d4',
    cap: '#f4fbff',
    capShade: '#d6e9f5',
    capH: 9,
  });
  mountains(ctx, w, h, peaksAt(w, h * 0.9, 60, h * 0.2, 63), {
    base: '#6f9fc4',
    shade: '#5f8fb5',
    cap: '#ffffff',
    capShade: '#dceefa',
    capH: 7,
  });
  hills(ctx, w, h, h * 0.97, h * 0.04, 30, 64, '#eaf6fb', '#ffffff');
}

function farCiel(ctx: Ctx, w: number, h: number): void {
  sky(ctx, w, h, SKY.ciel);
  sun(ctx, w * 0.2, h * 0.14, 11, '#fff6d8', '#fffbe9');
  // Mer de nuages en bas de l'écran.
  const c = CLOUDS.ciel;
  for (let row = 0; row < 3; row++) {
    const y = h * (0.78 + row * 0.08);
    const r = 9 + row * 3;
    const tint = row === 0 ? { base: '#dfeaf9', shade: '#c8d8f2', light: '#eef3fc' } : c;
    for (let x = -r; x < w + r * 2; x += r * 2.4) cloud(ctx, x + hash2(Math.round(x), row, 71) * r, y, r, tint, row);
  }
  px(ctx, 0, h * 0.9, w, h, c.base);
}

function farEspace(ctx: Ctx, w: number, h: number): void {
  sky(ctx, w, h, SKY.espace);
  // Nébuleuses en trame.
  const blobs = [
    { x: w * 0.25, y: h * 0.3, r: Math.min(w, h) * 0.28, c: '#2c1f63', c2: '#4a3496' },
    { x: w * 0.8, y: h * 0.7, r: Math.min(w, h) * 0.24, c: '#173f57', c2: '#24647a' },
  ];
  for (const b of blobs) {
    for (let y = Math.floor(b.y - b.r); y < b.y + b.r; y++) {
      for (let x = Math.floor(b.x - b.r); x < b.x + b.r; x++) {
        const d = Math.hypot(x - b.x, (y - b.y) * 1.4) / b.r + (noise1(x + y * 0.5, 9, 81) - 0.5) * 0.5;
        if (d < 0.55 ? (x + y) % 2 === 0 : d < 0.9 && x % 2 === 0 && y % 2 === 0) px(ctx, x, y, 1, 1, d < 0.35 ? b.c2 : b.c);
      }
    }
  }
  // Planète à anneau et petite lune.
  const pr = Math.max(10, Math.round(Math.min(w, h) * 0.09));
  const px0 = w * 0.74;
  const py0 = h * 0.24;
  ring(ctx, px0, py0, pr, false);
  shadedDisc(ctx, px0, py0, pr, '#9d8de2', '#6858b8', '#c9c0f5');
  px(ctx, px0 - pr * 0.8, py0 - pr * 0.1, pr * 1.6, 1, '#887ad0');
  px(ctx, px0 - pr * 0.7, py0 + pr * 0.35, pr * 1.4, 1, '#887ad0');
  ring(ctx, px0, py0, pr, true);
  shadedDisc(ctx, w * 0.18, h * 0.82, Math.max(5, pr * 0.45), '#c6fbff', '#7fb6c4', '#ffffff');
}

/** Anneau de la planète : moitié arrière (derrière) ou avant (devant). */
function ring(ctx: Ctx, cx: number, cy: number, r: number, front: boolean): void {
  const R = r * 1.8;
  const steps = Math.ceil(R * 8);
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * 2 * Math.PI;
    const s = Math.sin(t);
    if (s > 0 !== front) continue;
    const x = cx + Math.cos(t) * R;
    const y = cy + s * R * 0.28 - Math.cos(t) * R * 0.12;
    px(ctx, x, y, 1, 1, '#83f5ff');
    px(ctx, x, y + 1, 1, 1, '#4fb8cc');
  }
}

/** Champ de points répété (étoiles, neige, braises), sur un carré de `size`. */
function dots(ctx: Ctx, size: number, count: number, seed: number, colors: readonly string[], big = 0): void {
  for (let i = 0; i < count; i++) {
    const x = Math.floor(hash2(i, 1, seed) * size);
    const y = Math.floor(hash2(i, 2, seed) * size);
    const color = colors[Math.floor(hash2(i, 3, seed) * colors.length)]!;
    const s = hash2(i, 4, seed) < big ? 2 : 1;
    px(ctx, x, y, s, s, color);
  }
}

/** Étoiles en croix (scintillent). */
function crossStars(ctx: Ctx, size: number, count: number, seed: number): void {
  for (let i = 0; i < count; i++) {
    const x = 2 + Math.floor(hash2(i, 1, seed) * (size - 4));
    const y = 2 + Math.floor(hash2(i, 2, seed) * (size - 4));
    const arm = hash2(i, 3, seed) < 0.5 ? '#83f5ff' : '#cdb6ff';
    px(ctx, x - 1, y, 3, 1, arm);
    px(ctx, x, y - 1, 1, 3, arm);
    px(ctx, x, y, 1, 1, '#ffffff');
  }
}

/** Peint une couche du fond d'un monde dans un canvas de `w × h` pixels d'art. */
export function paintBackdropLayer(ctx: Ctx, world: WorldId, layerId: string, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h);
  if (layerId === 'far') {
    const far = { classique: farClassique, prairie: farPrairie, canyon: farCanyon, volcan: farVolcan, glace: farGlace, ciel: farCiel, espace: farEspace }[world];
    far(ctx, w, h);
    return;
  }
  switch (`${world}/${layerId}`) {
    case 'prairie/islands':
      return islandsPrairie(ctx, w, h);
    case 'prairie/clouds':
      return cloudBand(ctx, w, h, world, 3, 6, 10, 0.08, 0.42, 34);
    case 'classique/clouds':
      return cloudBand(ctx, w, h, world, 3, 5, 9, 0.1, 0.45, 35);
    case 'canyon/clouds':
      return cloudBand(ctx, w, h, world, 3, 5, 8, 0.08, 0.42, 36);
    case 'volcan/smoke':
      return cloudBand(ctx, w, h, world, 3, 7, 12, 0.05, 0.4, 37);
    case 'glace/clouds':
      return cloudBand(ctx, w, h, world, 2, 6, 9, 0.08, 0.35, 38);
    case 'ciel/clouds':
      return cloudBand(ctx, w, h, world, 2, 10, 14, 0.25, 0.55, 39);
    case 'ciel/puffs':
      return cloudBand(ctx, w, h, world, 4, 4, 6, 0.1, 0.7, 40);
    case 'volcan/embers':
      return dots(ctx, w, 9, 91, ['#ff7a3d', '#ffc65c', '#ffe9a3'], 0.2);
    case 'glace/snow':
      return dots(ctx, w, 22, 92, ['#ffffff', '#eaf6fb'], 0.3);
    case 'espace/stars':
      return dots(ctx, w, 40, 93, ['#ffffff', '#c6fbff', '#cdb6ff', '#8f86c8'], 0.08);
    case 'espace/twinkle':
      return crossStars(ctx, w, 3, 94);
  }
}
