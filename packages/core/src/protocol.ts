// Protocole réseau de la salle coopérative, partagé par le client et le serveur.
// Les messages circulent en JSON simple (pas de synchronisation @colyseus/schema).

import type { AvatarConfig } from './avatar';
import type { Dir, GameEvent, GameState, PowerId } from './types';

/** Nom de la salle Colyseus. */
export const COOP_ROOM_NAME = 'coop';

/** Caractères des codes de salle : sans I, L, O, 0 ni 1 (trop faciles à confondre). */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 5;

/** Longueur maximale d'un pseudo (tronqué au-delà). */
export const MAX_NAME_LENGTH = 16;

/** Temps proposés à l'hôte à la création d'une salle coop (secondes ; `null` = sans limite). */
export const COOP_TIME_CHOICES_SEC: readonly (number | null)[] = [180, 300, 600, 1200, null];

/** Temps par défaut d'une partie coop (10 min). */
export const COOP_DEFAULT_TIME_LIMIT_SEC = 600;

/** Délai entre « pas assez de joueurs » et le redémarrage automatique. */
export const NOT_ENOUGH_PLAYERS_RESTART_MS = 3000;

/**
 * Fenêtre de reconnexion après une coupure (salle d'attente ou partie) : 3 min, le temps de
 * répondre à un message dans une autre appli. Pendant ce temps, le joueur absent reste immobile.
 */
export const RECONNECTION_SECONDS = 180;

/** Options de `client.create('coop', …)`. */
export interface CreateOptions {
  size: 2 | 3 | 4;
  name: string;
  /** Nombre de niveaux principaux débloqués par l'hôte (main/001 à main/NNN). */
  unlockedMain: number;
  /** Temps de la partie choisi par l'hôte (valeur de COOP_TIME_CHOICES_SEC ; sinon 600). */
  timeLimitSec?: number | null;
  /** Personnage de l'hôte (validé par sanitizeAvatar ; absent ou invalide → personnage tout fait). */
  avatar?: AvatarConfig;
}

/** Options de `client.joinById(code, …)`. */
export interface JoinOptions {
  name: string;
  /** Personnage du joueur (validé par sanitizeAvatar ; absent ou invalide → personnage tout fait). */
  avatar?: AvatarConfig;
}

// --- client → serveur ------------------------------------------------------

export interface ChooseLevelMessage {
  levelId: string;
}
export type StartMessage = Record<string, never>;
export interface IntentMessage {
  /** Direction maintenue (null : relâchée). Ignorée quand `power` est un pouvoir. */
  dir: Dir | null;
  /**
   * Pouvoir à utiliser une fois (dans la direction où le joueur regarde). Le message est alors
   * une action seule : la direction maintenue ne change pas. Absent ou null : simple direction.
   * Une valeur inconnue fait ignorer tout le message.
   */
  power?: PowerId | null;
  /**
   * Numéro de l'intention : entier >= 1, strictement croissant par client (repart de 1 à chaque
   * message 'level'). Le serveur ignore tout message dont le `seq` n'est pas supérieur au dernier reçu.
   */
  seq: number;
}
export type RestartVoteMessage = Record<string, never>;

// --- serveur → client ------------------------------------------------------

export interface LobbyPlayer {
  /** Emplacement dans la salle (0 à 3). */
  index: number;
  name: string;
  connected: boolean;
  /** Personnage du joueur (déjà validé par le serveur). */
  avatar: AvatarConfig;
}

export interface LobbyMessage {
  code: string;
  size: number;
  hostIndex: number;
  players: LobbyPlayer[];
  levelId: string;
  /** Temps choisi par l'hôte (secondes ; `null` = sans limite). */
  timeLimitSec: number | null;
  /** Emplacement du destinataire (chaque joueur reçoit son propre message). */
  yourIndex: number;
}

export interface LevelMessage {
  levelId: string;
  playerCount: number;
  /** Index du joueur local dans `GameState.players`, ou -1 s'il est spectateur (hors de la partie). */
  yourIndex: number;
  /** Pseudos des joueurs de la partie, par index dans `GameState.players`. */
  names: string[];
  /** Personnages des joueurs de la partie, par index dans `GameState.players`. */
  avatars: AvatarConfig[];
  /** Pouvoirs débloqués par l'hôte pour cette partie (ceux de `GameState.powers`). */
  powers: PowerId[];
}

