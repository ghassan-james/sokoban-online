// Entrées d'un joueur entre deux ticks. Le solo, le serveur et la prédiction en ligne les gèrent
// avec ce même code, pour que tous trois rejouent exactement la même chose.
//
// - `held` : direction maintenue (dernière direction reçue, nulle quand on relâche).
// - `dir` : dernière direction non nulle pas encore consommée (« collante » : un appui bref
//   compte même si la touche est relâchée avant que le joueur puisse bouger).
// - `power` : pouvoir demandé, utilisé une seule fois (jamais maintenu).
// Ce qui attend est consommé au premier tick où le joueur peut agir, le plus ancien (`seq`) d'abord.

import type { Dir, PlayerState, PowerId } from './types';

export interface InputBuffer {
  held: Dir | null;
  dir: Dir | null;
  /** `seq` de l'entrée qui a posé `dir`. */
  dirSeq: number;
  power: PowerId | null;
  /** `seq` de l'entrée qui a posé `power`. */
  powerSeq: number;
}

export function emptyInput(): InputBuffer {
  return { held: null, dir: null, dirSeq: 0, power: null, powerSeq: 0 };
}

/**
 * Le joueur pourra agir au prochain `step` : vivant, sans glissade, et recharge <= 1
 * (`step` décrémente la recharge avant de tester `cooldown === 0`).
 */
export function canActNext(p: PlayerState): boolean {
  return p.alive && p.cooldown <= 1 && !p.slide;
}

/**
 * Reçoit une entrée (déjà validée), de numéro `seq` croissant. Avec un pouvoir, c'est une action
 * seule : `dir` est ignoré et la direction maintenue ne change pas.
 */
export function receiveInput(b: InputBuffer, dir: Dir | null, power: PowerId | null, seq: number): void {
  if (power !== null) {
    b.power = power;
    b.powerSeq = seq;
    return;
  }
  b.held = dir;
  if (dir !== null) {
    b.dir = dir;
    b.dirSeq = seq;
  }
}

/**
 * Entrées à passer à `step` pour ce joueur au prochain tick. Si le joueur peut agir, ce qui
 * sera utilisé est consommé : le pouvoir s'il attend depuis plus longtemps que la direction
 * collante, sinon la direction. Un fantôme perd ses entrées en attente.
 */
export function takeInput(b: InputBuffer, p: PlayerState): { dir: Dir | null; power: PowerId | null } {
  const powerFirst = b.power !== null && (b.dir === null || b.powerSeq < b.dirSeq);
  const out = { dir: b.dir ?? b.held, power: powerFirst ? b.power : null };
  if (!p.alive) {
    b.dir = null;
    b.power = null;
  } else if (canActNext(p)) {
    if (powerFirst) b.power = null;
    else b.dir = null;
  }
  return out;
}

/** `seq` de l'entrée en attente la plus ancienne (null : rien n'attend). */
export function waitingSeq(b: InputBuffer): number | null {
  const seqs = [...(b.dir !== null ? [b.dirSeq] : []), ...(b.power !== null ? [b.powerSeq] : [])];
  return seqs.length > 0 ? Math.min(...seqs) : null;
}
