// Commandes tactiles réglables (sans Phaser) : joystick ou flèches, taille, positions choisies
// par le joueur (en proportion de l'écran, séparées en portrait et en paysage), et zone de
// l'écran laissée libre par les commandes (le perso y reste visible, voir camera.ts).

import type { Dir } from '@sokoban/core';

export type TouchMode = 'joystick' | 'arrows';
/** 'view' : bouton « Vue » (loupe) qui alterne entre vue proche et niveau entier. */
export type ControlId = 'pad' | 'powers' | 'undo' | 'pause' | 'view';
export const CONTROL_IDS: readonly ControlId[] = ['pad', 'powers', 'undo', 'pause', 'view'];
export type Orientation = 'portrait' | 'landscape';

/** Centre d'une commande, en proportion de l'écran (0 à 1). */
export interface Spot {
  x: number;
  y: number;
}

export interface ControlSettings {
  mode: TouchMode;
  /** Taille des commandes (1 = normale). */
  scale: number;
  portrait: Partial<Record<ControlId, Spot>>;
  landscape: Partial<Record<ControlId, Spot>>;
}

export const CONTROLS_KEY = 'sokoban-online/controls/v1';
export const MIN_SCALE = 0.7;
export const MAX_SCALE = 1.4;
export const SCALE_STEP = 0.05;
/** Marge des commandes par défaut autour de l'écran. */
const MARGIN = 12;
/** Marge minimale quand le joueur déplace une commande. */
const EDGE = 4;
/**
 * Opacité des commandes posées sur le plateau quand on ne les touche pas (1 pendant l'appui) :
 * le plateau se voit dessous, les flèches et icônes restent lisibles.
 */
export const IDLE_ALPHA = 0.65;
/** Écart entre deux boutons. */
export const CONTROL_GAP = 10;
/** Espace laissé entre la zone libre et une commande. */
const FREE_GAP = 4;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Marges des encoches et coins arrondis de l'écran (safe-area-inset), en pixels. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

export function defaultControls(): ControlSettings {
  return { mode: 'joystick', scale: 1, portrait: {}, landscape: {} };
}

function defaultStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function clampScale(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return Math.round(Math.round(clamp(v, MIN_SCALE, MAX_SCALE) / SCALE_STEP) * SCALE_STEP * 100) / 100;
}

function parseSpots(v: unknown): Partial<Record<ControlId, Spot>> {
  const out: Partial<Record<ControlId, Spot>> = {};
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return out;
  const o = v as Record<string, unknown>;
  for (const id of CONTROL_IDS) {
    const s = o[id];
    if (typeof s !== 'object' || s === null) continue;
    const { x, y } = s as Record<string, unknown>;
    if (typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y)) {
      out[id] = { x: clamp(x, 0, 1), y: clamp(y, 0, 1) };
    }
  }
  return out;
}

/** Réglages gardés dans le navigateur ; valeurs par défaut si absents, illisibles ou bloqués. */
export function loadControls(storage?: Storage | null): ControlSettings {
  try {
    const raw = (storage === undefined ? defaultStorage() : storage)?.getItem(CONTROLS_KEY);
    if (!raw) return defaultControls();
    const p: unknown = JSON.parse(raw);
    if (typeof p !== 'object' || p === null || Array.isArray(p)) return defaultControls();
    const o = p as Record<string, unknown>;
    return {
      mode: o.mode === 'arrows' ? 'arrows' : 'joystick',
      scale: clampScale(typeof o.scale === 'number' ? o.scale : 1),
      portrait: parseSpots(o.portrait),
      landscape: parseSpots(o.landscape),
    };
  } catch {
    return defaultControls();
  }
}

export function saveControls(settings: ControlSettings, storage?: Storage | null): void {
  try {
    (storage === undefined ? defaultStorage() : storage)?.setItem(CONTROLS_KEY, JSON.stringify(settings));
  } catch {
    // Stockage indisponible : les réglages durent jusqu'à la fermeture de la page.
  }
}

export function orientationOf(viewW: number, viewH: number): Orientation {
  return viewH >= viewW ? 'portrait' : 'landscape';
}

/** Tailles en pixels : côté de la croix ou du joystick, diamètre d'un bouton, côté du bouton pause. */
export interface ControlSizes {
  pad: number;
  button: number;
  pause: number;
}

export function controlSizes(viewW: number, viewH: number, scale: number): ControlSizes {
  const base = Math.min(viewW, viewH);
  const k = clampScale(scale);
  return {
    pad: Math.round(clamp(base * 0.42, 150, 240) * k),
    button: Math.round(clamp(base * 0.13, 48, 64) * k),
    pause: Math.round((viewW < 600 ? 44 : 48) * k),
  };
}

