// Contrat commun aux parties locales (solo) et, plus tard, en ligne.

import type { Dir, GameEvent, GameState, LevelDef } from '@sokoban/core';

export type ChangeListener = (state: GameState, events: GameEvent[]) => void;

export interface Session {
  readonly level: LevelDef;
  /** Index du joueur contrôlé sur cet appareil. */
  readonly localPlayer: number;
  readonly state: GameState;
  /** État qui fait foi (chrono, statut) : le même que `state` en solo, le dernier état serveur en ligne. */
  readonly serverState: GameState;
  /** Direction voulue (touche maintenue), ou null quand aucune touche n'est enfoncée. */
  setIntent(dir: Dir | null): void;
  /** À appeler à chaque image avec le temps écoulé. */
  update(deltaMs: number): void;
  /** Appelé après chaque tick (et après restart, avec events vide). Retourne un désabonnement. */
  onChange(cb: ChangeListener): () => void;
  restart(): void;
  dispose(): void;
}
