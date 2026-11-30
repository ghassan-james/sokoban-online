// Dessin du décor d'un niveau dans un canvas 2D, une fois par taille de case : cadre arrondi,
// sol extérieur, sol de jeu continu, objectifs, ombre portée et murs en volume raccordés.
// Pas de tuiles d'images : tout est tracé d'un seul tenant, donc sans joints.
// Les détails sont posés sur une grille de « pixels d'art » (1/16 de case) pour rester
// cohérents avec les sprites en pixel art.

import type { BoxColor, LevelDef, Terrain } from '@sokoban/core';
import { BOX_COLOR_HEX } from '../icons';
import { hash2, isWallAt, outsideCells, wallShape } from './autotile';
import type { WallShape } from './autotile';
import { decorPalette } from './palettes';
import type { DecorPalette, DetailKind } from './palettes';
import { paintTerrain } from './terrain';

/** Hauteur de la face avant d'un mur, en cases. */
export const WALL_FRONT = 0.3;
/** Rayon des coins extérieurs des murs, en cases. */
const WALL_RADIUS = 0.26;
/** Pixels d'art par case (taille des détails). */
const ART = 16;

type Ctx = CanvasRenderingContext2D;

/** Taille du canvas du décor : plateau plus cadre de chaque côté. */
export function decorSize(level: LevelDef, cell: number, pad: number): { w: number; h: number } {
  return { w: Math.ceil(level.width * cell + 2 * pad), h: Math.ceil(level.height * cell + 2 * pad) };
}

/** `#rrggbb` + opacité → `rgba(...)`. */
function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1, 7), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** Ajoute au chemin courant un rectangle aux coins arrondis un à un (sens horaire). */
function addRoundRect(ctx: Ctx, x: number, y: number, w: number, h: number, tl: number, tr: number, br: number, bl: number): void {
  const H = Math.PI / 2;
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  if (tr > 0) ctx.arc(x + w - tr, y + tr, tr, -H, 0);
  ctx.lineTo(x + w, y + h - br);
  if (br > 0) ctx.arc(x + w - br, y + h - br, br, 0, H);
  ctx.lineTo(x + bl, y + h);
  if (bl > 0) ctx.arc(x + bl, y + h - bl, bl, H, 2 * H);
  ctx.lineTo(x, y + tl);
  if (tl > 0) ctx.arc(x + tl, y + tl, tl, 2 * H, 3 * H);
  ctx.closePath();
}

interface WallCell {
  cx: number;
  cy: number;
  x: number;
  y: number;
  shape: WallShape;
}

/**
 * Dessine le décor. `cells` : cases dont le terrain a changé pendant la partie
 * (`GameState.cells` : lave bouchée, fissure devenue trou…).
 */
