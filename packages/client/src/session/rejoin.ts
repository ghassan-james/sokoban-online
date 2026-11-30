// Revenir dans sa salle après avoir quitté l'onglet ou l'appli (téléphone surtout).
// - Jeton de reconnexion gardé dans sessionStorage : il survit au rechargement de l'onglet
//   (Chrome décharge les onglets en arrière-plan) mais pas à sa fermeture, qui vaut départ.
// - Réglages de la reconnexion automatique du SDK : assez d'essais pour couvrir la fenêtre de
//   garde du serveur (RECONNECTION_SECONDS), même avec des minuteries gelées pendant le sommeil.
// - Au retour sur la page, l'essai en attente part tout de suite au lieu d'attendre son délai.
// Sans Phaser : testable sous Node.

import { RECONNECTION_SECONDS } from '@sokoban/core';

export const REJOIN_KEY = 'sokoban-online/rejoin';

/** Ce que le SDK Colyseus (0.18) expose pour sa reconnexion automatique. */
export interface ReconnectingRoom {
  reconnectionToken?: string;
  reconnection?: {
    enabled: boolean;
    maxRetries: number;
    minUptime: number;
    maxDelay: number;
    isReconnecting: boolean;
  };
}

/** Membres privés du SDK (0.18.10) pour relancer l'essai en attente ; absents : rien ne se passe. */
interface RetryInternals {
  retryTimeout?: ReturnType<typeof setTimeout>;
  retryReconnection?: () => void;
}

/** Essais espacés d'au plus 4 s : une soixantaine couvrent les 3 min de garde du serveur. */
export const REJOIN_MAX_DELAY_MS = 4000;
export const REJOIN_MAX_RETRIES = Math.ceil((RECONNECTION_SECONDS * 1000) / REJOIN_MAX_DELAY_MS) + 10;

export function tuneReconnection(room: ReconnectingRoom): void {
  const r = room.reconnection;
  if (!r) return;
  r.enabled = true;
  r.maxRetries = REJOIN_MAX_RETRIES;
  r.maxDelay = REJOIN_MAX_DELAY_MS;
  // Par défaut, pas de reconnexion si la coupure arrive dans les 5 s après l'entrée.
  r.minUptime = 0;
}

/** Deux relances forcées sont espacées d'au moins ça (focus, pageshow et visibilitychange arrivent ensemble). */
export const RETRY_NOW_GAP_MS = 2000;
const lastForced = new WeakMap<object, number>();

/** Retour sur la page pendant une reconnexion : l'essai en attente part maintenant. */
export function retryNow(room: ReconnectingRoom, now = Date.now()): boolean {
  const r = room as ReconnectingRoom & RetryInternals;
  if (!room.reconnection?.isReconnecting || typeof r.retryReconnection !== 'function') return false;
  if (now - (lastForced.get(room) ?? -Infinity) < RETRY_NOW_GAP_MS) return false;
  lastForced.set(room, now);
  if (r.retryTimeout !== undefined) clearTimeout(r.retryTimeout);
  r.retryReconnection();
  return true;
}

function defaultStorage(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

export function saveRejoin(token: string | undefined, now = Date.now(), storage: Storage | null = defaultStorage()): void {
  if (!token) return;
  try {
    storage?.setItem(REJOIN_KEY, JSON.stringify({ token, at: now }));
  } catch {
    // Stockage indisponible : pas de retour possible après un rechargement.
  }
}

export function clearRejoin(storage: Storage | null = defaultStorage()): void {
  try {
    storage?.removeItem(REJOIN_KEY);
  } catch {
    // Rien à faire.
  }
}

/** Jeton encore utilisable (le serveur garde la place RECONNECTION_SECONDS), sinon null. */
export function loadRejoin(now = Date.now(), storage: Storage | null = defaultStorage()): string | null {
  try {
    const raw = storage?.getItem(REJOIN_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as { token?: unknown; at?: unknown };
    if (typeof p.token !== 'string' || typeof p.at !== 'number') return null;
    if (now - p.at > RECONNECTION_SECONDS * 1000) return null;
    return p.token;
  } catch {
    return null;
  }
}