/** Ce que l'écran de jeu doit placer. */
export interface ControlsView {
  viewW: number;
  viewH: number;
  /** Hauteur de la barre du haut (les commandes restent dessous). */
  top: number;
  /** Nombre de boutons de pouvoirs (0 : pas de groupe). */
  powers: number;
  /** Bouton du retour arrière présent. */
  undo: boolean;
  /** Bouton « Vue » présent (le niveau ne tient pas en entier avec de bonnes cases). */
  view?: boolean;
  /** Encoches : les commandes restent dans la partie sûre de l'écran (`top` inclut déjà celle du haut). */
  insets?: Insets;
}

/** Largeur et hauteur d'une commande (les pouvoirs : rangée en portrait, colonne en paysage). */
export function controlBox(id: ControlId, sizes: ControlSizes, powers: number, orientation: Orientation): { w: number; h: number } {
  if (id === 'pad') return { w: sizes.pad, h: sizes.pad };
  if (id === 'pause') return { w: sizes.pause, h: sizes.pause };
  if (id === 'undo' || id === 'view') return { w: sizes.button, h: sizes.button };
  const n = Math.max(1, powers);
  const long = n * sizes.button + (n - 1) * CONTROL_GAP;
  return orientation === 'portrait' ? { w: long, h: sizes.button } : { w: sizes.button, h: long };
}

/**
 * Centres par défaut (pixels) : croix en bas à droite, pause en bas à gauche, boutons à côté,
 * « Vue » en haut à droite. Calculés dans la partie sûre de l'écran (hors encoches).
 */
export function defaultCenters(view: ControlsView, sizes: ControlSizes): Record<ControlId, { x: number; y: number }> {
  const ins = view.insets ?? NO_INSETS;
  const o = orientationOf(view.viewW, view.viewH);
  // Partie sûre : largeur et bas de l'écran sans les encoches ; at() remet le décalage de gauche.
  const W = view.viewW - ins.left - ins.right;
  const H = view.viewH - ins.bottom;
  const at = (c: { x: number; y: number }): { x: number; y: number } => ({ x: c.x + ins.left, y: c.y });
  const { pad: S, button: b, pause: p } = sizes;
  const g = CONTROL_GAP;
  const M = MARGIN;
  const powers = controlBox('powers', sizes, view.powers, o);
  const pad = { x: W - M - S / 2, y: H - M - S / 2 };
  const pause = { x: M + p / 2, y: H - M - p / 2 };
  const zoom = { x: W - M - b / 2, y: view.top + M + b / 2 };
  if (o === 'portrait') {
    const padLeft = W - M - S;
    // Rangée des pouvoirs en haut de la bande des commandes, à gauche de la croix (au-dessus si trop large).
    const row =
      M + powers.w + g <= padLeft
        ? { x: M + powers.w / 2, y: H - M - S + b / 2 }
        : { x: W - M - powers.w / 2, y: H - M - S - g - b / 2 };
    const undo =
      M + p + g + b + g <= padLeft
        ? { x: M + p + g + b / 2, y: H - M - b / 2 }
        : { x: M + b / 2, y: H - M - p - g - b / 2 };
    return { pad: at(pad), pause: at(pause), powers: at(row), undo: at(undo), view: at(zoom) };
  }
  // Paysage : colonne des pouvoirs à gauche de la croix, retour arrière au-dessus.
  const x = W - M - S - g - b / 2;
  const column = { x, y: H - M - powers.h / 2 };
  // Écart plus grand : place pour le nom des commandes dans l’écran de placement.
  const undo = { x, y: view.powers > 0 ? H - M - powers.h - 2.5 * g - b / 2 : H - M - b / 2 };
  return { pad: at(pad), pause: at(pause), powers: at(column), undo: at(undo), view: at(zoom) };
}

/** Centre ramené pour que la commande reste entière à l'écran, sous la barre du haut et hors des encoches. */
export function clampCenter(
  x: number,
  y: number,
  box: { w: number; h: number },
  view: Pick<ControlsView, 'viewW' | 'viewH' | 'top' | 'insets'>,
): { x: number; y: number } {
  const ins = view.insets ?? NO_INSETS;
  const minX = ins.left + EDGE + box.w / 2;
  const maxX = view.viewW - ins.right - EDGE - box.w / 2;
  const minY = view.top + EDGE + box.h / 2;
  const maxY = view.viewH - ins.bottom - EDGE - box.h / 2;
  return {
    x: minX > maxX ? view.viewW / 2 : clamp(x, minX, maxX),
    y: minY > maxY ? (view.top + view.viewH) / 2 : clamp(y, minY, maxY),
  };
}

/** Pixels → proportion de l'écran (4 décimales). */
export function toSpot(x: number, y: number, viewW: number, viewH: number): Spot {
  const r = (v: number): number => Math.round(clamp(v, 0, 1) * 10000) / 10000;
  return { x: r(x / Math.max(1, viewW)), y: r(y / Math.max(1, viewH)) };
}

export type PlacedControls = Record<ControlId, Rect | null>;

