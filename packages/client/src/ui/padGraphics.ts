// Dessin des commandes de déplacement tactiles : croix à 8 flèches et joystick.
// Partagé par le jeu (input.ts) et l'écran « Placer les commandes » (ControlsEditor).

import type * as Phaser from 'phaser';
import type { Dir } from '@sokoban/core';

const CELLS: { col: number; row: number; dir: Dir }[] = [
  { col: -1, row: -1, dir: 'upLeft' },
  { col: 0, row: -1, dir: 'up' },
  { col: 1, row: -1, dir: 'upRight' },
  { col: -1, row: 0, dir: 'left' },
  { col: 1, row: 0, dir: 'right' },
  { col: -1, row: 1, dir: 'downLeft' },
  { col: 0, row: 1, dir: 'down' },
  { col: 1, row: 1, dir: 'downRight' },
];

/** Croix 3 × 3 de côté `side`, centrée sur l'origin du Graphics ; `active` : flèche enfoncée. */
export function drawArrowPad(g: Phaser.GameObjects.Graphics, side: number, active: Dir | null): void {
  g.clear();
  const cs = side / 3;
  for (const { col, row, dir } of CELLS) {
    const diag = col !== 0 && row !== 0;
    const size = diag ? cs * 0.8 : cs - Math.max(3, cs * 0.08);
    const cx = col * cs;
    const cy = row * cs;
    const on = dir === active;
    const r = size * 0.24;
    // Fond sombre : la croix reste lisible sur un ciel clair comme sur l'espace.
    g.fillStyle(on ? 0xffd15c : 0x06101c, on ? 0.75 : diag ? 0.4 : 0.55);
    g.fillRoundedRect(cx - size / 2, cy - size / 2, size, size, r);
    g.lineStyle(2, 0xffffff, on ? 0.9 : 0.5);
    g.strokeRoundedRect(cx - size / 2, cy - size / 2, size, size, r);
    // Flèche : triangle tourné vers la direction de la case.
    const len = Math.hypot(col, row);
    const ux = col / len;
    const uy = row / len;
    const a = size * 0.3;
    const bx = cx - ux * a * 0.55;
    const by = cy - uy * a * 0.55;
    g.fillStyle(on ? 0x06101c : 0xffffff, on ? 0.9 : 0.8);
    const w = a * (diag ? 0.6 : 0.75);
    g.fillTriangle(cx + ux * a, cy + uy * a, bx - uy * w, by + ux * w, bx + uy * w, by - ux * w);
    if (diag) {
      // Petite tige : sans elle, une flèche en biais se lit mal à petite taille.
      g.lineStyle(Math.max(2, a * 0.32), on ? 0x06101c : 0xffffff, on ? 0.9 : 0.8);
      g.lineBetween(bx, by, cx - ux * a * 1.1, cy - uy * a * 1.1);
    }
  }
  g.fillStyle(0x06101c, 0.3);
  g.fillCircle(0, 0, cs * 0.28);
}

/** Joystick au repos (disque et boule) pour l'écran de placement. */
export function drawJoystick(g: Phaser.GameObjects.Graphics, side: number): void {
  g.clear();
  const radius = side / 2 - 4;
  g.fillStyle(0x06101c, 0.35);
  g.fillCircle(0, 0, radius);
  g.lineStyle(2, 0xffffff, 0.5);
  g.strokeCircle(0, 0, radius);
  g.fillStyle(0xffffff, 0.4);
  g.fillCircle(0, 0, side / 6 - 2);
  g.lineStyle(2, 0xffffff, 0.7);
  g.strokeCircle(0, 0, side / 6 - 2);
}

/**
 * Loupe du bouton « Vue » (diamètre `d`, centrée sur l'origine). `zoomOut` : signe « − » (la vue
 * est proche, le bouton montre tout le niveau) ; sinon « + » (retour à la vue proche).
 */
export function drawLoupe(g: Phaser.GameObjects.Graphics, d: number, zoomOut: boolean): void {
  g.clear();
  const r = d * 0.2;
  const cx = -d * 0.06;
  const cy = -d * 0.06;
  const w = Math.max(2, d * 0.06);
  g.lineStyle(w * 1.6, 0xffffff, 0.95);
  const k = Math.SQRT1_2;
  g.lineBetween(cx + r * k, cy + r * k, cx + r * k + d * 0.17, cy + r * k + d * 0.17);
  g.lineStyle(w, 0xffffff, 0.95);
  g.strokeCircle(cx, cy, r);
  const s = r * 0.55;
  g.lineBetween(cx - s, cy, cx + s, cy);
  if (!zoomOut) g.lineBetween(cx, cy - s, cx, cy + s);
}
