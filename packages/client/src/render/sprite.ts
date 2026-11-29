// Mesures de sprites, sans Phaser : partie visible d'une image et taille d'affichage.

/**
 * Nom du cadre « partie visible » d'une texture de joueur. BoardView le crée en mesurant les
 * anciennes images ; les avatars dessinés par le code le fournissent déjà (image entière).
 */
export const VISIBLE_FRAME = '__visible';

/** Rectangle en pixels. */
export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Plus petit rectangle contenant les pixels visibles (alpha > seuil) d'une image RGBA de
 * `width` × `height`. Image entièrement transparente : l'image entière.
 */
export function alphaBounds(rgba: ArrayLike<number>, width: number, height: number, threshold = 8): Bounds {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if ((rgba[(y * width + x) * 4 + 3] ?? 0) <= threshold) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return { x: 0, y: 0, w: width, h: height };
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/** Taille d'affichage d'une image `w` × `h` tenant dans `boxW` × `boxH` sans être déformée. */
export function fitInBox(w: number, h: number, boxW: number, boxH: number): { w: number; h: number } {
  if (w <= 0 || h <= 0) return { w: boxW, h: boxH };
  const s = Math.min(boxW / w, boxH / h);
  return { w: w * s, h: h * s };
}
