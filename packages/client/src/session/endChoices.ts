// Fin de partie en ligne : ce que montre la boîte de dialogue (sans Phaser, testable).

import { ERRORS } from '@sokoban/core';

export type EndAction = 'start' | 'lobby';

export interface EndChoicesInput {
  result: 'won' | 'lost';
  /** Le joueur local est l'hôte de la salle. */
  isHost: boolean;
  /** Le joueur local a regardé la partie sans y jouer (yourIndex -1). */
  isSpectator: boolean;
  /** Le niveau gagné est le dernier de sa liste (pas de niveau suivant). */
  isLastLevel: boolean;
}

export interface EndChoices {
  title: string;
  message?: string;
  buttons: { label: string; action: EndAction }[];
}

/**
 * Hôte : relancer (« Niveau suivant », « Rejouer » ou « Recommencer » — le serveur a déjà
 * présélectionné le bon niveau) ou aller choisir un niveau. Les autres (spectateurs compris)
 * attendent l'hôte et peuvent aller voir la salle.
 */
export function endChoices({ result, isHost, isSpectator, isLastLevel }: EndChoicesInput): EndChoices {
  const title = result === 'won' ? 'Victoire !' : 'Temps écoulé';
  if (!isHost || isSpectator) {
    return { title, message: "En attente de l'hôte…", buttons: [{ label: 'Voir la salle', action: 'lobby' }] };
  }
  const replay = result === 'lost' ? 'Recommencer' : isLastLevel ? 'Rejouer' : 'Niveau suivant';
  return {
    title,
    buttons: [
      { label: replay, action: 'start' },
      { label: 'Choisir un niveau', action: 'lobby' },
    ],
  };
}

/**
 * Erreur reçue hors de la boîte de fin à ignorer : « Partie déjà en cours » répond à un
 * 'start' en trop envoyé depuis la boîte de fin de la partie précédente.
 */
export function ignoreOnlineError(message: string, ended: boolean): boolean {
  return !ended && message === ERRORS.gameInProgress;
}

/**
 * Le refus affiché dans la boîte de fin reste-t-il valable à la réception d'un 'lobby' ?
 * Oui tant que le nombre de joueurs connectés n'a pas changé depuis le refus.
 */
export function keepEndError(playersAtError: number | null, playersNow: number): boolean {
  return playersAtError !== null && playersAtError === playersNow;
}
