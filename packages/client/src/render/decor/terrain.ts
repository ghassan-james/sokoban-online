// Partie fixe des terrains spéciaux, dessinée dans le décor (sous l'ombre des murs) : lave, glace,
// sol fissuré, trous, trappes, piques, boutons, rails des portes, tapis roulants, socle des
// tourelles. Ce qui bouge (trappe ouverte, piques sorties, porte fermée, bulles, chevrons du
// tapis, tourelle) est posé par-dessus pendant la partie (render/tiles.ts).

import type { Terrain } from '@sokoban/core';
import { hash2 } from './autotile';

type Ctx = CanvasRenderingContext2D;

/** Couleur des bords « danger » : trappes et piques au rythme normal, ou en contretemps. */
export const HAZARD = { normal: '#f59f00', offbeat: '#9775fa' } as const;

export const LAVA = { base: '#ff6a1a', light: '#ffb02e', dark: '#c7350d', crust: '#7a1f0a', glow: '#ffe08a' } as const;
export const ICE = { base: '#9edcf5', light: '#dcf6ff', dark: '#76c3e6', edge: '#4f9cc4' } as const;
export const METAL = { light: '#aab3bf', base: '#7d8794', dark: '#4a515c', outline: '#23272e' } as const;

function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1, 7), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

export interface TerrainGrid {
  width: number;
  height: number;
  /** Terrain du moment (cases changées comprises). */
  at: (x: number, y: number) => Terrain;
}

/** Dessine tous les terrains spéciaux de la grille ; (pad, pad) est le coin du plateau. */
export function paintTerrain(ctx: Ctx, grid: TerrainGrid, pad: number, c: number): void {
  const a = c / 16;
  const cellsOf = (pred: (t: Terrain) => boolean): [number, number][] => {
    const out: [number, number][] = [];
    for (let y = 0; y < grid.height; y++) for (let x = 0; x < grid.width; x++) if (pred(grid.at(x, y))) out.push([x, y]);
    return out;
  };
  const same = (t: Terrain, x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < grid.width && y < grid.height && grid.at(x, y) === t;

  pool(ctx, cellsOf((t) => t === 'lava'), 'lava', pad, c, a, same);
  pool(ctx, cellsOf((t) => t === 'ice'), 'ice', pad, c, a, same);

  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const t = grid.at(x, y);
      const px = pad + x * c;
      const py = pad + y * c;
      switch (t) {
        case 'crack':
          crack(ctx, px, py, c, a, x, y);
          break;
        case 'hole':
          hole(ctx, px, py, c, a);
          break;
        case 'trap':
        case 'trapOffbeat':
          hatch(ctx, px, py, c, a, t === 'trap' ? HAZARD.normal : HAZARD.offbeat);
          break;
        case 'spikes':
        case 'spikesOffbeat':
          spikePlate(ctx, px, py, c, a, t === 'spikes' ? HAZARD.normal : HAZARD.offbeat);
          break;
        case 'button':
          button(ctx, px, py, c, a);
          break;
        case 'door':
          doorRail(ctx, px, py, c, a);
          break;
        case 'conveyorUp':
        case 'conveyorDown':
          belt(ctx, px, py, c, a, true);
          break;
        case 'conveyorLeft':
        case 'conveyorRight':
          belt(ctx, px, py, c, a, false);
          break;
        case 'turret':
          ctx.fillStyle = 'rgba(0,0,0,0.28)';
          ctx.beginPath();
          ctx.ellipse(px + c / 2, py + c * 0.78, c * 0.38, c * 0.16, 0, 0, Math.PI * 2);
          ctx.fill();
          break;
        default:
          break;
      }
    }
  }
}