export function paintDecor(
  ctx: Ctx,
  level: LevelDef,
  cell: number,
  pad: number,
  cells: Readonly<Record<number, Terrain>> = {},
): void {
  const pal = decorPalette(level.world);
  const { w: W, h: H } = decorSize(level, cell, pad);
  const c = cell;
  const a = c / ART;
  const outside = outsideCells(level);
  const walls: WallCell[] = [];
  for (let cy = 0; cy < level.height; cy++) {
    for (let cx = 0; cx < level.width; cx++) {
      if (isWallAt(level, cx, cy)) walls.push({ cx, cy, x: pad + cx * c, y: pad + cy * c, shape: wallShape(level, cx, cy) });
    }
  }
  const isFloor = (cx: number, cy: number): boolean => {
    if (cx < 0 || cy < 0 || cx >= level.width || cy >= level.height) return false;
    const i = cy * level.width + cx;
    return level.terrain[i] !== 'wall' && !outside[i]!;
  };

  ctx.save();
  ctx.clearRect(0, 0, W, H);

  // 1. Panneau du cadre : sol extérieur arrondi, d'un seul tenant.
  const radius = Math.min(pad, c) * 0.6;
  ctx.beginPath();
  addRoundRect(ctx, 0, 0, W, H, radius, radius, radius, radius);
  ctx.fillStyle = pal.ground.base;
  ctx.fill();
  ctx.save();
  ctx.clip();
  const reach = Math.ceil(pad / c) + 1;
  for (let j = -reach; j < level.height + reach; j++) {
    for (let i = -reach; i < level.width + reach; i++) {
      if (isFloor(i, j) || isWallAt(level, i, j)) continue;
      blotch(ctx, pad, c, i, j, pal.ground.light, pal.ground.dark, 1);
      for (let k = 0; k < 2; k++) {
        if (hash2(i, j, 20 + k) > 0.55) continue;
        const px = pad + (i + hash2(i, j, 30 + k)) * c;
        const py = pad + (j + hash2(i, j, 40 + k)) * c;
        detail(ctx, pal, pal.detail, px, py, a, hash2(i, j, 50 + k));
      }
    }
  }
  ctx.restore();

  // 2. Sol de jeu : une seule forme pleine, puis taches douces et petits grains.
  ctx.beginPath();
  for (let cy = 0; cy < level.height; cy++) {
    for (let cx = 0; cx < level.width; cx++) {
      if (isFloor(cx, cy)) ctx.rect(pad + cx * c - 0.5, pad + cy * c - 0.5, c + 1, c + 1);
    }
  }
  ctx.fillStyle = pal.floor.base;
  ctx.fill();
  ctx.save();
  ctx.clip();
  for (let cy = 0; cy < level.height; cy++) {
    for (let cx = 0; cx < level.width; cx++) {
      if (!isFloor(cx, cy)) continue;
      blotch(ctx, pad, c, cx, cy, pal.floor.light, pal.floor.dark, 0.8);
      for (let k = 0; k < 3; k++) {
        if (hash2(cx, cy, 60 + k) > 0.6) continue;
        const px = pad + (cx + hash2(cx, cy, 70 + k)) * c;
        const py = pad + (cy + hash2(cx, cy, 80 + k)) * c;
        ctx.fillStyle = rgba(pal.floor.speck, 0.55);
        const s = hash2(cx, cy, 90 + k) < 0.3 ? 2 : 1;
        ctx.fillRect(px, py, a * s, a);
      }
    }
  }
  ctx.restore();

  // 3. Objectifs et terrains spéciaux (sous l'ombre des murs).
  for (let cy = 0; cy < level.height; cy++) {
    for (let cx = 0; cx < level.width; cx++) {
      const i = cy * level.width + cx;
      if (level.terrain[i] === 'goal') goal(ctx, pal, pad + (cx + 0.5) * c, pad + (cy + 0.5) * c, c, level.goalColors[i]);
    }
  }
  paintTerrain(
    ctx,
    { width: level.width, height: level.height, at: (x, y) => cells[y * level.width + x] ?? level.terrain[y * level.width + x]! },
    pad,
    c,
  );

  if (walls.length > 0) paintWalls(ctx, pal, walls, c, a);

  // 5. Bordure du cadre, arrondie et continue.
  if (pad >= 3) {
    const band = Math.max(2, Math.min(pad * 0.24, c * 0.32));
    const ring = (inset: number, width: number, color: string): void => {
      const r = Math.max(0, radius - inset);
      ctx.beginPath();
      addRoundRect(ctx, inset, inset, W - 2 * inset, H - 2 * inset, r, r, r, r);
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke();
    };
    ring(band + band * 0.35, band * 0.7, rgba('#000000', 0.12)); // ombre intérieure douce
    ring(band / 2, band, pal.rim.base);
    ring(band * 0.3, Math.max(1, band * 0.22), rgba(pal.rim.light, 0.7)); // liseré clair
    ring(Math.max(0.75, band * 0.09), Math.max(1.5, band * 0.18), pal.rim.dark); // contour
    ring(band, Math.max(1, band * 0.14), rgba(pal.rim.dark, 0.6));
  }
  ctx.restore();
}

/** Tache douce (variation de teinte à grande échelle), décalée pour ne pas suivre la grille. */
function blotch(
  ctx: Ctx,
  pad: number,
  c: number,
  i: number,
  j: number,
  light: string,
  dark: string,
  strength: number,
  ox = pad,
  oy = pad,
): void {
  const r = hash2(i, j, 1);
  if (r > 0.7) return;
  const px = ox + (i + hash2(i, j, 2)) * c;
  const py = oy + (j + hash2(i, j, 3)) * c;
  const rad = c * (0.55 + 0.6 * hash2(i, j, 4));
  const color = r < 0.35 ? light : dark;
  const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
  g.addColorStop(0, rgba(color, 0.55 * strength));
  g.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
}

