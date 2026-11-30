// Contrat commun aux parties locales (solo) et, plus tard, en ligne.

import type { Dir, GameEvent, GameState, LevelDef, PowerId } from '@sokoban/core';

/**
 * `at` : instant du tick qui a produit cet état (horloge passée à `update`), quand la session le
 * connaît. Le rendu y fait partir les glisses : leur cadence suit alors exactement les ticks, et
 * pas l'image où le tick a été calculé (sinon la vitesse affichée varie d'une image à l'autre).
 */
export type ChangeListener = (state: GameState, events: GameEvent[], at?: number) => void;

export interface Session {
  readonly level: LevelDef;
  /** Index du joueur contrôlé sur cet appareil. */
  readonly localPlayer: number;
  readonly state: GameState;
  /** État qui fait foi (chrono, statut) : le même que `state` en solo, le dernier état serveur en ligne. */
  readonly serverState: GameState;
  /** Direction voulue (touche maintenue), ou null quand aucune touche n'est enfoncée. */
  setIntent(dir: Dir | null): void;
  /**
   * Utilise un pouvoir une fois, dans la direction où le joueur regarde, au premier tick où il
   * peut agir (gardé pendant la recharge). Une charge n'est consommée que si l'action réussit.
   */
  usePower(power: PowerId): void;
  /** Retour arrière (solo) : annule le dernier pas si possible. Vrai si quelque chose a été annulé. */
  undo(): boolean;
  /**
   * À appeler à chaque image avec le temps réel écoulé et l'instant présent (même horloge que
   * celle du rendu) : les ticks produits sont datés (voir ChangeListener).
   */
  update(deltaMs: number, nowMs?: number): void;
  /** Appelé après chaque tick (et après restart, avec events vide). Retourne un désabonnement. */
  onChange(cb: ChangeListener): () => void;
  restart(): void;
  dispose(): void;
}
