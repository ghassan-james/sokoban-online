// Prédiction locale du joueur en ligne : on rejoue, à partir du dernier état serveur, les
// intentions locales pas encore accusées, avec exactement la sémantique du serveur
// (intention « collante » `pending`, direction maintenue `held`, mouvement possible quand
// `cooldown <= 1`). Pur et déterministe : aucune horloge, aucun effet de bord.

import { step, TICK_MS } from '@sokoban/core';
import type { Dir, GameState, LevelDef } from '@sokoban/core';

/**
 * Intention envoyée au serveur et pas encore accusée. `sentAt` en ms (horloge du client).
 * `atTick` : tick auquel on s'attend à ce que le serveur l'applique (horizon prédit au moment
 * de l'envoi + 1) ; non décroissant d'une intention à la suivante.
 */
export interface PendingIntent {
  seq: number;
  dir: Dir | null;
  sentAt: number;
  atTick: number;
}

/** Avance maximale estimée (en ticks). */
export const MAX_ESTIMATED_AHEAD_TICKS = 16;

/**
 * Nombre de ticks d'avance de la prédiction : ceil(rtt / TICK_MS), borné entre 0 et 16.
 * Un aller-retour complet : l'état reçu a une demi-latence de retard, et une intention envoyée
 * maintenant met encore une demi-latence à atteindre le serveur. L'horizon prédit est donc le
 * tick que le serveur jouera quand cette intention lui parviendra.
 * RemoteSession applique cette avance en continu (en ms : ticks entiers + phase du prochain tick
 * local), si bien que son horizon atteint estimateAheadTicks(rtt) ticks dans le tick qui suit
 * chaque état reçu, au lieu de sauter d'un tick d'un coup à la réception.
 */
export function estimateAheadTicks(rttMs: number): number {
  if (!Number.isFinite(rttMs) || rttMs <= 0) return 0;
  return Math.min(MAX_ESTIMATED_AHEAD_TICKS, Math.ceil(rttMs / TICK_MS));
}

/**
 * État affiché : l'état serveur avancé de `aheadTicks` ticks en rejouant les intentions locales
 * non confirmées ; les autres joueurs gardent `othersHeld` (null aujourd'hui : le serveur
 * n'envoie pas leurs intentions).
 *
 * Chaque intention de `pending` (toutes de `seq > ack`, dans l'ordre des `seq`) devient active
 * au premier tick rejoué >= max(server.tick + 1, atTick) : elle remplace alors la direction
 * maintenue et, si elle n'est pas nulle, devient l'intention « collante » (comme à la réception
 * d'un message côté serveur). Avant cela, c'est l'intention précédente qui s'applique, en
 * partant de `ackedHeld` : direction de la dernière intention accusée (`seq <= ack`), toujours
 * maintenue côté serveur. `localPlayer` = -1 (spectateur) : simple avance sans entrée.
 */
export function predict(
  level: LevelDef,
  server: GameState,
  localPlayer: number,
  pending: PendingIntent[],
  othersHeld: (Dir | null)[],
  aheadTicks: number,
  ackedHeld: Dir | null = null,
): GameState {
  const local = localPlayer >= 0 && localPlayer < server.players.length ? localPlayer : -1;
  let held: Dir | null = local < 0 ? null : ackedHeld;
  let sticky: Dir | null = null;
  let next = 0;

  let state = server;
  const n = Math.max(0, Math.floor(aheadTicks));
  for (let t = 0; t < n && state.status === 'playing'; t++) {
    const tickNo = server.tick + t + 1; // tick produit par ce step
    const intents: (Dir | null)[] = state.players.map((_, i) => (i === local ? null : (othersHeld[i] ?? null)));
    if (local >= 0) {
      // Intentions « arrivées au serveur » avant ce tick.
      while (next < pending.length && pending[next]!.atTick <= tickNo) {
        const d = pending[next++]!.dir;
        held = d;
        if (d !== null) sticky = d;
      }
      const me = state.players[local]!;
      // step décrémente la recharge avant de tester cooldown === 0 (même règle que le serveur).
      const canMove = me.alive && me.cooldown <= 1;
      intents[local] = sticky ?? held;
      if (canMove) sticky = null;
    }
    state = step(level, state, intents).state;
  }
  return state;
}
