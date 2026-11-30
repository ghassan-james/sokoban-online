// Vue du plateau sur écran tactile (sans Phaser) : taille des cases, zoom, et caméra qui suit le
// joueur local. Le plateau prend toute la place sous la barre du haut, les commandes sont posées
// dessus ; la caméra garde le perso dans la zone libre de commandes (touchControls.freeArea).
//
// Repère : le plateau est placé en coordonnées « monde » ; à défilement nul, monde = écran. La
// caméra défile de (scrollX, scrollY) : un point du monde (x, y) s'affiche en (x − scrollX, y − scrollY).

import { computeBoardLayout, type BoardLayout } from './layout';
import type { Rect } from './touchControls';

/** Case de la vue proche : environ 8,5 cases sur le petit côté de l'écran, entre 40 et 48 px. */
export const CLOSE_TILE_MIN = 40;
export const CLOSE_TILE_MAX = 48;
const CLOSE_TILES_ACROSS = 8.5;
/** Le zoom n'est proposé que si le niveau entier aurait des cases plus petites que ça (part de la case proche). */
export const ZOOM_IF_BELOW = 0.75;
/** Marge autour du plateau (cadre) quand la place manque : une fraction de la case. */
const COMPACT_PAD = 0.6;
const MIN_PAD = 6;
const MAX_PAD = 58;
/** Petite marge entre le cadre et le bord de la zone. */
const SAFETY = 4;
/** Vue proche : zone morte au centre de la zone libre (part de sa largeur et de sa hauteur laissée de chaque côté). */
const DEAD_ZONE_SIDE = 0.3;
/** Temps de réponse de la caméra (ms) : elle rattrape 63 % de l'écart en ce temps. */
export const CAMERA_TAU_MS = 110;

export interface TouchBoardView extends BoardLayout {
  /** Vue proche : le niveau dépasse de l'écran et la caméra le parcourt. */
  zoomed: boolean;
  /** Le niveau entier aurait de petites cases : le bouton « Vue » sert à quelque chose. */
  canZoom: boolean;
}

export interface Scroll {
  x: number;
  y: number;
}

export interface ScrollBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** Case de la vue proche pour cet écran. */
export function closeTile(viewW: number, viewH: number): number {
  return Math.max(CLOSE_TILE_MIN, Math.min(CLOSE_TILE_MAX, Math.round(Math.min(viewW, viewH) / CLOSE_TILES_ACROSS)));
}

function compactPad(tile: number): number {
  return Math.max(MIN_PAD, Math.min(MAX_PAD, Math.round(tile * COMPACT_PAD)));
}

/**
 * Plus grande case pour que tout le niveau tienne dans `area`. Avec le cadre habituel si les cases
 * sont alors assez grandes (grand écran : même rendu qu'avant), sinon avec un cadre aminci.
 */
export function fitTile(area: Rect, cols: number, rows: number, good: number): { tile: number; framePad: number } {
  const normal = computeBoardLayout(area.w, area.h, cols, rows, 0);
  if (normal.tile >= good) return { tile: normal.tile, framePad: normal.framePad };
  for (let tile = Math.max(normal.tile, good); tile >= 8; tile--) {
    const pad = compactPad(tile);
    if (cols * tile + 2 * (pad + SAFETY) <= area.w && rows * tile + 2 * (pad + SAFETY) <= area.h) return { tile, framePad: pad };
  }
  return { tile: 8, framePad: MIN_PAD };
}

/**
 * Place du plateau sur écran tactile. Vue proche (`whole` faux) : si le niveau entier aurait des
 * cases trop petites, cases de la vue proche et plateau plus grand que l'écran. Sinon (ou vue
 * entière demandée) : le niveau entier, centré dans la zone.
 */
export function touchBoardView(area: Rect, cols: number, rows: number, viewW: number, viewH: number, whole: boolean): TouchBoardView {
  const close = closeTile(viewW, viewH);
  const fit = fitTile(area, cols, rows, close);
  const canZoom = fit.tile < close * ZOOM_IF_BELOW;
  if (canZoom && !whole) {
    const framePad = compactPad(close);
    return { tile: close, framePad, x: area.x + framePad, y: area.y + framePad, zoomed: true, canZoom };
  }
  return {
    tile: fit.tile,
    framePad: fit.framePad,
    x: Math.round(area.x + (area.w - cols * fit.tile) / 2),
    y: Math.round(area.y + (area.h - rows * fit.tile) / 2),
    zoomed: false,
    canZoom,
  };
}