export interface StateMessage {
  state: GameState;
  events: GameEvent[];
  /**
   * `acks[i]` = plus grand `seq` du joueur i dont l'effet est pris en compte par l'état envoyé
   * (0 si aucun). Règle exacte : un message reçu entre deux ticks est acquitté au tick suivant,
   * sauf si une entrée en attente (direction non nulle ou pouvoir, voir `InputBuffer`) n'a pas pu
   * être consommée (recharge, glissade) : tant qu'elle attend, `acks[i]` reste à `seq - 1` de la
   * plus ancienne entrée en attente. Ne décroît jamais ;
   * remis à 0 à chaque (re)démarrage de niveau. Un client peut donc rejouer localement
   * les intentions de `seq > acks[i]`. Conséquence côté client : après un recalage sur un état
   * serveur, la dernière intention de `seq <= acks[i]` reste la direction maintenue du joueur
   * (elle n'est pas « consommée » au sens d'effacée) ; seules les intentions de `seq > acks[i]`
   * sont rejouées. Un pouvoir accusé, lui, a été utilisé (ou a échoué) : il n'est plus rejoué.
   */
  acks: number[];
}

/**
 * Tick où seul le temps a changé (personne ne bouge, aucun événement) : le serveur envoie ce
 * message, bien plus court, au lieu d'un 'state'. L'état correspondant est le dernier état reçu
 * avec ces `tick` et `ticksLeft` (voir `applyTick`). Un client qui arrive en cours de partie
 * reçoit d'abord un 'state' complet.
 */
export interface TickMessage {
  tick: number;
  ticksLeft: number | null;
  acks: number[];
}

/** Vrai si `next` ne diffère de `prev` que par `tick` et `ticksLeft` (un TickMessage suffit). */
export function onlyClockChanged(prev: GameState, next: GameState): boolean {
  if (prev.status !== next.status) return false;
  const strip = (s: GameState): string => JSON.stringify({ ...s, tick: 0, ticksLeft: 0 });
  return strip(prev) === strip(next);
}

/** État décrit par un TickMessage, à partir du dernier état reçu. */
export function applyTick(prev: GameState, msg: TickMessage): GameState {
  return { ...prev, tick: msg.tick, ticksLeft: msg.ticksLeft };
}

export interface VotesMessage {
  count: number;
  needed: number;
}

export type NotEnoughPlayersMessage = Record<string, never>;

export interface ErrorMessage {
  message: string;
}

/** Messages d'erreur (en français) envoyés par le serveur ou affichés par le client. */
export const ERRORS = {
  notHostStart: "Seul l'hôte peut lancer la partie",
  notHostChoose: "Seul l'hôte peut choisir le niveau",
  levelLocked: 'Niveau non débloqué',
  levelUnknown: 'Niveau introuvable',
  levelTooSmall: "Ce niveau n'a pas assez de départs pour tous les joueurs",
  notEnoughToStart: 'Il faut au moins 2 joueurs pour lancer la partie',
  roomFull: 'Salle pleine',
  gameInProgress: 'Partie déjà en cours',
  roomFullOrInProgress: 'Salle pleine ou partie déjà en cours',
  roomNotFound: 'Salle introuvable',
  connectionFailed: 'Connexion au serveur impossible',
  invalidOptions: 'Options de salle invalides',
} as const;

/**
 * Traduit l'erreur d'un `joinById` raté en message français.
 * Le matchmaker Colyseus répond « room "X" not found » pour une salle inexistante et
 * « room "X" is locked » pour une salle pleine ou en partie (les deux sont verrouillées) ;
 * les refus émis par la salle elle-même sont déjà en français et sont repris tels quels ;
 * toute autre erreur (serveur injoignable, réseau coupé…) devient « Connexion au serveur impossible ».
 */
export function joinErrorMessage(message: string): string {
  if (/not found/i.test(message)) return ERRORS.roomNotFound;
  if (/is locked/i.test(message)) return ERRORS.roomFullOrInProgress;
  if (/already full/i.test(message)) return ERRORS.roomFull;
  if ((Object.values(ERRORS) as string[]).includes(message)) return message;
  return ERRORS.connectionFailed;
}
