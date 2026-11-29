// Partie en ligne : le serveur fait tourner le moteur, on envoie les intentions et on suit
// les messages 'state'. Aucun tick local (les déplacements sont animés par BoardView).

import { COOP_DEFAULT_TIME_LIMIT_SEC, createState } from '@sokoban/core';
import type { Dir, GameState, IntentMessage, LevelDef, StateMessage } from '@sokoban/core';
import type { ChangeListener, Session } from './Session';

/** Ce que RemoteSession utilise d'une salle (Room du SDK, RoomLink ou faux pour les tests). */
export interface MessageChannel {
  send(type: string, payload?: unknown): void;
  onMessage(type: string, cb: (payload: any) => void): () => void;
}

export class RemoteSession implements Session {
  private current: GameState;
  /** Dernière direction envoyée (undefined : rien envoyé encore). */
  private sentDir: Dir | null | undefined = undefined;
  /** Dernier numéro d'intention envoyé (une session = un niveau : repart de 0 à chaque 'level'). */
  private seq = 0;
  private readonly listeners = new Set<ChangeListener>();
  private readonly offState: () => void;

  /** `localPlayer` = -1 : spectateur (voit la partie sans contrôler personne). */
  constructor(
    private readonly room: MessageChannel,
    readonly level: LevelDef,
    readonly localPlayer: number,
    playerCount: number = Math.max(1, localPlayer + 1),
  ) {
    const count = Math.min(4, Math.max(1, Math.floor(playerCount))) as 1 | 2 | 3 | 4;
    // Même état de départ que le serveur, en attendant son premier 'state'.
    this.current = createState(level, count, level.timeLimitSec ?? COOP_DEFAULT_TIME_LIMIT_SEC);
    this.offState = room.onMessage('state', (msg: StateMessage) => this.receive(msg));
  }

  get state(): GameState {
    return this.current;
  }

  get spectator(): boolean {
    return this.localPlayer < 0;
  }

  setIntent(dir: Dir | null): void {
    if (this.spectator || dir === this.sentDir) return;
    this.sentDir = dir;
    const msg: IntentMessage = { dir, seq: ++this.seq };
    this.room.send('intent', msg);
  }

  /** Rien à simuler : l'interpolation des déplacements est faite par les tweens du plateau. */
  update(_deltaMs: number): void {}

  onChange(cb: ChangeListener): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  /** En ligne, « recommencer » est un vote. */
  restart(): void {
    this.room.send('restartVote', {});
  }

  dispose(): void {
    this.offState();
    this.listeners.clear();
  }

  private receive(msg: StateMessage): void {
    const state = msg?.state;
    // Message d'une autre partie (redémarrage à un nombre de joueurs différent) : ignoré.
    if (!state || state.players.length !== this.current.players.length) return;
    this.current = state;
    const events = msg.events ?? [];
    for (const cb of [...this.listeners]) cb(state, events);
  }
}
