// Textes des morts et des défaites (sans Phaser).

import type { DeathCause, LostReason } from '@sokoban/core';

/** Phrase d'une mort : à la deuxième personne, ou avec le pseudo d'un coéquipier. */
export function deathText(cause: DeathCause, name?: string): string {
  const who = name ?? 'Tu';
  const is = name ? 'est' : 'es';
  const has = name ? 'a' : 'as';
  switch (cause) {
    case 'lava':
      return `${who} ${is} tombé dans la lave`;
    case 'trap':
      return `${who} ${is} tombé dans une trappe`;
    case 'hole':
      return `${who} ${is} tombé dans un trou`;
    case 'spikes':
      return `${who} ${has} marché sur les piques`;
    case 'shot':
      return name ? `Une tourelle a touché ${name}` : 'Une tourelle t’a touché';
  }
}

/** Titre de l'écran de défaite en solo. */
export function lostTitle(reason: LostReason, cause: DeathCause | null): string {
  if (reason === 'time') return 'Temps écoulé';
  if (reason === 'notEnoughPlayers') return 'Pas assez de joueurs';
  return cause ? deathText(cause) : 'Perdu';
}
