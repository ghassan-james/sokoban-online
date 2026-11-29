// Prédiction locale du joueur en ligne : on rejoue, à partir du dernier état serveur, les
// intentions locales pas encore accusées, avec exactement la sémantique du serveur
// (intention « collante » `pending`, direction maintenue `held`, mouvement possible quand
// `cooldown <= 1`). Pur et déterministe : aucune horloge, aucun effet de bord.

import { step, TICK_MS } from '@sokoban/core';
import type { Dir, GameState, LevelDef } from '@sokoban/core';

/** Intention envoyée au serveur et pas encore accusée. `sentAt` en ms (horloge du client). */
export interface PendingIntent {
  seq: number;
  dir: Dir | null;
  sentAt: number;
}

/** Avance maximale estimée (en ticks). */
export const MAX_ESTIMATED_AHEAD_TICKS = 8;

/** Nombre de ticks d'avance de la prédiction : ceil(rtt / 2 / TICK_MS), borné entre 0 et 8. */
export function estimateAheadTicks(rttMs: number): number {
  if (!Number.isFinite(rttMs) || rttMs <= 0) return 0;
  return Math.min(MAX_ESTIMATED_AHEAD_TICKS, Math.ceil(rttMs / 2 / TICK_MS));
}

/**
 * État affiché : l'état serveur avancé de `aheadTicks` ticks en rejouant les intentions locales
 * non confirmées ; les autres joueurs gardent `othersHeld` (null aujourd'hui : le serveur
 * n'envoie pas leurs intentions).
 *
 * Les intentions de `pending` (toutes de `seq > ack`) sont supposées arrivées ensemble avant le
 * premier tick rejoué, comme si le serveur les recevait d'un bloc : `held` = la dernière,
 * `pending` collant = la dernière non nulle. `ackedHeld` est la direction de la dernière intention
 * accusée (`seq <= ack`), qui reste maintenue côté serveur quand rien de plus récent n'est en
 * attente. `localPlayer` = -1 (spectateur) : simple avance sans entrée.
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
  const held: Dir | null = local < 0 ? null : pending.length > 0 ? pending[pending.length - 1]!.dir : ackedHeld;
  let sticky: Dir | null = null;
  if (local >= 0) {
    for (let i = pending.length - 1; i >= 0; i--) {
      const d = pending[i]!.dir;
      if (d !== null) {
        sticky = d;
        break;
      }
    }
  }

  let state = server;
  const n = Math.max(0, Math.floor(aheadTicks));
  for (let t = 0; t < n && state.status === 'playing'; t++) {
    const intents: (Dir | null)[] = state.players.map((_, i) => (i === local ? null : (othersHeld[i] ?? null)));
    if (local >= 0) {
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
