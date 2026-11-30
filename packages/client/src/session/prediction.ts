// Prédiction locale du joueur en ligne : on rejoue, à partir du dernier état serveur, les
// intentions locales pas encore accusées, avec exactement la sémantique du serveur (même
// tampon d'entrées `InputBuffer` : direction maintenue, direction collante, pouvoir utilisé
// une fois). Pur et déterministe : aucune horloge, aucun effet de bord.

import { emptyInput, receiveInput, step, takeInput, TICK_MS } from '@sokoban/core';
import type { Dir, GameState, LevelDef, PowerId } from '@sokoban/core';

/**
 * Intention envoyée au serveur et pas encore accusée. `sentAt` en ms (horloge du client).
 * `atTick` : tick auquel on s'attend à ce que le serveur l'applique (horizon prédit au moment
 * de l'envoi + 1) ; non décroissant d'une intention à la suivante.
 */
export interface PendingIntent {
  seq: number;
  dir: Dir | null;
  /** Pouvoir demandé (action seule : `dir` est alors ignoré). */
  power?: PowerId | null;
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
 * au premier tick rejoué >= max(server.tick + 1, atTick) : elle entre alors dans le tampon
 * d'entrées, comme à la réception d'un message côté serveur (`receiveInput`). Avant cela, c'est
 * l'intention précédente qui s'applique, en partant de `ackedHeld` : direction de la dernière
 * intention de direction accusée (`seq <= ack`), toujours maintenue côté serveur.
 * `localPlayer` = -1 (spectateur) : simple avance sans entrée.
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
  const input = emptyInput();
  input.held = local < 0 ? null : ackedHeld;
  let next = 0;

  let state = server;
  const n = Math.max(0, Math.floor(aheadTicks));
  for (let t = 0; t < n && state.status === 'playing'; t++) {
    const tickNo = server.tick + t + 1; // tick produit par ce step
    const intents: (Dir | null)[] = state.players.map((_, i) => (i === local ? null : (othersHeld[i] ?? null)));
    const actions: (PowerId | null)[] = state.players.map(() => null);
    if (local >= 0) {
      // Intentions « arrivées au serveur » avant ce tick.
      while (next < pending.length && pending[next]!.atTick <= tickNo) {
        const it = pending[next++]!;
        receiveInput(input, it.dir, it.power ?? null, it.seq);
      }
      // Même consommation que le serveur (recharge, glissade, pouvoir utilisé une fois).
      const taken = takeInput(input, state.players[local]!);
      intents[local] = taken.dir;
      actions[local] = taken.power;
    }
    state = step(level, state, intents, actions).state;
  }
  return state;
}