/** Rectangle du plateau avec son cadre, en coordonnées monde. */
export function boardRect(l: BoardLayout, cols: number, rows: number): Rect {
  return { x: l.x - l.framePad, y: l.y - l.framePad, w: cols * l.tile + 2 * l.framePad, h: rows * l.tile + 2 * l.framePad };
}

/**
 * Défilements permis. Plateau plus grand que la zone : la caméra s'arrête à ses bords (cadre
 * compris). Plus petit : il peut glisser tant qu'il reste entier dans la zone (pour dégager le
 * perso d'une commande sans rien cacher du niveau).
 */
export function scrollBounds(board: Rect, area: Rect): ScrollBounds {
  const axis = (b0: number, bs: number, a0: number, as: number): [number, number] => {
    const lo = b0 - a0;
    const hi = b0 + bs - (a0 + as);
    return lo <= hi ? [lo, hi] : [hi, lo];
  };
  const [minX, maxX] = axis(board.x, board.w, area.x, area.w);
  const [minY, maxY] = axis(board.y, board.h, area.y, area.h);
  return { minX, maxX, minY, maxY };
}

export function clampScroll(s: Scroll, b: ScrollBounds): Scroll {
  return { x: Math.min(b.maxX, Math.max(b.minX, s.x)), y: Math.min(b.maxY, Math.max(b.minY, s.y)) };
}

/**
 * Zone morte (en coordonnées écran) : tant que le centre du perso y reste, la caméra ne bouge
 * pas. Vue proche : le milieu de la zone libre. Niveau entier : toute la zone libre moins trois
 * quarts de case, pour ne bouger que si le perso passe sous une commande.
 */
export function deadZone(free: Rect, tile: number, zoomed: boolean): Rect {
  const side = (size: number): number =>
    Math.min(size / 2, zoomed ? Math.max(tile * 0.75, size * DEAD_ZONE_SIDE) : tile * 0.75);
  const sx = side(free.w);
  const sy = side(free.h);
  return { x: free.x + sx, y: free.y + sy, w: free.w - 2 * sx, h: free.h - 2 * sy };
}

/**
 * Défilement visé : le plus petit déplacement depuis `target` (défilement visé jusque-là) qui
 * ramène `focus` (centre du perso affiché, monde) dans la zone morte, puis borné.
 */
export function followTarget(target: Scroll, focus: Scroll, zone: Rect, bounds: ScrollBounds): Scroll {
  const axis = (t: number, f: number, z0: number, zs: number): number => {
    const s = f - t;
    if (s < z0) return f - z0;
    if (s > z0 + zs) return f - (z0 + zs);
    return t;
  };
  return clampScroll({ x: axis(target.x, focus.x, zone.x, zone.w), y: axis(target.y, focus.y, zone.y, zone.h) }, bounds);
}

/** Défilement qui centre `focus` dans la zone morte (placement immédiat, sans glisse). */
export function centerOn(focus: Scroll, zone: Rect, bounds: ScrollBounds): Scroll {
  return clampScroll({ x: focus.x - (zone.x + zone.w / 2), y: focus.y - (zone.y + zone.h / 2) }, bounds);
}

/**
 * Glisse douce vers la cible (exponentielle : jamais de dépassement, donc pas d'aller-retour
 * d'un pixel). Arrivée à moins d'un demi-pixel : posée sur la cible.
 */
export function easeScroll(cur: Scroll, target: Scroll, dtMs: number, tauMs = CAMERA_TAU_MS): Scroll {
  const k = 1 - Math.exp(-Math.max(0, dtMs) / tauMs);
  const step = (c: number, t: number): number => (Math.abs(t - c) < 0.5 ? t : c + (t - c) * k);
  return { x: step(cur.x, target.x), y: step(cur.y, target.y) };
}
