// Partie en ligne : le serveur fait tourner le moteur et fait foi. On lui envoie les intentions
// (numérotées) et on suit ses messages 'state'. Pour que le joueur local réponde sans attendre
// l'aller-retour réseau, `state` est une prédiction : le dernier état serveur avancé de quelques
// ticks en rejouant les intentions locales pas encore accusées (voir prediction.ts). Chaque
// nouvel état serveur recale la prédiction (le serveur l'emporte toujours). Les autres joueurs
// sont exposés à part, interpolés entre états serveur reçus (`othersView`).

import { COOP_DEFAULT_TIME_LIMIT_SEC, createState, TICK_MS } from '@sokoban/core';
import type { Dir, GameEvent, GameState, IntentMessage, LevelDef, StateMessage } from '@sokoban/core';
import type { ChangeListener, Session } from './Session';
import { estimateAheadTicks, predict, type PendingIntent } from './prediction';

/** Ce que RemoteSession utilise d'une salle (Room du SDK, RoomLink ou faux pour les tests). */
export interface MessageChannel {
  send(type: string, payload?: unknown): void;
  onMessage(type: string, cb: (payload: any) => void): () => void;
}

/** Horloge en ms (performance.now() par défaut, injectée dans les tests). */
export type Clock = () => number;

/** Position (éventuellement fractionnaire) d'un joueur distant, en cases. */
export interface OtherView {
  id: number;
  x: number;
  y: number;
}

/** Rattrapage maximal de ticks locaux par update (comme LocalSession). */
const MAX_TICKS_PER_UPDATE = 5;
/** Avance maximale de la prédiction (serveur muet : elle finit par s'arrêter). */
const MAX_AHEAD_TICKS = 12;
/** RTT supposé avant la première mesure. */
const INITIAL_RTT_MS = 100;
/** Poids d'une nouvelle mesure dans la moyenne glissante du RTT. */
const RTT_ALPHA = 0.2;
/** Retard d'affichage des autres joueurs sur les états serveur reçus. */
export const INTERPOLATION_DELAY_MS = 100;
/** Durée d'historique gardée pour l'interpolation. */
const SNAPSHOT_HISTORY_MS = 1000;

interface Snapshot {
  at: number;
  players: OtherView[];
}

const defaultClock: Clock = () => performance.now();

export class RemoteSession implements Session {
  /** Dernier état reçu du serveur (fait foi). */
  private server: GameState;
  /** État affiché : `server` prédit de `aheadTicks` ticks (spectateur : `server` tel quel). */
  private current: GameState;
  /** Un état serveur a-t-il déjà été reçu ? Avant, pas de prédiction (état de départ brut). */
  private synced = false;
  /** Dernière direction envoyée (undefined : rien envoyé encore). */
  private sentDir: Dir | null | undefined = undefined;
  /** Dernier numéro d'intention envoyé (une session = un niveau : repart de 0 à chaque 'level'). */
  private seq = 0;
  /** Intentions envoyées et pas encore accusées (seq croissants). */
  private pending: PendingIntent[] = [];
  /** Direction de la dernière intention accusée : toujours maintenue côté serveur. */
  private ackedHeld: Dir | null = null;
  private rtt = INITIAL_RTT_MS;
  private aheadTicks = 0;
  private accMs = 0;
  private snapshots: Snapshot[] = [];
  private readonly listeners = new Set<ChangeListener>();
  private readonly offState: () => void;

  /** `localPlayer` = -1 : spectateur (voit la partie sans contrôler personne). */
  constructor(
    private readonly room: MessageChannel,
    readonly level: LevelDef,
    readonly localPlayer: number,
    playerCount: number = Math.max(1, localPlayer + 1),
    private readonly clock: Clock = defaultClock,
  ) {
    const count = Math.min(4, Math.max(1, Math.floor(playerCount))) as 1 | 2 | 3 | 4;
    // Même état de départ que le serveur, en attendant son premier 'state'.
    this.server = createState(level, count, level.timeLimitSec ?? COOP_DEFAULT_TIME_LIMIT_SEC);
    this.current = this.server;
    this.offState = room.onMessage('state', (msg: StateMessage) => this.receive(msg));
  }

  get state(): GameState {
    return this.current;
  }

  get spectator(): boolean {
    return this.localPlayer < 0;
  }

  /** RTT estimé (moyenne glissante), en ms. */
  get rttMs(): number {
    return this.rtt;
  }

  /** Nombre d'intentions envoyées pas encore accusées. */
  get pendingCount(): number {
    return this.pending.length;
  }

