// Calcul de la taille des cases et de la position du plateau (sans Phaser).
// Reprend compute_tile_size de l'ancien main.py : on cherche la plus grande
// case telle que le plateau ET son cadre décoratif tiennent dans la zone de jeu.

export interface BoardLayout {
  /** Côté d'une case, en pixels. */
  tile: number;
  /** Coin haut-gauche du plateau (hors cadre). */
  x: number;
  y: number;
  /** Épaisseur du cadre décoratif autour du plateau. */
  framePad: number;
}

const MAX_TILE = 132;
const MIN_TILE = 20;
/** Plancher absolu pour les très grands niveaux sur petit écran. */
const FLOOR_TILE = 12;
/** Marge de sécurité autour du cadre (mode normal). */
const SAFETY = 10;
/** Cadre minimal conservé en mode compact. */
const MIN_COMPACT_PAD = 6;

/** Cadre normal : proportionnel à la case, entre 58 et 104 px. */
export function framePadFor(tile: number): number {
  return Math.max(58, Math.min(104, Math.round(tile * 0.92)));
}

export function computeBoardLayout(
  viewW: number,
  viewH: number,
  cols: number,
  rows: number,
  hudH: number,
): BoardLayout {
  const areaH = Math.max(0, viewH - hudH);
  const place = (tile: number, framePad: number): BoardLayout => ({
    tile,
    framePad,
    x: Math.round((viewW - cols * tile) / 2),
    y: hudH + Math.round((areaH - rows * tile) / 2),
  });
  if (cols <= 0 || rows <= 0) return place(64, framePadFor(64));

  // 1. Mode normal (identique à main.py) : cadre de 58 à 104 px et marge de sécurité.
  const availW = viewW - SAFETY * 2;
  const availH = areaH - SAFETY * 2;
  for (let tile = MAX_TILE; tile >= MIN_TILE; tile--) {
    const pad = framePadFor(tile);
    if (cols * tile + pad * 2 <= availW && rows * tile + pad * 2 <= availH) return place(tile, pad);
  }

  // 2. Mode compact (petits écrans, grands niveaux) : la case descend jusqu'à 12 px
  //    et le cadre s'amincit pour que tout reste visible. Sans la réduction du cadre,
  //    un niveau de 30 colonnes ne tiendrait pas sur un téléphone de 375 px.
  const slackPad = (tile: number): number =>
    Math.floor(Math.min(viewW - cols * tile, areaH - rows * tile) / 2);
  for (let tile = MIN_TILE - 1; tile >= FLOOR_TILE; tile--) {
    const slack = slackPad(tile);
    if (slack >= MIN_COMPACT_PAD) return place(tile, Math.min(framePadFor(tile), slack));
  }
  // Niveau trop grand même à 12 px : on garde 12 px (le plateau déborde).
  return place(FLOOR_TILE, Math.max(0, Math.min(framePadFor(FLOOR_TILE), slackPad(FLOOR_TILE))));
}