/** Rectangle de chaque commande à l'écran (null : absente). */
export function placeControls(settings: ControlSettings, view: ControlsView): PlacedControls {
  const sizes = controlSizes(view.viewW, view.viewH, settings.scale);
  const o = orientationOf(view.viewW, view.viewH);
  const saved = settings[o];
  const defaults = defaultCenters(view, sizes);
  const out = {} as PlacedControls;
  for (const id of CONTROL_IDS) {
    if ((id === 'powers' && view.powers <= 0) || (id === 'undo' && !view.undo) || (id === 'view' && !view.view)) {
      out[id] = null;
      continue;
    }
    const box = controlBox(id, sizes, view.powers, o);
    const spot = saved[id];
    const c0 = spot ? { x: spot.x * view.viewW, y: spot.y * view.viewH } : defaults[id];
    const c = clampCenter(c0.x, c0.y, box, view);
    out[id] = { x: c.x - box.w / 2, y: c.y - box.h / 2, w: box.w, h: box.h };
  }
  return out;
}

/** Une commande déplacée par le joueur (dans l'orientation donnée). */
export function moveControl(settings: ControlSettings, orientation: Orientation, id: ControlId, spot: Spot): ControlSettings {
  return { ...settings, [orientation]: { ...settings[orientation], [id]: spot } };
}

/** « Par défaut » : positions et taille d'origine ; le choix joystick / flèches est gardé. */
export function resetControls(settings: ControlSettings): ControlSettings {
  return { ...defaultControls(), mode: settings.mode };
}

/**
 * Plus grand rectangle de `area` qui ne touche aucune commande : chaque commande est laissée
 * d'un côté (au-dessus, en dessous, à gauche ou à droite) ; on essaie toutes les combinaisons
 * et on garde la plus grande surface. La caméra y garde le perso (voir camera.ts).
 */
export function freeArea(rects: readonly (Rect | null)[], area: Rect): Rect {
  const list = rects.filter((r): r is Rect => !!r && rectsOverlap(r, area));
  let best: Rect = { ...area };
  let bestScore = -1;
  const combos = 4 ** list.length;
  for (let k = 0; k < combos; k++) {
    let x0 = area.x;
    let x1 = area.x + area.w;
    let y0 = area.y;
    let y1 = area.y + area.h;
    let code = k;
    for (const r of list) {
      const side = code % 4;
      code = Math.floor(code / 4);
      if (side === 0) y1 = Math.min(y1, r.y - FREE_GAP); // zone au-dessus
      else if (side === 1) y0 = Math.max(y0, r.y + r.h + FREE_GAP); // en dessous
      else if (side === 2) x1 = Math.min(x1, r.x - FREE_GAP); // à gauche
      else x0 = Math.max(x0, r.x + r.w + FREE_GAP); // à droite
    }
    const w = x1 - x0;
    const h = y1 - y0;
    if (w <= 0 || h <= 0) continue;
    // Surface, en pénalisant les bandes très minces (le perso doit pouvoir y bouger).
    const score = w * h * Math.min(1, Math.min(w, h) / 120);
    if (score > bestScore) {
      bestScore = score;
      best = { x: x0, y: y0, w, h };
    }
  }
  return best;
}

const ARROW_DIRS: Record<string, Dir> = {
  '-1,-1': 'upLeft',
  '0,-1': 'up',
  '1,-1': 'upRight',
  '-1,0': 'left',
  '1,0': 'right',
  '-1,1': 'downLeft',
  '0,1': 'down',
  '1,1': 'downRight',
};

/** Croix à 8 flèches (grille 3 × 3 de côté `side`) : direction sous le doigt ; le centre ne fait rien. */
export function arrowDir(dx: number, dy: number, side: number): Dir | null {
  const half = side / 6;
  const col = dx < -half ? -1 : dx > half ? 1 : 0;
  const row = dy < -half ? -1 : dy > half ? 1 : 0;
  return ARROW_DIRS[`${col},${row}`] ?? null;
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * Commande lâchée sur une autre : centre libre le plus proche (cercles de plus en plus grands),
 * toujours à l'écran. null si aucune place.
 */
export function freeCenter(
  x: number,
  y: number,
  box: { w: number; h: number },
  others: readonly Rect[],
  view: Pick<ControlsView, 'viewW' | 'viewH' | 'top' | 'insets'>,
): { x: number; y: number } | null {
  const fits = (c: { x: number; y: number }): boolean => {
    const r = { x: c.x - box.w / 2, y: c.y - box.h / 2, w: box.w, h: box.h };
    return others.every((o) => !rectsOverlap(r, o));
  };
  const start = clampCenter(x, y, box, view);
  if (fits(start)) return start;
  const far = Math.max(view.viewW, view.viewH);
  for (let d = 6; d < far; d += 6) {
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * 2 * Math.PI;
      const c = clampCenter(x + Math.cos(a) * d, y + Math.sin(a) * d, box, view);
      if (fits(c)) return c;
    }
  }
  return null;
}