/** Mare de lave ou plaque de glace : une seule forme, taches douces, bord marqué. */
function pool(
  ctx: Ctx,
  cells: [number, number][],
  kind: 'lava' | 'ice',
  pad: number,
  c: number,
  a: number,
  same: (t: Terrain, x: number, y: number) => boolean,
): void {
  if (cells.length === 0) return;
  const t: Terrain = kind;
  const col = kind === 'lava' ? LAVA : null;
  ctx.save();
  ctx.beginPath();
  for (const [x, y] of cells) ctx.rect(pad + x * c - 0.5, pad + y * c - 0.5, c + 1, c + 1);
  ctx.fillStyle = kind === 'lava' ? LAVA.base : ICE.base;
  ctx.fill();
  ctx.clip();
  for (const [x, y] of cells) {
    const px = pad + x * c;
    const py = pad + y * c;
    // Taches douces.
    for (let k = 0; k < 2; k++) {
      const cx = px + c * hash2(x, y, 300 + k);
      const cy = py + c * hash2(x, y, 310 + k);
      const r = c * (0.35 + 0.3 * hash2(x, y, 320 + k));
      const color = hash2(x, y, 330 + k) < 0.5 ? (col ? LAVA.light : ICE.light) : col ? LAVA.dark : ICE.dark;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, rgba(color, 0.7));
      g.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = g;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    if (kind === 'lava') {
      // Croûtes sombres et éclats brillants, alignés sur les pixels d'art.
      for (let k = 0; k < 3; k++) {
        const qx = px + Math.floor(hash2(x, y, 340 + k) * 13) * a;
        const qy = py + Math.floor(hash2(x, y, 350 + k) * 13) * a;
        ctx.fillStyle = LAVA.crust;
        ctx.fillRect(qx, qy, a * (2 + (k % 2)), a);
        ctx.fillStyle = rgba(LAVA.glow, 0.9);
        ctx.fillRect(qx + a, qy - a, a, a);
      }
    } else {
      // Reflets en biais.
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = a;
      for (let k = 0; k < 2; k++) {
        if (hash2(x, y, 360 + k) > 0.7) continue;
        const sx = px + c * (0.15 + 0.5 * hash2(x, y, 370 + k));
        const sy = py + c * (0.3 + 0.5 * hash2(x, y, 380 + k));
        const len = c * (0.15 + 0.15 * hash2(x, y, 390 + k));
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + len, sy - len);
        ctx.stroke();
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(px + c * hash2(x, y, 395), py + c * hash2(x, y, 396), a, a);
    }
    // Bord : ombre du sol voisin en haut, liseré sur les autres côtés.
    if (!same(t, x, y - 1)) {
      ctx.fillStyle = kind === 'lava' ? 'rgba(60,10,0,0.55)' : 'rgba(40,110,150,0.35)';
      ctx.fillRect(px, py, c, a * 2);
    }
    ctx.fillStyle = kind === 'lava' ? rgba(LAVA.dark, 0.9) : ICE.edge;
    if (!same(t, x, y + 1)) ctx.fillRect(px, py + c - a, c, a);
    if (!same(t, x - 1, y)) ctx.fillRect(px, py, a, c);
    if (!same(t, x + 1, y)) ctx.fillRect(px + c - a, py, a, c);
  }
  ctx.restore();
}

/** Sol fissuré : sol un peu assombri, fissures en zigzag depuis un point proche du centre. */
function crack(ctx: Ctx, px: number, py: number, c: number, a: number, x: number, y: number): void {
  // Dalle un peu enfoncée : liseré sombre en haut, clair en bas.
  ctx.fillStyle = 'rgba(40,30,25,0.10)';
  ctx.fillRect(px + a, py + a, c - 2 * a, a);
  ctx.fillRect(px + a, py + a, a, c - 2 * a);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(px + a, py + c - 2 * a, c - 2 * a, a);
  // Deux fissures en zigzag qui traversent la dalle, et une petite branche.
  ctx.strokeStyle = 'rgba(45,30,25,0.65)';
  ctx.lineWidth = Math.max(1, a * 0.8);
  ctx.lineJoin = 'miter';
  for (let k = 0; k < 2; k++) {
    const vertical = (k + Math.floor(hash2(x, y, 400) * 2)) % 2 === 0;
    const steps = 5;
    ctx.beginPath();
    let bx = 0;
    let by = 0;
    for (let s = 0; s <= steps; s++) {
      const t = 0.12 + (0.76 * s) / steps;
      const off = 0.5 + (hash2(x, y, 410 + k * 10 + s) - 0.5) * 0.35 + (k === 0 ? -0.08 : 0.08);
      const qx = px + c * (vertical ? off : t);
      const qy = py + c * (vertical ? t : off);
      if (s === 0) ctx.moveTo(qx, qy);
      else ctx.lineTo(qx, qy);
      if (s === 2) {
        bx = qx;
        by = qy;
      }
    }
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + c * 0.12 * (vertical ? 1 : 0.5), by + c * 0.12 * (vertical ? 0.5 : 1));
    ctx.stroke();
  }
}

/** Trou : puits sombre, paroi du fond éclairée (vue de trois quarts). */
function hole(ctx: Ctx, px: number, py: number, c: number, a: number): void {
  const x0 = px + a;
  const y0 = py + a;
  const s = c - 2 * a;
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(px, py, c, c);
  ctx.fillStyle = '#120b0a';
  ctx.fillRect(x0, y0, s, s);
  const g = ctx.createLinearGradient(0, y0, 0, y0 + s * 0.45);
  g.addColorStop(0, '#4a3a33');
  g.addColorStop(1, 'rgba(18,11,10,0)');
  ctx.fillStyle = g;
  ctx.fillRect(x0, y0, s, s * 0.45);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(x0, y0, s, a);
}

