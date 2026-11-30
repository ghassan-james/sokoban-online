// Logique pure du décor : forme des murs selon leurs 8 voisins, cases hors du plateau,
// hasard déterministe pour les détails. Aucun dessin ici (testable sans navigateur).

import type { LevelDef } from '@sokoban/core';

/**
 * Forme d'un quart de mur (coin de la case), selon le voisin vertical, le voisin horizontal
 * et le voisin en diagonale de ce coin :
 * - `round` : les deux côtés sont ouverts → coin extérieur arrondi ;
 * - `edgeV` : seul le côté vertical (dessus ou dessous) est ouvert → bord droit horizontal ;
 * - `edgeH` : seul le côté horizontal (gauche ou droite) est ouvert → bord droit vertical ;
 * - `inner` : les deux côtés sont des murs mais pas la diagonale → coin rentrant ;
 * - `solid` : mur tout autour → plein, sans bord.
 */
export type Quadrant = 'round' | 'edgeV' | 'edgeH' | 'inner' | 'solid';

export interface WallShape {
  tl: Quadrant;
  tr: Quadrant;
  bl: Quadrant;
  br: Quadrant;
  /** Le dessous est ouvert : le mur montre sa face avant (volume, vue de trois quarts). */
  front: boolean;
  /** Côtés ouverts (pas de mur voisin), pour les liserés de lumière. */
  open: { top: boolean; bottom: boolean; left: boolean; right: boolean };
}

/** Vrai si (x, y) est un mur ; hors de la grille compte comme ouvert. */
export function isWallAt(level: LevelDef, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < level.width && y < level.height && level.terrain[y * level.width + x] === 'wall';
}

function quadrant(vertical: boolean, horizontal: boolean, diagonal: boolean): Quadrant {
  if (!vertical && !horizontal) return 'round';
  if (!vertical) return 'edgeV';
  if (!horizontal) return 'edgeH';
  return diagonal ? 'solid' : 'inner';
}

/** Forme d'un mur selon ses 8 voisins : deux murs voisins se raccordent sans bord entre eux. */
export function wallShape(level: LevelDef, x: number, y: number): WallShape {
  const w = (dx: number, dy: number): boolean => isWallAt(level, x + dx, y + dy);
  const n = w(0, -1);
  const s = w(0, 1);
  const west = w(-1, 0);
  const east = w(1, 0);
  return {
    tl: quadrant(n, west, w(-1, -1)),
    tr: quadrant(n, east, w(1, -1)),
    bl: quadrant(s, west, w(-1, 1)),
    br: quadrant(s, east, w(1, 1)),
    front: !s,
    open: { top: !n, bottom: !s, left: !west, right: !east },
  };
}

/**
 * Cases hors du plateau (sol extérieur au lieu du sol de jeu) : zones de cases non murées,
 * reliées entre elles, qui touchent le bord de la grille et ne contiennent ni objectif,
 * ni caisse, ni joueur. Les autres cases non murées sont du sol de jeu.
 */
export function outsideCells(level: LevelDef): boolean[] {
  const { width, height } = level;
  const occupied = new Set<number>();
  for (const b of level.boxes) occupied.add(b.y * width + b.x);
  for (const p of level.starts) occupied.add(p.y * width + p.x);
  const out = new Array<boolean>(width * height).fill(false);
  const seen = new Array<boolean>(width * height).fill(false);
  for (let start = 0; start < width * height; start++) {
    if (seen[start] || level.terrain[start] === 'wall') continue;
    // Parcours de la zone (4 voisins).
    const zone: number[] = [];
    const stack = [start];
    seen[start] = true;
    let touchesEdge = false;
    let playable = false;
    while (stack.length > 0) {
      const i = stack.pop()!;
      zone.push(i);
      const x = i % width;
      const y = (i - x) / width;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) touchesEdge = true;
      if (level.terrain[i] === 'goal' || occupied.has(i)) playable = true;
      for (const [nx, ny] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ] as const) {
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const j = ny * width + nx;
        if (seen[j] || level.terrain[j] === 'wall') continue;
        seen[j] = true;
        stack.push(j);
      }
    }
    if (touchesEdge && !playable) for (const i of zone) out[i] = true;
  }
  return out;
}

/** Hasard déterministe dans [0, 1) pour la position entière (x, y) et une graine. */
export function hash2(x: number, y: number, seed = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
