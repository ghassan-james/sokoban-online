// Manette (API Gamepad du navigateur) et joystick tactile : logique pure, sans navigateur.
// Le contrôleur d'entrées lit `navigator.getGamepads()` à chaque image et passe ici ce qu'il voit.

import type { Dir, OrthoDir } from '@sokoban/core';
import { combineDirs } from './render/motion';

/** Zone morte du stick gauche (fraction de la course). */
export const STICK_DEADZONE = 0.35;

/** Les 8 secteurs, dans le sens horaire à partir de la droite (l'axe y descend). */
const SECTORS: readonly Dir[] = ['right', 'downRight', 'down', 'downLeft', 'left', 'upLeft', 'up', 'upRight'];

/**
 * Direction d'un vecteur (x vers la droite, y vers le bas) découpé en 8 secteurs de 45°.
 * Sous la zone morte (longueur < deadzone) : null.
 */
export function stickToDir(x: number, y: number, deadzone: number = STICK_DEADZONE): Dir | null {
  const length = Math.hypot(x, y);
  if (!Number.isFinite(length) || length === 0 || length < deadzone) return null;
  const sector = Math.round(Math.atan2(y, x) / (Math.PI / 4));
  return SECTORS[((sector % 8) + 8) % 8]!;
}

/** Croix de la manette : les flèches enfoncées se combinent comme au clavier. */
export function dpadToDir(up: boolean, down: boolean, left: boolean, right: boolean): Dir | null {
  // Deux flèches opposées à la fois (croix usée) : elles s'annulent.
  const pressed: OrthoDir[] = [];
  if (up !== down) pressed.push(up ? 'up' : 'down');
  if (left !== right) pressed.push(left ? 'left' : 'right');
  return combineDirs(pressed);
}

/** Ce que l'on lit d'une manette (forme minimale de `Gamepad`). */
export interface PadLike {
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean }[];
}

/** Boutons utiles, disposition « standard » : A = 0, B = 1, Start = 9, croix = 12 à 15. */
export interface PadButtons {
  a: boolean;
  b: boolean;
  start: boolean;
}

export interface PadReading extends PadButtons {
  dir: Dir | null;
}

const BUTTON = { a: 0, b: 1, start: 9, up: 12, down: 13, left: 14, right: 15 } as const;

/** Lecture d'une manette : la croix l'emporte sur le stick gauche. */
export function readPad(pad: PadLike): PadReading {
  const on = (i: number): boolean => pad.buttons[i]?.pressed ?? false;
  const dir =
    dpadToDir(on(BUTTON.up), on(BUTTON.down), on(BUTTON.left), on(BUTTON.right)) ??
    stickToDir(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
  return { dir, a: on(BUTTON.a), b: on(BUTTON.b), start: on(BUTTON.start) };
}

/** Boutons qui viennent d'être enfoncés (relâchés à la lecture précédente). */
export function pressedNow(prev: PadButtons, next: PadButtons): (keyof PadButtons)[] {
  return (['start', 'a', 'b'] as const).filter((k) => next[k] && !prev[k]);
}

/** Toutes les manettes branchées réunies : première direction trouvée, boutons cumulés. */
export function mergePads(readings: readonly PadReading[]): PadReading {
  const out: PadReading = { dir: null, a: false, b: false, start: false };
  for (const r of readings) {
    out.dir ??= r.dir;
    out.a ||= r.a;
    out.b ||= r.b;
    out.start ||= r.start;
  }
  return out;
}