  setIntent(dir: Dir | null): void {
    if (this.spectator || dir === this.sentDir) return;
    this.sentDir = dir;
    const msg: IntentMessage = { dir, seq: ++this.seq };
    this.pending.push({ seq: msg.seq, dir, sentAt: this.clock() });
    this.room.send('intent', msg);
    if (this.synced) this.repredict([]);
  }

  /** Avance la prédiction locale d'un tick toutes les TICK_MS (5 au plus par appel). */
  update(deltaMs: number): void {
    if (this.spectator || !this.synced || this.server.status !== 'playing') {
      this.accMs = 0;
      return;
    }
    this.accMs += Math.max(0, deltaMs);
    let ticks = Math.floor(this.accMs / TICK_MS);
    this.accMs -= ticks * TICK_MS;
    if (ticks > MAX_TICKS_PER_UPDATE) ticks = MAX_TICKS_PER_UPDATE; // surplus jeté
    const ahead = Math.min(MAX_AHEAD_TICKS, this.aheadTicks + ticks);
    if (ahead === this.aheadTicks) return;
    this.aheadTicks = ahead;
    this.repredict([]);
  }

  /**
   * Positions des joueurs autres que le joueur local (tous en spectateur), interpolées entre
   * les états serveur reçus, `INTERPOLATION_DELAY_MS` en retard sur `nowMs` (même horloge que
   * celle de la session). Avant le premier état reçu : positions de départ. Pas d'extrapolation.
   */
  othersView(nowMs: number): OtherView[] {
    const snaps = this.snapshots;
    if (snaps.length === 0) return this.othersOf(this.server);
    const t = nowMs - INTERPOLATION_DELAY_MS;
    const first = snaps[0]!;
    const last = snaps[snaps.length - 1]!;
    if (t <= first.at) return first.players.map((p) => ({ ...p }));
    if (t >= last.at) return last.players.map((p) => ({ ...p }));
    let i = 1;
    while (snaps[i]!.at < t) i++;
    const a = snaps[i - 1]!;
    const b = snaps[i]!;
    const k = b.at > a.at ? (t - a.at) / (b.at - a.at) : 1;
    return b.players.map((pb) => {
      const pa = a.players.find((p) => p.id === pb.id) ?? pb;
      return { id: pb.id, x: pa.x + (pb.x - pa.x) * k, y: pa.y + (pb.y - pa.y) * k };
    });
  }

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
    if (!state || state.players.length !== this.server.players.length) return;
    const now = this.clock();
    this.server = state;
    this.synced = true;
    this.pushSnapshot(now, state);

    if (this.spectator) {
      this.current = state;
      this.emit(msg.events ?? []);
      return;
    }

    // Les intentions accusées ne sont plus rejouées ; la dernière reste la direction maintenue.
    const ack = msg.acks?.[this.localPlayer] ?? 0;
    let lastAcked: PendingIntent | undefined;
    while (this.pending.length > 0 && this.pending[0]!.seq <= ack) lastAcked = this.pending.shift();
    if (lastAcked) {
      this.ackedHeld = lastAcked.dir;
      const sample = now - lastAcked.sentAt;
      if (Number.isFinite(sample) && sample >= 0) this.rtt += RTT_ALPHA * (sample - this.rtt);
    }
    this.aheadTicks = estimateAheadTicks(this.rtt);
    this.repredict(msg.events ?? []);
  }

  private repredict(events: GameEvent[]): void {
    // Le serveur n'envoie pas les intentions des autres : on les suppose relâchées.
    const othersHeld = this.server.players.map(() => null);
    this.current = predict(
      this.level,
      this.server,
      this.localPlayer,
      this.pending,
      othersHeld,
      this.aheadTicks,
      this.ackedHeld,
    );
    this.emit(events);
  }

  private othersOf(state: GameState): OtherView[] {
    return state.players.filter((p) => p.id !== this.localPlayer).map((p) => ({ id: p.id, x: p.x, y: p.y }));
  }

  private pushSnapshot(at: number, state: GameState): void {
    this.snapshots.push({ at, players: this.othersOf(state) });
    // Au moins deux états, et pas plus d'une seconde d'historique.
    while (this.snapshots.length > 2 && this.snapshots[0]!.at < at - SNAPSHOT_HISTORY_MS) this.snapshots.shift();
  }

  private emit(events: GameEvent[]): void {
    const state = this.current;
    for (const cb of [...this.listeners]) cb(state, events);
  }
}
