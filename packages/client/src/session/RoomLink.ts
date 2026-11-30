// Lien durable avec une salle coop, partagé par la salle d'attente et la partie.
// Il s'abonne une seule fois à tous les messages du serveur (aucun message perdu entre deux
// scènes Phaser), mémorise le dernier 'lobby' et redistribue aux abonnés du moment.

import { AVATAR_PRESETS, sanitizeAvatar } from '@sokoban/core';
import type { AvatarConfig, LevelMessage, LobbyMessage, LobbyPlayer } from '@sokoban/core';
import type { MessageChannel } from './RemoteSession';
import { clearRejoin, retryNow, saveRejoin, tuneReconnection, type ReconnectingRoom } from './rejoin';

type LeaveCallback = (code: number, reason?: string) => void;

/** Ce que RoomLink utilise d'une Room du SDK Colyseus. */
export interface RoomLike extends ReconnectingRoom {
  readonly roomId: string;
  send(type: string, payload?: unknown): void;
  onMessage(type: string, cb: (payload: any) => void): () => void;
  leave(consented?: boolean): Promise<number>;
  onLeave: Signal<LeaveCallback>;
  /** Coupure : le SDK tente de se reconnecter tout seul. */
  onDrop?: Signal<LeaveCallback>;
  onReconnect?: Signal<() => void>;
}

/** Forme des évènements du SDK (`room.onLeave(cb)`, `room.onLeave.remove(cb)`). */
type Signal<F> = ((cb: F) => unknown) & { remove(cb: F): void };

export const SERVER_MESSAGES = ['lobby', 'level', 'state', 'tick', 'votes', 'notEnoughPlayers', 'error'] as const;
export type ServerMessageType = (typeof SERVER_MESSAGES)[number];