/** Petit détail du sol extérieur, centré en (x, y). */
function detail(ctx: Ctx, pal: DecorPalette, kind: DetailKind, x: number, y: number, a: number, r: number): void {
  const g = pal.ground;
  switch (kind) {
    case 'pebbles':
      if (r < 0.25) {
        tuft(ctx, x, y, a, g.detailAlt);
        return;
      }
      ctx.fillStyle = g.dark;
      ctx.beginPath();
      ctx.ellipse(x, y + a * 0.5, a * (1 + r), a * 0.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = g.detail;
      ctx.beginPath();
      ctx.ellipse(x, y, a * (1 + r), a * 0.75, 0, 0, Math.PI * 2);
      ctx.fill();
      return;
    case 'grass':
      if (r < 0.18) {
        ctx.fillStyle = g.detailAlt;
        ctx.fillRect(x - a, y - a, a, a);
        ctx.fillRect(x, y - 2 * a, a, a);
        ctx.fillRect(x + a, y - a, a, a);
        ctx.fillRect(x, y, a, a);
        ctx.fillStyle = '#f2b84b';
        ctx.fillRect(x, y - a, a, a);
        return;
      }
      tuft(ctx, x, y, a, g.detail);
      return;
    case 'rocks':
      ctx.fillStyle = g.dark;
      ctx.fillRect(x - a * 1.5, y - a * 0.5, a * 3.5, a * 2);
      ctx.fillStyle = r < 0.5 ? g.detail : g.detailAlt;
      ctx.fillRect(x - a * 1.5, y - a, a * 3, a * 2);
      ctx.fillStyle = rgba('#ffffff', 0.25);
      ctx.fillRect(x - a * 1.5, y - a, a * 2, a * 0.7);
      return;
    case 'embers': {
      const col = r < 0.4 ? g.detailAlt : g.detail;
      ctx.fillStyle = rgba(col, 0.18);
      ctx.beginPath();
      ctx.arc(x, y, a * 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = col;
      ctx.fillRect(x - a / 2, y - a / 2, a, a);
      if (r > 0.7) ctx.fillRect(x + a, y + a / 2, a, a);
      return;
    }
    case 'crystals': {
      const h = a * (2 + r * 2);
      ctx.fillStyle = g.dark;
      diamond(ctx, x + a * 0.4, y + a * 0.4, a * 0.9, h);
      ctx.fillStyle = g.detailAlt;
      diamond(ctx, x, y, a * 0.9, h);
      ctx.fillStyle = g.detail;
      ctx.fillRect(x - a * 0.4, y - h * 0.3, a * 0.4, h * 0.4);
      return;
    }
    case 'clouds':
      ctx.fillStyle = rgba(r < 0.2 ? g.detailAlt : g.detail, 0.6);
      ctx.beginPath();
      ctx.arc(x - a * 1.6, y, a * 1.4, 0, Math.PI * 2);
      ctx.arc(x, y - a * 0.6, a * 2, 0, Math.PI * 2);
      ctx.arc(x + a * 1.7, y, a * 1.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(x - a * 1.6, y, a * 3.3, a * 1.4);
      return;
    case 'stars':
      if (r < 0.7) {
        ctx.fillStyle = rgba(g.detail, 0.35 + r * 0.8);
        ctx.fillRect(x, y, a * 0.8, a * 0.8);
      } else {
        ctx.fillStyle = g.detailAlt;
        ctx.fillRect(x - a, y - a * 0.3, a * 2.6, a * 0.6);
        ctx.fillRect(x, y - a * 1.3, a * 0.6, a * 2.6);
      }
      return;
  }
}

function tuft(ctx: Ctx, x: number, y: number, a: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(x - a * 1.2, y - a * 2, a * 0.8, a * 2);
  ctx.fillRect(x - a * 0.2, y - a * 3, a * 0.8, a * 3);
  ctx.fillRect(x + a * 0.8, y - a * 1.6, a * 0.8, a * 1.6);
}

function diamond(ctx: Ctx, x: number, y: number, hw: number, h: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y - h / 2);
  ctx.lineTo(x + hw, y);
  ctx.lineTo(x, y + h / 2);
  ctx.lineTo(x - hw, y);
  ctx.closePath();
  ctx.fill();
}

/**
 * Objectif : halo doux, anneau cerné et losange au centre (lisible sur tous les sols).
 * Objectif de couleur : aux couleurs de sa caisse, losange plus grand.
 */
function goal(ctx: Ctx, pal: DecorPalette, x: number, y: number, c: number, color?: BoxColor): void {
  const tint = color ? BOX_COLOR_HEX[color] : null;
  const look = tint ? { main: tint.main, outline: tint.dark, glow: tint.light } : pal.goal;
  const g = ctx.createRadialGradient(x, y, 0, x, y, c * 0.48);
  g.addColorStop(0, rgba(look.glow, 0.55));
  g.addColorStop(1, rgba(look.glow, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x - c / 2, y - c / 2, c, c);
  const ring = (width: number, color: string): void => {
    ctx.beginPath();
    ctx.arc(x, y, c * 0.27, 0, Math.PI * 2);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  };
  ring(c * 0.14, look.outline);
  ring(c * 0.075, look.main);
  const d = c * (tint ? 0.16 : 0.11);
  ctx.beginPath();
  ctx.moveTo(x, y - d);
  ctx.lineTo(x + d, y);
  ctx.lineTo(x, y + d);
  ctx.lineTo(x - d, y);
  ctx.closePath();
  ctx.lineWidth = c * 0.04;
  ctx.strokeStyle = look.outline;
  ctx.fillStyle = look.main;
  ctx.fill();
  ctx.stroke();
}

/**
 * Silhouette d'un mur : la case, élargie de `grow` sur ses côtés ouverts et d'un demi-pixel
 * vers ses voisins murs (pas de fente entre deux murs), coins extérieurs arrondis.
 * `top` : seulement le dessus (la face avant est retirée en bas).
 */
function addWallPath(ctx: Ctx, w: WallCell, c: number, grow: number, top: boolean): void {
  const s = w.shape;
  const o = s.open;
  const r = WALL_RADIUS * c;
  const seam = 0.5;
  const left = w.x - (o.left ? grow : seam);
  const right = w.x + c + (o.right ? grow : seam);
  const up = w.y - (o.top ? grow : seam);
  const front = top && s.front;
  const down = front ? w.y + c * (1 - WALL_FRONT) : w.y + c + (o.bottom ? grow : seam);
  const rad = (q: string): number => (q === 'round' ? r + grow : 0);
  addRoundRect(
    ctx,
    left,
    up,
    right - left,
    down - up,
    rad(s.tl),
    rad(s.tr),
    front && o.right ? r : rad(s.br),
    front && o.left ? r : rad(s.bl),
  );
}

function paintWalls(ctx: Ctx, pal: DecorPalette, walls: WallCell[], c: number, a: number): void {
  const p = pal.wall;
  const outline = Math.max(1, a * 1.1);
  const silhouette = (grow: number, top: boolean): void => {
    ctx.beginPath();
    for (const w of walls) addWallPath(ctx, w, c, grow, top);
  };

  // 4a. Ombre portée douce (lumière en haut à gauche) et contour sombre, en une passe.
  ctx.save();
  ctx.shadowColor = `rgba(${pal.shadow.rgb},${pal.shadow.alpha})`;
  ctx.shadowBlur = c * 0.18;
  ctx.shadowOffsetX = c * 0.06;
  ctx.shadowOffsetY = c * 0.17;
  silhouette(outline, false);
  ctx.fillStyle = p.outline;
  ctx.fill();
  ctx.restore();

  // 4b. Faces avant (volume) : couleur, motif, bas plus sombre.
  silhouette(0, false);
  ctx.fillStyle = p.side;
  ctx.fill();
  ctx.save();
  ctx.clip();
  const fh = c * WALL_FRONT;
  for (const w of walls) {
    if (!w.shape.front) continue;
    const fy = w.y + c - fh;
    frontPattern(ctx, pal, w, fy, fh, c, a);
    ctx.fillStyle = p.sideDark;
    ctx.fillRect(w.x - 1, fy + fh * 0.72, c + 2, fh * 0.28 + 1);
    ctx.fillStyle = rgba('#000000', 0.18); // ombre sous le rebord
    ctx.fillRect(w.x - 1, fy, c + 2, a);
  }
  ctx.restore();

  // 4c. Dessus des murs, plus clair, avec liserés de lumière et petits grains.
  silhouette(0, true);
  ctx.fillStyle = p.top;
  ctx.fill();
  ctx.save();
  ctx.clip();
  const band = c * 0.1;
  for (const w of walls) blotch(ctx, 0, c, w.cx, w.cy, p.topLight, p.topDark, 0.7, w.x - w.cx * c, w.y - w.cy * c);
  for (const w of walls) {
    const o = w.shape.open;
    const topH = w.shape.front ? c * (1 - WALL_FRONT) : c + 1;
    if (o.top) {
      ctx.fillStyle = p.topLight;
      ctx.fillRect(w.x - 1, w.y - 1, c + 2, band + 1);
    }
    if (o.left) {
      ctx.fillStyle = rgba(p.topLight, 0.7);
      ctx.fillRect(w.x - 1, w.y - 1, band * 0.7 + 1, topH + 1);
    }
    if (o.right) {
      ctx.fillStyle = p.topDark;
      ctx.fillRect(w.x + c - band * 0.7, w.y - 1, band * 0.7 + 1, topH + 1);
    }
    if (w.shape.front) {
      ctx.fillStyle = p.topDark;
      ctx.fillRect(w.x - 1, w.y + topH - band * 0.8, c + 2, band * 0.8);
    }
    for (let k = 0; k < 3; k++) {
      const hx = hash2(w.cx, w.cy, 100 + k);
      const hy = hash2(w.cx, w.cy, 110 + k);
      const px = w.x + c * (0.15 + 0.7 * hx);
      const py = w.y + topH * (0.2 + 0.6 * hy);
      ctx.fillStyle = rgba(k === 0 ? p.topLight : p.topDark, 0.8);
      ctx.fillRect(px, py, a * (k === 2 ? 2 : 1), a);
    }
  }
  ctx.restore();

  // 4d. Rebord (herbe, neige) qui déborde un peu sur la face avant.
  if (pal.lip) {
    ctx.fillStyle = pal.lip;
    for (const w of walls) {
      if (!w.shape.front) continue;
      const ly = w.y + c * (1 - WALL_FRONT);
      const o = w.shape.open;
      const from = o.left ? 0.22 : 0;
      const to = o.right ? 0.78 : 1;
      for (let k = 0; k < 4; k++) {
        const t = from + ((k + hash2(w.cx, w.cy, 120 + k)) / 4) * (to - from);
        const len = a * (1 + 2 * hash2(w.cx, w.cy, 130 + k));
        ctx.fillRect(w.x + t * c - a / 2, ly - a, a, len + a);
      }
    }
  }
}

/** Motif de la face avant selon le monde ; les joints suivent la position, pas la case. */
function frontPattern(ctx: Ctx, pal: DecorPalette, w: WallCell, fy: number, fh: number, c: number, a: number): void {
  const m = pal.wall.mortar;
  const line = Math.max(1, a * 0.7);
  switch (pal.front) {
    case 'bricks': {
      ctx.fillStyle = m;
      ctx.fillRect(w.x - 1, fy + fh * 0.45, c + 2, line);
      for (const t of [0, 0.5]) ctx.fillRect(w.x + t * c, fy + a, line, fh * 0.45 - a);
      for (const t of [0.25, 0.75]) ctx.fillRect(w.x + t * c, fy + fh * 0.45, line, fh * 0.3);
      return;
    }
    case 'dirt':
      ctx.fillStyle = m;
      for (let k = 0; k < 4; k++) {
        const px = w.x + c * hash2(w.cx, w.cy, 140 + k);
        const py = fy + fh * (0.25 + 0.4 * hash2(w.cx, w.cy, 150 + k));
        ctx.fillRect(px, py, a * (1 + Math.round(hash2(w.cx, w.cy, 160 + k))), a);
      }
      return;
    case 'strata':
      ctx.fillStyle = m;
      ctx.fillRect(w.x - 1, fy + fh * 0.3, c + 2, line * 1.4);
      ctx.fillRect(w.x - 1, fy + fh * 0.58, c + 2, line);
      return;
    case 'cracks': {
      ctx.strokeStyle = m;
      ctx.lineWidth = line;
      // Fissure de lave qui court le long du mur (raccordée d'une case à l'autre au milieu).
      const mid = fy + fh * 0.45;
      const jag = (k: number): number => mid + (hash2(w.cx * 4 + k, w.cy, 170) - 0.5) * fh * 0.5;
      ctx.fillStyle = rgba(m, 0.22);
      ctx.fillRect(w.x - 1, mid - fh * 0.3, c + 2, fh * 0.6);
      ctx.beginPath();
      ctx.moveTo(w.x - 1, mid);
      for (let k = 1; k < 4; k++) ctx.lineTo(w.x + (k / 4) * c, jag(k));
      ctx.lineTo(w.x + c + 1, mid);
      ctx.stroke();
      return;
    }
    case 'ice':
      ctx.fillStyle = rgba(m, 0.8);
      for (const t of [0.2, 0.62]) {
        const px = w.x + c * (t + 0.15 * hash2(w.cx, w.cy, 180));
        ctx.fillRect(px, fy + fh * 0.2, a, fh * 0.45);
      }
      return;
    case 'puffs':
      ctx.fillStyle = m;
      ctx.beginPath();
      for (let k = 0; k < 3; k++) {
        const px = w.x + c * (k / 3 + 0.17);
        ctx.moveTo(px + fh * 0.28, fy + fh * 0.45);
        ctx.arc(px, fy + fh * 0.45, fh * 0.28, 0, Math.PI * 2);
      }
      ctx.fill();
      return;
    case 'panels':
      ctx.fillStyle = pal.wall.sideDark;
      ctx.fillRect(w.x - 1, fy + fh * 0.5, c + 2, line);
      ctx.fillStyle = m;
      for (const t of [0.25, 0.75]) ctx.fillRect(w.x + c * t - a / 2, fy + fh * 0.25, a, a);
      return;
  }
}
