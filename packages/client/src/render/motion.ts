// Mouvement affiché, sans Phaser : durée d'un pas, combinaison des touches en 8 directions,
// glisse d'une case à l'autre et petites poses (repos, pivot, tremblement). Tout est pur et
// piloté par une horloge en ms passée en paramètre, pour être testé sans navigateur.

import { CONVEYOR_TICKS, DIAGONAL_TICKS, PUSH_TICKS, SLIDE_TICKS, TICK_MS, WALK_TICKS } from '@sokoban/core';
import type { Dir, MoveKind, OrthoDir } from '@sokoban/core';

const MOVE_TICKS: Record<MoveKind, number> = { walk: WALK_TICKS, diagonal: DIAGONAL_TICKS, push: PUSH_TICKS };

/** Durée d'un pas affiché : ticks de recharge du mouvement × TICK_MS. */
export function moveDurationMs(kind: MoveKind): number {
  return MOVE_TICKS[kind] * TICK_MS;
}

/** Durée d'une case de déplacement forcé : glissade sur la glace ou tapis roulant. */
export function forcedMoveMs(cause: 'ice' | 'conveyor'): number {
  return (cause === 'ice' ? SLIDE_TICKS : CONVEYOR_TICKS) * TICK_MS;
}

/**
 * Direction produite par les touches orthogonales enfoncées (la plus récente en dernier) :
 * la dernière verticale et la dernière horizontale se combinent en diagonale ; entre deux
 * directions opposées, la plus récente l'emporte. Rien d'enfoncé : null.
 */
export function combineDirs(pressed: readonly OrthoDir[]): Dir | null {
  let v: 'up' | 'down' | null = null;
  let h: 'left' | 'right' | null = null;
  for (const d of pressed) {
    if (d === 'up' || d === 'down') v = d;
    else h = d;
  }
  if (v && h) return `${v}${h === 'left' ? 'Left' : 'Right'}` as Dir;
  return v ?? h;
}

/** Décélération qui termine un mouvement quand aucun pas ne suit. */
export const STOP_MS = 60;
/** Durée maximale d'un recalage (case prédite corrigée, saut de plus d'une case). */
export const CORRECTION_MS = 150;
/** Délai avant d'afficher un recul d'une case contre le sens de la marche (prédiction démentie). */
export const STEP_BACK_DEFER_MS = 70;

/**
 * Part du reste d'un pas interrompu ajoutée à un déplacement forcé (voir MoveOptions.extend) :
 * assez pour lisser l'entrée sur la glace, et le retard qu'elle crée s'efface de lui-même.
 */
export const EXTEND_SHARE = 0.5;

/** Reste d'un pas (en cases) en dessous duquel un virage passe par le coin (au-delà : recalage). */
const MAX_CORNER_REST = 0.5;

/** Une glisse en ligne droite (ou en L par un coin), en cases. */
export interface Glide {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  start: number;
  duration: number;
  /**
   * Coin par lequel passer (case d'arrivée du pas précédent, pas encore atteinte quand on tourne) :
   * la glisse suit les deux côtés au lieu de couper le coin en diagonale.
   */
  viaX?: number;
  viaY?: number;
}

/**
 * Position sur une glisse à l'instant `now`. Vitesse constante pendant `duration`, en gardant
 * une petite réserve ; si aucun pas ne prend le relais, cette réserve est parcourue en STOP_MS
 * avec une décélération (vitesse continue).
 * Un pas qui suit repart de la position affichée : en marche continue, la vitesse reste
 * constante et le sprite garde ce léger retard.
 */