export class RoomLink implements MessageChannel {
  /** Dernier état de la salle d'attente reçu. */
  lobby: LobbyMessage | null = null;
  /** Dernier départ de partie reçu. */
  level: LevelMessage | null = null;
  /** Où en est la salle d'après les derniers messages ('level' → partie, 'lobby' → salle d'attente). */
  phase: 'lobby' | 'playing' = 'lobby';
  closed = false;
  private leaving = false;
  private readonly handlers = new Map<string, Set<(payload: any) => void>>();
  private readonly closedListeners = new Set<(code: number) => void>();
  private readonly offs: (() => void)[] = [];
  private readonly onRoomLeave: LeaveCallback;
  private readonly connectionListeners = new Set<(connected: boolean) => void>();
  private readonly onRoomDrop = (): void => this.emitConnection(false);
  private readonly onRoomReconnect = (): void => {
    saveRejoin(this.room.reconnectionToken);
    this.emitConnection(true);
  };
  /** Page de nouveau visible (retour d'une autre appli ou d'un autre onglet) : on réessaie tout de suite. */
  private readonly onPageBack = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      // Départ : le jeton est daté de maintenant (la place est gardée à partir de la coupure).
      saveRejoin(this.room.reconnectionToken);
      return;
    }
    retryNow(this.room);
  };

  constructor(readonly room: RoomLike) {
    for (const type of SERVER_MESSAGES) {
      this.offs.push(
        room.onMessage(type, (payload: unknown) => {
          if (type === 'lobby') {
            this.lobby = payload as LobbyMessage;
            this.phase = 'lobby';
          } else if (type === 'level') {
            this.level = payload as LevelMessage;
            this.phase = 'playing';
          }
          this.emit(type, payload);
        }),
      );
    }
    this.onRoomLeave = (code) => {
      this.closed = true;
      this.watchPage(false);
      if (this.leaving) return;
      for (const cb of [...this.closedListeners]) cb(code);
    };
    room.onLeave(this.onRoomLeave);
    room.onDrop?.(this.onRoomDrop);
    room.onReconnect?.(this.onRoomReconnect);
    tuneReconnection(room);
    saveRejoin(room.reconnectionToken);
    this.watchPage(true);
  }

  private watchPage(on: boolean): void {
    if (typeof window === 'undefined') return;
    const method = on ? 'addEventListener' : 'removeEventListener';
    for (const type of ['pageshow', 'online', 'focus', 'pagehide']) window[method](type, this.onPageBack);
    document[method]('visibilitychange', this.onPageBack);
  }

  /** Coupure (false) puis reconnexion automatique réussie (true). */
  onConnection(cb: (connected: boolean) => void): () => void {
    this.connectionListeners.add(cb);
    return () => {
      this.connectionListeners.delete(cb);
    };
  }

  private emitConnection(connected: boolean): void {
    if (this.leaving) return;
    for (const cb of [...this.connectionListeners]) cb(connected);
  }

  /** Code de la salle (5 caractères). */
  get code(): string {
    return this.lobby?.code ?? this.room.roomId;
  }

  send(type: string, payload?: unknown): void {
    if (this.closed || this.leaving) return;
    this.room.send(type, payload);
  }

  onMessage(type: string, cb: (payload: any) => void): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(cb);
    return () => {
      set.delete(cb);
    };
  }

  /** Fin de la salle non demandée (serveur arrêté, reconnexion impossible…). */
  onClosed(cb: (code: number) => void): () => void {
    this.closedListeners.add(cb);
    return () => {
      this.closedListeners.delete(cb);
    };
  }

  /** Quitte la salle volontairement (aucun onClosed n'est signalé). */
  async leave(): Promise<void> {
    if (this.leaving) return;
    this.leaving = true;
    // Départ voulu : pas de retour automatique dans cette salle.
    clearRejoin();
    this.watchPage(false);
    this.handlers.clear();
    this.closedListeners.clear();
    this.connectionListeners.clear();
    try {
      await this.room.leave();
    } catch {
      // Déjà fermée : rien à faire.
    } finally {
      for (const off of this.offs) off();
      this.room.onLeave.remove(this.onRoomLeave);
      this.room.onDrop?.remove(this.onRoomDrop);
      this.room.onReconnect?.remove(this.onRoomReconnect);
      this.closed = true;
    }
  }

  private emit(type: string, payload: unknown): void {
    for (const cb of [...(this.handlers.get(type) ?? [])]) cb(payload);
  }
}

/** Joueurs connectés par emplacement croissant : c'est l'ordre des joueurs de la partie. */
export function lobbyOrder(lobby: LobbyMessage): LobbyPlayer[] {
  return lobby.players.filter((p) => p.connected).sort((a, b) => a.index - b.index);
}

/** Pseudo de chaque joueur de la partie : envoyés par le serveur, sinon déduits de la salle. */
export function gamePlayerNames(
  level: Omit<LevelMessage, 'names' | 'avatars' | 'powers'> & { names?: readonly string[] },
  lobby: LobbyMessage | null,
): string[] {
  const order = lobby ? lobbyOrder(lobby) : [];
  return Array.from(
    { length: level.playerCount },
    (_, i) => level.names?.[i] ?? order[i]?.name ?? `Joueur ${i + 1}`,
  );
}

/**
 * Personnage de chaque joueur de la partie : envoyés par le serveur, sinon ceux de la salle,
 * sinon le personnage tout fait de sa place. Toujours validés (serveur d'une autre version).
 */
export function gamePlayerAvatars(
  level: Pick<LevelMessage, 'playerCount'> & { avatars?: readonly unknown[] },
  lobby: LobbyMessage | null,
): AvatarConfig[] {
  const order = lobby ? lobbyOrder(lobby) : [];
  return Array.from({ length: level.playerCount }, (_, i) => {
    const fallback = AVATAR_PRESETS[i % AVATAR_PRESETS.length]!.avatar;
    return sanitizeAvatar(level.avatars?.[i] ?? order[i]?.avatar, fallback);
  });
}
