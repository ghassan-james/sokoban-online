// Fin de partie en ligne : ce que montre la boîte de dialogue (sans Phaser, testable).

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