export function glideAt(g: Glide, now: number): { x: number; y: number; moving: boolean } {
  const hasVia = g.viaX !== undefined && g.viaY !== undefined;
  const vx = hasVia ? g.viaX! : g.fromX;
  const vy = hasVia ? g.viaY! : g.fromY;
  const first = Math.hypot(vx - g.fromX, vy - g.fromY);
  const dx = g.toX - vx;
  const dy = g.toY - vy;
  const second = Math.hypot(dx, dy);
  const length = first + second;
  const elapsed = Math.max(0, now - g.start);
  if (length === 0 || g.duration <= 0) return { x: g.toX, y: g.toY, moving: false };
  // Réserve R telle que la vitesse linéaire (L - R) / duration égale la vitesse initiale de la
  // décélération 2R / STOP_MS : pas d'à-coup. En marche continue, R tend vers STOP_MS / 2 de
  // trajet et la vitesse vers 1 case par `duration`.
  const reserve = (length * STOP_MS) / (2 * g.duration + STOP_MS);
  let s: number;
  if (elapsed <= g.duration) {
    s = ((length - reserve) * elapsed) / g.duration;
  } else {
    const k = Math.min(1, (elapsed - g.duration) / STOP_MS);
    s = length - reserve + reserve * (1 - (1 - k) * (1 - k));
  }
  const moving = elapsed < g.duration + STOP_MS;
  if (s < first) {
    const f = s / first;
    return { x: g.fromX + (vx - g.fromX) * f, y: g.fromY + (vy - g.fromY) * f, moving };
  }
  const f = second > 0 ? (s - first) / second : 1;
  return { x: vx + dx * f, y: vy + dy * f, moving };
}

export interface MoveOptions {
  deferStepBack?: boolean;
  delayMs?: number;
  /** Saut de plusieurs cases voulu (téléporteur) : glisse sur toute la durée, pas un recalage. */
  far?: boolean;
  /**
   * Déplacement forcé (glace, tapis) qui interrompt un pas encore en cours : la glisse dure en
   * plus le temps qu'il restait à ce pas. Sans cela, la case entamée et la suivante seraient
   * parcourues dans la seule durée du déplacement forcé (pic de vitesse en entrant sur la glace).
   */
  extend?: boolean;
}

/**
 * Suivi affiché d'un objet (caisse ou joueur) : sa case logique et la glisse en cours.
 * Un nouveau pas repart toujours de la position affichée, sans retour en arrière.
 */
export class Track {
  /** Case logique visée. */
  cellX: number;
  cellY: number;
  private glide: Glide;
  /** Recul différé : affiché seulement s'il dure STEP_BACK_DEFER_MS. */
  private deferred: { x: number; y: number; since: number; duration: number } | null = null;

  constructor(x: number, y: number) {
    this.cellX = x;
    this.cellY = y;
    this.glide = { fromX: x, fromY: y, toX: x, toY: y, start: 0, duration: 0 };
  }

  /** Pose immédiate, sans animation. */
  place(x: number, y: number): void {
    this.cellX = x;
    this.cellY = y;
    this.deferred = null;
    this.glide = { fromX: x, fromY: y, toX: x, toY: y, start: 0, duration: 0 };
  }

  position(now: number): { x: number; y: number; moving: boolean } {
    return glideAt(this.glide, now);
  }

  /** Un recul différé attend-il ? */
  get deferring(): boolean {
    return this.deferred !== null;
  }

  /**
   * Nouvelle case visée. `durationMs` : durée du pas ; un saut de plus d'une case est un
   * recalage (CORRECTION_MS au plus). `deferStepBack` : un retour vers la case de départ d'une
   * glisse encore en cours attend STEP_BACK_DEFER_MS (voir `update`) avant d'être montré.
   * `delayMs` : la glisse ne commence qu'après ce délai (objet poussé par un joueur distant,
   * affiché avec le retard d'interpolation).
   */
  moveTo(x: number, y: number, durationMs: number, now: number, opts: MoveOptions = {}): void {
    const { deferStepBack = false, delayMs = 0, far = false, extend = false } = opts;
    if (x === this.cellX && y === this.cellY) {
      this.deferred = null; // la prédiction est revenue sur ses pas : rien à montrer
      return;
    }
    if (this.deferred && this.deferred.x === x && this.deferred.y === y) return;
    this.deferred = null;
    const step = Math.max(Math.abs(x - this.cellX), Math.abs(y - this.cellY));
    let duration = step === 1 || far ? durationMs : Math.min(CORRECTION_MS, durationMs);
    if (extend && step === 1) duration += EXTEND_SHARE * Math.max(0, this.glide.start + this.glide.duration - now);
    if (deferStepBack && this.isStepBack(x, y, now)) {
      this.deferred = { x, y, since: now, duration: Math.min(CORRECTION_MS, durationMs) };
      return;
    }
    this.start(x, y, duration, now, delayMs);
  }