/** Trappe fermée : cadre de couleur « danger », deux battants de métal, joint au milieu. */
function hatch(ctx: Ctx, px: number, py: number, c: number, a: number, hazard: string): void {
  ctx.fillStyle = METAL.outline;
  ctx.fillRect(px + a, py + a, c - 2 * a, c - 2 * a);
  ctx.fillStyle = hazard;
  ctx.fillRect(px + 2 * a, py + 2 * a, c - 4 * a, c - 4 * a);
  // Bandes sombres en biais sur le cadre.
  ctx.fillStyle = 'rgba(30,25,20,0.75)';
  for (let k = 0; k < 4; k++) {
    ctx.fillRect(px + (3 + k * 3) * a, py + 2 * a, a * 1.4, a);
    ctx.fillRect(px + (3 + k * 3) * a, py + c - 3 * a, a * 1.4, a);
  }
  ctx.fillStyle = METAL.base;
  ctx.fillRect(px + 3 * a, py + 3 * a, c - 6 * a, c - 6 * a);
  ctx.fillStyle = METAL.light;
  ctx.fillRect(px + 3 * a, py + 3 * a, c - 6 * a, a);
  ctx.fillStyle = METAL.outline;
  ctx.fillRect(px + c / 2 - a / 2, py + 3 * a, a, c - 6 * a);
  ctx.fillStyle = METAL.dark;
  for (const fx of [0.32, 0.68]) ctx.fillRect(px + c * fx - a / 2, py + c / 2 - a / 2, a, a);
}

/** Plaque des piques : métal bordé de la couleur « danger », 3 × 3 trous. */
function spikePlate(ctx: Ctx, px: number, py: number, c: number, a: number, hazard: string): void {
  ctx.fillStyle = METAL.outline;
  ctx.fillRect(px + a, py + a, c - 2 * a, c - 2 * a);
  ctx.fillStyle = hazard;
  ctx.fillRect(px + 2 * a, py + 2 * a, c - 4 * a, c - 4 * a);
  ctx.fillStyle = METAL.base;
  ctx.fillRect(px + 3 * a, py + 3 * a, c - 6 * a, c - 6 * a);
  ctx.fillStyle = METAL.light;
  ctx.fillRect(px + 3 * a, py + 3 * a, c - 6 * a, a);
  for (const fy of SPIKE_ROWS) {
    for (const fx of SPIKE_COLS) {
      ctx.fillStyle = METAL.outline;
      ctx.fillRect(px + c * fx - a, py + c * fy - a / 2, 2 * a, a * 1.5);
    }
  }
}

/** Positions des piques sur la case (fractions), partagées avec l'image des piques sorties. */
export const SPIKE_COLS = [0.3, 0.5, 0.7] as const;
export const SPIKE_ROWS = [0.32, 0.54, 0.76] as const;

/** Bouton : socle sombre et gros bouton orange. */
function button(ctx: Ctx, px: number, py: number, c: number, a: number): void {
  const cx = px + c / 2;
  const cy = py + c / 2;
  ctx.fillStyle = METAL.outline;
  ctx.beginPath();
  ctx.ellipse(cx, cy + a, c * 0.36, c * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = METAL.dark;
  ctx.beginPath();
  ctx.ellipse(cx, cy, c * 0.33, c * 0.29, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#a8400a';
  ctx.beginPath();
  ctx.ellipse(cx, cy + a * 0.5, c * 0.23, c * 0.19, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f76707';
  ctx.beginPath();
  ctx.ellipse(cx, cy - a * 0.5, c * 0.23, c * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fillRect(cx - c * 0.12, cy - c * 0.13, a * 2, a);
}

/** Porte : rail au sol où descend la grille, et deux montants sur les côtés. */
function doorRail(ctx: Ctx, px: number, py: number, c: number, a: number): void {
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(px, py + c * 0.5 - a, c, a * 2);
  ctx.fillStyle = METAL.base;
  ctx.fillRect(px, py + c * 0.5 - a * 1.5, a * 2, a * 3);
  ctx.fillRect(px + c - a * 2, py + c * 0.5 - a * 1.5, a * 2, a * 3);
}

/** Tapis roulant : bande sombre entre deux rails (les chevrons animés sont posés au-dessus). */
function belt(ctx: Ctx, px: number, py: number, c: number, a: number, vertical: boolean): void {
  ctx.fillStyle = '#3d424d';
  ctx.fillRect(px, py, c, c);
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  for (let k = 1; k < 4; k++) {
    if (vertical) ctx.fillRect(px, py + (k * c) / 4, c, a * 0.6);
    else ctx.fillRect(px + (k * c) / 4, py, a * 0.6, c);
  }
  ctx.fillStyle = '#20232a';
  if (vertical) {
    ctx.fillRect(px, py, a * 1.5, c);
    ctx.fillRect(px + c - a * 1.5, py, a * 1.5, c);
  } else {
    ctx.fillRect(px, py, c, a * 1.5);
    ctx.fillRect(px, py + c - a * 1.5, c, a * 1.5);
  }
}
