// Connexion au serveur coop : création et entrée dans une salle, pseudo, codes et liens.
// Sans Phaser : testable sous Node (le matchmaker peut être remplacé par un faux).

import { Client, type Room } from '@colyseus/sdk';
import {
  COOP_ROOM_NAME,
  ERRORS,
  joinErrorMessage,
  MAX_NAME_LENGTH,
  ROOM_CODE_ALPHABET,
  COOP_DEFAULT_TIME_LIMIT_SEC,
  COOP_TIME_CHOICES_SEC,
  ROOM_CODE_LENGTH,
} from '@sokoban/core';
import type { CreateOptions, JoinOptions } from '@sokoban/core';

export const SERVER_URL: string = (import.meta.env.VITE_SERVER_URL as string | undefined) || 'ws://localhost:2567';

/** Le serveur gratuit peut mettre 30 à 60 s à se réveiller : on attend jusqu'à 70 s. */
export const CONNECT_TIMEOUT_MS = 70_000;

export const PSEUDO_KEY = 'sokoban-online/pseudo';
export const DEFAULT_NAME = 'Joueur';
/** Message affiché quand la salle se ferme sans qu'on l'ait quittée. */
export const CONNECTION_LOST = 'Connexion au serveur perdue';

/** Ce dont net.ts a besoin d'un client Colyseus (remplaçable dans les tests). */
export interface MatchmakerLike {
  create(roomName: string, options: CreateOptions): Promise<Room>;
  joinById(roomId: string, options: JoinOptions): Promise<Room>;
  reconnect?(reconnectionToken: string): Promise<Room>;
}

// --- Pseudo ------------------------------------------------------------------

export function cleanName(raw: string): string {
  const name = raw.trim().slice(0, MAX_NAME_LENGTH);
  return name.length > 0 ? name : DEFAULT_NAME;
}

function defaultStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Dernier pseudo saisi sur cet appareil ('' si aucun). */
export function loadPseudo(storage: Storage | null = defaultStorage()): string {
  try {
    return storage?.getItem(PSEUDO_KEY)?.slice(0, MAX_NAME_LENGTH) ?? '';
  } catch {
    return '';
  }
}

export function savePseudo(name: string, storage: Storage | null = defaultStorage()): void {
  try {
    storage?.setItem(PSEUDO_KEY, name.trim().slice(0, MAX_NAME_LENGTH));
  } catch {
    // Stockage indisponible : le pseudo ne sera simplement pas mémorisé.
  }
}

export const COOP_TIME_KEY = 'sokoban-online/coop-time';

/** Valeur texte d'un temps (formulaire, stockage) : « 600 », ou « none » pour sans limite. */
export function coopTimeValue(sec: number | null): string {
  return sec === null ? 'none' : String(sec);
}

/** Temps lu depuis sa valeur texte : « none » = sans limite (null) ; hors liste → 600 s. */
export function parseCoopTimeValue(raw: string | null | undefined): number | null {
  if (raw === 'none') return null;
  const n = Number(raw);
  return raw != null && raw !== '' && COOP_TIME_CHOICES_SEC.includes(n) ? n : COOP_DEFAULT_TIME_LIMIT_SEC;
}

/** Dernier temps choisi pour une salle coop sur cet appareil (600 s par défaut ; null = sans limite). */
export function loadCoopTime(storage: Storage | null = defaultStorage()): number | null {
  try {
    return parseCoopTimeValue(storage?.getItem(COOP_TIME_KEY));
  } catch {
    return COOP_DEFAULT_TIME_LIMIT_SEC;
  }
}

export function saveCoopTime(sec: number | null, storage: Storage | null = defaultStorage()): void {
  try {
    storage?.setItem(COOP_TIME_KEY, coopTimeValue(sec));
  } catch {
    // Stockage indisponible : le choix ne sera simplement pas mémorisé.
  }
}

/** Libellé français d'un temps de partie : « 10 min », « Sans limite ». */
export function coopTimeLabel(sec: number | null): string {
  return sec === null ? 'Sans limite' : `${sec / 60} min`;
}

// --- Codes et liens ------------------------------------------------------------

/** Majuscules, sans espaces : « ab c2d » → « ABC2D ». */
export function normalizeCode(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

export function isValidCode(code: string): boolean {
  return code.length === ROOM_CODE_LENGTH && [...code].every((c) => ROOM_CODE_ALPHABET.includes(c));
}

/** Lien d'invitation : `<origine><base>?salle=CODE`. */
export function roomLink(origin: string, base: string, code: string): string {
  const path = base.endsWith('/') ? base : `${base}/`;
  return `${origin}${path}?salle=${encodeURIComponent(code)}`;
}

/** Code demandé par l'URL (`?salle=CODE`), ou null. */
export function codeFromUrl(search: string): string | null {
  const raw = new URLSearchParams(search).get('salle');
  return raw ? normalizeCode(raw) : null;
}

// --- Délai -----------------------------------------------------------------------

/**
 * Rejette avec `message` si `promise` n'aboutit pas dans les `ms` millisecondes.
 * Un résultat arrivé trop tard est passé à `onLate` (pour quitter une salle obtenue après coup).
 */
export function withTimeout<T>(promise: Promise<T>, ms: number, message: string, onLate?: (value: T) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      reject(new Error(message));
    }, ms);
    promise.then(
      (value) => {
        if (expired) onLate?.(value);
        else {
          clearTimeout(timer);
          resolve(value);
        }
      },
      (err: unknown) => {
        if (expired) return;
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      },
    );
  });
}

// --- Salles ------------------------------------------------------------------------

let sharedClient: Client | null = null;

function defaultClient(): MatchmakerLike {
  sharedClient ??= new Client(SERVER_URL);
  return sharedClient as unknown as MatchmakerLike;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

const leaveLate = (room: Room): void => {
  void room.leave().catch(() => {});
};

export async function createRoom(opts: CreateOptions, client: MatchmakerLike = defaultClient()): Promise<Room> {
  const options: CreateOptions = { ...opts, name: cleanName(opts.name) };
  try {
    return await withTimeout(client.create(COOP_ROOM_NAME, options), CONNECT_TIMEOUT_MS, ERRORS.connectionFailed, leaveLate);
  } catch (err) {
    throw new Error(joinErrorMessage(errorText(err)));
  }
}

/**
 * Rejette avec un message français (« Salle introuvable », « Salle pleine ou partie déjà en cours »…).
 * `player` : le pseudo seul, ou le pseudo et l'avatar.
 */
export async function joinRoom(code: string, player: string | JoinOptions, client: MatchmakerLike = defaultClient()): Promise<Room> {
  const roomId = normalizeCode(code);
  if (!isValidCode(roomId)) throw new Error(ERRORS.roomNotFound);
  const opts: JoinOptions = typeof player === 'string' ? { name: player } : player;
  try {
    return await withTimeout(
      client.joinById(roomId, { ...opts, name: cleanName(opts.name) }),
      CONNECT_TIMEOUT_MS,
      ERRORS.connectionFailed,
      leaveLate,
    );
  } catch (err) {
    throw new Error(joinErrorMessage(errorText(err)));
  }
}

/** Retour dans sa salle avec un jeton gardé (onglet rechargé, connexion perdue). */
export async function reconnectRoom(token: string, client: MatchmakerLike = defaultClient()): Promise<Room> {
  if (!client.reconnect) throw new Error(ERRORS.connectionFailed);
  try {
    return await withTimeout(client.reconnect(token), CONNECT_TIMEOUT_MS, ERRORS.connectionFailed, leaveLate);
  } catch {
    throw new Error('La partie n’est plus disponible.');
  }
}