  /**
   * La glisse en cours repart de (x, y), position montrée par ailleurs (caisse collée à son
   * pousseur) : le pas suivant partira de là, sans saut.
   */
  startFrom(x: number, y: number, now: number): void {
    const g = this.glide;
    const left = Math.max(STOP_MS, g.start + g.duration - now);
    this.glide = { fromX: x, fromY: y, toX: this.cellX, toY: this.cellY, start: now, duration: left };
  }

  /** À appeler à chaque image : montre un recul différé qui a persisté. */
  update(now: number): void {
    const d = this.deferred;
    if (d && now - d.since >= STEP_BACK_DEFER_MS) {
      this.deferred = null;
      this.start(d.x, d.y, d.duration, now);
    }
  }

  private start(x: number, y: number, duration: number, now: number, delayMs = 0): void {
    const g = this.glide;
    const p = glideAt(g, now);
    this.cellX = x;
    this.cellY = y;
    this.glide = { fromX: p.x, fromY: p.y, toX: x, toY: y, start: now + Math.max(0, delayMs), duration };
    // Virage pendant le petit retard de la marche continue : passer par la case du pas précédent.
    const rx = g.toX - p.x;
    const ry = g.toY - p.y;
    const rest = Math.hypot(rx, ry);
    if (rest > 1e-6 && rest < MAX_CORNER_REST) {
      const nx = x - g.toX;
      const ny = y - g.toY;
      const cross = rx * ny - ry * nx;
      const dot = rx * nx + ry * ny;
      if (Math.abs(cross) > 1e-6 && dot >= 0) {
        this.glide.viaX = g.toX;
        this.glide.viaY = g.toY;
      }
    }
  }

  /** Retour d'une case vers le départ d'une glisse encore en cours. */
  private isStepBack(x: number, y: number, now: number): boolean {
    const g = this.glide;
    if (g.duration <= 0 || now - g.start >= g.duration) return false;
    const backOneCell = Math.max(Math.abs(x - g.toX), Math.abs(y - g.toY)) === 1;
    return backOneCell && Math.round(g.fromX) === x && Math.round(g.fromY) === y;
  }
}

/**
 * Caisse poussée, sur l'axe de la poussée : collée une case devant son pousseur affiché
 * (`pusher + dir`), sans repartir en arrière de `from` ni dépasser `to`. Elle ne part donc qu'au
 * contact, même si le pousseur arrive avec le léger retard de la marche continue, et ne passe
 * jamais sous lui.
 */
export function pushedAlong(pusher: number, dir: number, from: number, to: number): number {
  return Math.min(Math.max(from, to), Math.max(Math.min(from, to), pusher + dir));
}

/** Poussée suivie à l'affichage : direction, position affichée de la caisse au départ, échéance. */
export interface PushAttach {
  dx: number;
  dy: number;
  fromX: number;
  fromY: number;
  /** Au-delà (ms), la caisse reprend sa propre glisse (pousseur resté en arrière). */
  until: number;
}

/**
 * Position d'une caisse poussée vers sa case (toX, toY) : collée à son pousseur affiché sur l'axe
 * de la poussée, sa propre glisse (`own`) sur l'autre. `done` : arrivée ou échéance passée, la
 * caisse reprend sa propre glisse.
 */
