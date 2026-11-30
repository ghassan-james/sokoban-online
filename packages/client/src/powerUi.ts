// Pouvoirs côté interface (sans Phaser) : noms, cases de la barre des pouvoirs, touches,
// pouvoirs à annoncer (« Nouveau pouvoir : … ! »).

import { POWER_IDS } from '@sokoban/core';
import type { GameState, PowerId } from '@sokoban/core';

export const POWER_NAMES: Readonly<Record<PowerId, string>> = {
  aimant: 'gant aimant',
  double: 'poussée double',
  teleport: 'téléporteur',
};

/** Touche affichée sur chaque pouvoir (clavier). */
export const POWER_KEYS: Readonly<Record<PowerId, string>> = { aimant: '1', double: '2', teleport: '3' };

export interface PowerSlot {
  power: PowerId;
  charges: number;
  /** Utilisable : au moins une charge et joueur vivant. */
  enabled: boolean;
}

/** Une case par pouvoir débloqué dans la partie (dans l'ordre de déblocage) ; aucune pour un spectateur. */
export function powerSlots(state: GameState, player: number): PowerSlot[] {
  const p = state.players[player];
  if (!p) return [];
  return POWER_IDS.filter((id) => state.powers.includes(id)).map((power) => {
    const charges = p.charges[power] ?? 0;
    return { power, charges, enabled: charges > 0 && p.alive };
  });
}

const CODE_POWERS: Record<string, PowerId> = {
  Digit1: 'aimant',
  Digit2: 'double',
  Digit3: 'teleport',
  Numpad1: 'aimant',
  Numpad2: 'double',
  Numpad3: 'teleport',
};
const KEY_POWERS: Record<string, PowerId> = { '1': 'aimant', '2': 'double', '3': 'teleport' };

/** Pouvoir d'une touche : 1, 2, 3 (rangée du haut, par position, donc aussi `& é "` en AZERTY, ou pavé numérique). */
export function powerForKey(e: { key: string; code: string }): PowerId | null {
  return CODE_POWERS[e.code] ?? KEY_POWERS[e.key] ?? null;
}

/**
 * Pouvoirs à annoncer en entrant dans ce niveau : débloqués, avec au moins une charge ici
 * (le message accompagne un niveau où l'on peut s'en servir), et pas encore annoncés.
 */
export function powersToAnnounce(seen: readonly string[], state: GameState, player: number): PowerId[] {
  return powerSlots(state, player)
    .filter((s) => s.charges > 0 && !seen.includes(s.power))
    .map((s) => s.power);
}