export function attachedBoxAt(
  a: PushAttach,
  own: { x: number; y: number },
  pusher: { x: number; y: number },
  toX: number,
  toY: number,
  now: number,
): { x: number; y: number; done: boolean } {
  if (now > a.until) return { x: own.x, y: own.y, done: true };
  const x = a.dx !== 0 ? pushedAlong(pusher.x, a.dx, a.fromX, toX) : own.x;
  const y = a.dy !== 0 ? pushedAlong(pusher.y, a.dy, a.fromY, toY) : own.y;
  const arrived = (a.dx !== 0 && x === toX) || (a.dy !== 0 && y === toY);
  return arrived ? { x: toX, y: toY, done: true } : { x, y, done: false };
}

// --- Poses ------------------------------------------------------------------------

/** Pas de rebond/balancement : `phase` dans [0, 1[ le long d'un pas. */
export function stepBob(phase: number): { lift: number; stretch: number } {
  const s = Math.sin(Math.PI * Math.min(1, Math.max(0, phase)));
  return { lift: s, stretch: s };
}

/** Délai sans bouger avant l'animation d'attente. */
export const IDLE_FIDGET_AFTER_MS = 4000;
const BREATH_PERIOD_MS = 2400;
const BLINK_PERIOD_MS = 3700;
const BLINK_MS = 120;
const FIDGET_PERIOD_MS = 3000;
const FIDGET_MS = 700;

/**
 * Pose au repos : respiration (étirement vertical de 2,5 % au plus), clignement de temps en
 * temps, et après IDLE_FIDGET_AFTER_MS sans bouger une petite oscillation d'attente.
 * `seed` décale les cycles d'un joueur à l'autre.
 */
export function idlePose(idleMs: number, now: number, seed = 0): { breath: number; blink: boolean; fidget: number } {
  const t = now + seed * 977;
  const breath = 1 + 0.025 * Math.sin((2 * Math.PI * t) / BREATH_PERIOD_MS);
  const blink = ((t % BLINK_PERIOD_MS) + BLINK_PERIOD_MS) % BLINK_PERIOD_MS < BLINK_MS;
  let fidget = 0;
  if (idleMs >= IDLE_FIDGET_AFTER_MS) {
    const k = ((idleMs - IDLE_FIDGET_AFTER_MS) % FIDGET_PERIOD_MS) / FIDGET_MS;
    if (k < 1) fidget = 0.09 * Math.sin(4 * Math.PI * k) * (1 - k);
  }
  return { breath, blink, fidget };
}

/** Pivot « tourne » : largeur relative pendant TURN_PIVOT_MS après l'événement `turned`. */
export const TURN_PIVOT_MS = 80;
export function turnPivot(elapsedMs: number): number {
  if (elapsedMs < 0 || elapsedMs >= TURN_PIVOT_MS) return 1;
  return 1 - 0.35 * Math.sin((Math.PI * elapsedMs) / TURN_PIVOT_MS);
}

/** Tremblement contre un obstacle : décalage horizontal (px) pendant SHAKE_MS. */
export const SHAKE_MS = 120;
export const SHAKE_PX = 2;
export function shakeOffset(elapsedMs: number): number {
  if (elapsedMs < 0 || elapsedMs >= SHAKE_MS) return 0;
  return SHAKE_PX * Math.sin((6 * Math.PI * elapsedMs) / SHAKE_MS);
}

/** Rebond d'une caisse arrivée sur un objectif : échelle pendant BOX_BOUNCE_MS. */
export const BOX_BOUNCE_MS = 260;
export function boxBounce(elapsedMs: number): number {
  if (elapsedMs < 0 || elapsedMs >= BOX_BOUNCE_MS) return 1;
  return 1 + 0.12 * Math.sin((Math.PI * elapsedMs) / BOX_BOUNCE_MS);
}
