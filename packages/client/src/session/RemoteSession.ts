// Partie en ligne : le serveur fait tourner le moteur et fait foi. On lui envoie les intentions
// (numérotées) et on suit ses messages 'state'. Pour que le joueur local réponde sans attendre
// l'aller-retour réseau, `state` est une prédiction : le dernier état serveur avancé de quelques
// ticks en rejouant les intentions locales pas encore accusées (voir prediction.ts). Chaque
// nouvel état serveur recale la prédiction (le serveur l'emporte toujours). Les autres joueurs
// sont exposés à part, interpolés entre états serveur reçus (`othersView`).

import { applyTick, COOP_DEFAULT_TIME_LIMIT_SEC, createState, TICK_MS } from '@sokoban/core';
import type { Dir, GameEvent, GameState, IntentMessage, LevelDef, PowerId, StateMessage, TickMessage } from '@sokoban/core';
import type { ChangeListener, Session } from './Session';
import { MAX_ESTIMATED_AHEAD_TICKS, predict, type PendingIntent } from './prediction';
import { forcedMoveMs, moveDurationMs, Track } from '../render/motion';
import { forcedMovers } from '../render/terrainLook';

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
const MAX_AHEAD_TICKS = 18;
/** RTT supposé avant la première mesure. */
const INITIAL_RTT_MS = 100;
/** Le RTT estimé est le minimum des dernières mesures valides. */
const RTT_WINDOW = 8;
/** Une mesure plus vieille que ça est oubliée à l'arrivée d'une nouvelle (la plus récente reste). */
const RTT_SAMPLE_MAX_AGE_MS = 3000;
/** Nombre d'états récents servant à estimer la ligne d'arrivée sans gigue (1 s). */
const ARRIVAL_WINDOW = 20;
/**
 * Retard maximal d'un état sur la ligne d'arrivée compensé dans l'avance : au-delà, on suppose
 * un serveur qui a pris du retard (pause) plutôt qu'un paquet retardé.
 */
const MAX_LATE_COMPENSATION_MS = 2 * TICK_MS;
/** Retard d'affichage des autres joueurs sur les états serveur reçus. */
export const INTERPOLATION_DELAY_MS = 100;
/**
 * Âge maximal de la date d'un état sur la ligne d'arrivée. Des états reçus en rafale (onglet ou
 * réseau bloqué un moment) gardent ainsi leurs dates d'origine et se rejouent dans l'ordre, au
 * lieu de partir tous au même instant (glisse bien trop rapide, puis retour en arrière).
 */
const MAX_ANCHOR_AGE_MS = 500;
/** Glisse d'un saut de téléporteur d'un autre joueur (comme BoardView). */
const REMOTE_TELEPORT_MS = 260;

/** Intention envoyée : `expectWait` si la recharge prédite devait la retarder côté serveur. */
interface SentIntent extends PendingIntent {
  expectWait: boolean;
}

/** Mesure datée (ms, horloge de la session). */
interface Sample {
  ms: number;
  at: number;
}

/**
 * Autre joueur affiché : ses pas, vus dans les états serveur, sont rejoués avec la même glisse
 * que le joueur local (durée du pas, léger retard en marche continue), INTERPOLATION_DELAY_MS
 * plus tard. Interpoler directement entre deux états (50 ms) le ferait traverser la case en un
 * tick puis attendre deux ticks : une marche saccadée.
 */
interface OtherTrack {
  track: Track;
  /** Pas reçus pas encore montrés : case, durée, instant (ms) de début et saut voulu. */
  queue: { x: number; y: number; duration: number; at: number; far: boolean; forced: boolean }[];
  /** Dernière case reçue. */
  x: number;
  y: number;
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
  /** Intentions envoyées et pas encore accusées (seq croissants, atTick non décroissants). */
  private pending: SentIntent[] = [];
  /** Direction de la dernière intention de direction accusée : toujours maintenue côté serveur. */
  private ackedHeld: Dir | null = null;
  /**
   * Dernières mesures de RTT valides (ms), au plus RTT_WINDOW : délai entre l'envoi d'une
   * intention et la réception de son accusé. Chacune inclut l'attente du tick serveur suivant.
   */
  private rttSamples: Sample[] = [];
  /** Mêmes mesures, l'accusé étant daté par la ligne d'arrivée des états (sans gigue au retour). */
  private leadSamples: Sample[] = [];
  /** Écarts récents (réception - tick * TICK_MS) : leur minimum donne la ligne d'arrivée des états. */
  private arrivals: number[] = [];
  /**
   * Avance de `current` sur `server`, en ms : l'horizon prédit est server.tick + aheadTicks,
   * avec aheadTicks = floor(leadMs / TICK_MS). La partie fractionnaire est la phase du tick
   * local suivant (elle avance avec le temps entre deux états serveur).
   */
  private leadMs = 0;
  /** Instant (horloge de la session) auquel `leadMs` a été calculé ; l'avance croît ensuite avec le temps. */
  private leadAt = 0;
  /** Autres joueurs (tous en spectateur), par id. */
  private readonly others = new Map<number, OtherTrack>();
  /** Un état serveur a-t-il déjà placé les autres joueurs ? */
  private othersSynced = false;
  /**
   * Un nouveau 'level' est arrivé : cette session appartient à la partie précédente (la scène
   * va être relancée, peut-être tard si l'onglet est masqué) ; ses 'state' suivants sont ignorés.
   */
  private stale = false;
  private readonly listeners = new Set<ChangeListener>();
  private readonly offState: () => void;
  private readonly offTick: () => void;
  private readonly offLevel: () => void;

  /** `localPlayer` = -1 : spectateur (voit la partie sans contrôler personne). */
  constructor(
    private readonly room: MessageChannel,
    readonly level: LevelDef,
    readonly localPlayer: number,
    playerCount: number = Math.max(1, localPlayer + 1),
    private readonly clock: Clock = defaultClock,
    /** Temps choisi par l'hôte (null = sans limite), pour l'état de départ avant le premier 'state'. */
    timeLimitSec: number | null = COOP_DEFAULT_TIME_LIMIT_SEC,
    /** Pouvoirs de la partie (message 'level'), pour l'état de départ avant le premier 'state'. */
    powers: readonly PowerId[] = [],
  ) {
    const count = Math.min(4, Math.max(1, Math.floor(playerCount))) as 1 | 2 | 3 | 4;
    // Même état de départ que le serveur, en attendant son premier 'state'.
    this.server = createState(level, count, timeLimitSec, powers);
    this.current = this.server;
    this.offState = room.onMessage('state', (msg: StateMessage) => this.receive(msg));
    // Tick sans changement : le dernier état avec le nouveau temps (rien à faire avant le premier état).
    this.offTick = room.onMessage('tick', (msg: TickMessage) => {
      if (!this.synced || typeof msg?.tick !== 'number') return;
      this.receive({ state: applyTick(this.server, msg), events: [], acks: msg.acks });
    });
    this.offLevel = room.onMessage('level', () => {
      this.stale = true;
    });
  }

  get state(): GameState {
    return this.current;
  }

  /** Dernier état reçu du serveur : chrono et statut affichés viennent de lui. */
  get serverState(): GameState {
    return this.server;
  }

  /** Horloge de la session (ms) : celle à passer à `othersView` et au rendu. */
  now(): number {
    return this.clock();
  }

  get spectator(): boolean {
    return this.localPlayer < 0;
  }

  /** RTT estimé (minimum des dernières mesures valides), en ms. */
  get rttMs(): number {
    return this.rttSamples.length > 0 ? Math.min(...this.rttSamples.map((s) => s.ms)) : INITIAL_RTT_MS;
  }

  /** Ticks d'avance de l'état prédit sur le dernier état serveur. */
  get aheadTicks(): number {
    return Math.floor(this.leadMs / TICK_MS);
  }

  /** Tick de l'état prédit (horizon). */
  get horizonTick(): number {
    return this.server.tick + this.aheadTicks;
  }

  /** Nombre d'intentions envoyées pas encore accusées. */
  get pendingCount(): number {
    return this.pending.length;
  }

  setIntent(dir: Dir | null): void {
    if (this.spectator || dir === this.sentDir) return;
    this.sentDir = dir;
    this.send({ dir, seq: ++this.seq });
  }

  /**
   * Pouvoir : envoyé une fois (jamais dédoublonné, ce n'est pas un état maintenu). Le message
   * porte aussi la direction maintenue, que le serveur ignore pour une action.
   */
  usePower(power: PowerId): void {
    if (this.spectator) return;
    this.send({ dir: this.sentDir ?? null, power, seq: ++this.seq });
  }

  /** Pas de retour arrière en coop (section 6.5). */
  undo(): boolean {
    return false;
  }

  private send(msg: IntentMessage): void {
    // Le serveur l'appliquera au tick qui suit l'horizon prédit à cet instant (il y sera quand elle arrivera).
    const now = this.clock();
    const horizonNow = this.server.tick + Math.floor(this.leadNow(now) / TICK_MS);
    const prevAt = this.pending.length > 0 ? this.pending[this.pending.length - 1]!.atTick : 0;
    const atTick = Math.max(horizonNow + 1, this.horizonTick + 1, prevAt);
    // Entrée gardée par le serveur jusqu'à la fin de la recharge (ou de la glissade) : accusé
    // retardé, mesure faussée.
    const power = msg.power ?? null;
    const me = this.current.players[this.localPlayer];
    const expectWait = (msg.dir !== null || power !== null) && !!me && (me.cooldown > 1 || !!me.slide);
    this.pending.push({ seq: msg.seq, dir: msg.dir, power, sentAt: now, atTick, expectWait });
    this.room.send('intent', msg);
    // Rien à recalculer : l'intention prend effet au-delà de l'horizon actuel, donc au prochain tick local.
  }

  /**
   * Avance la prédiction locale d'un tick toutes les TICK_MS écoulées (5 au plus par appel, surplus
   * jeté). Le temps écoulé est lu sur l'horloge de la session, la même que celle qui date les
   * envois et les réceptions : `deltaMs` n'est pas utilisé (le delta lissé de Phaser dériverait).
   */
  update(_deltaMs: number): void {
    if (this.spectator || !this.synced || this.server.status !== 'playing') return;
    const before = this.aheadTicks;
    const now = this.clock();
    let lead = this.leadNow(now);
    this.leadAt = now;
    let ahead = Math.floor(lead / TICK_MS);
    if (ahead - before > MAX_TICKS_PER_UPDATE) {
      lead -= (ahead - before - MAX_TICKS_PER_UPDATE) * TICK_MS; // surplus jeté
      ahead = before + MAX_TICKS_PER_UPDATE;
    }
    if (ahead >= MAX_AHEAD_TICKS) lead = MAX_AHEAD_TICKS * TICK_MS;
    this.leadMs = lead;
    if (this.aheadTicks !== before) this.repredict([], this.horizonTickAt(now));
  }

  /** Instant (horloge de la session) où l'horizon prédit a atteint son tick actuel. */
  private horizonTickAt(now: number): number {
    return now - (this.leadMs - this.aheadTicks * TICK_MS);
  }

  /**
   * Positions des joueurs autres que le joueur local (tous en spectateur), en cases,
   * `INTERPOLATION_DELAY_MS` en retard sur `nowMs` (même horloge que celle de la session) : chaque
   * pas reçu glisse comme un pas local (voir OtherTrack). Avant le premier état reçu : positions
   * de départ. Pas d'extrapolation. `nowMs` ne doit pas reculer d'un appel à l'autre.
   */
  othersView(nowMs: number): OtherView[] {
    if (!this.othersSynced) return this.othersOf(this.server);
    const t = nowMs - INTERPOLATION_DELAY_MS;
    const out: OtherView[] = [];
    for (const [id, o] of this.others) {
      while (o.queue.length > 0 && o.queue[0]!.at <= t) {
        const m = o.queue.shift()!;
        o.track.moveTo(m.x, m.y, m.duration, m.at, { far: m.far, extend: m.forced });
      }
      const p = o.track.position(t);
      out.push({ id, x: p.x, y: p.y });
    }
    return out;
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
    this.offTick();
    this.offLevel();
    this.listeners.clear();
  }

  private receive(msg: StateMessage): void {
    const state = msg?.state;
    // Message d'une autre partie (redémarrage à un nombre de joueurs différent, ou après un
    // nouveau 'level') : ignoré.
    if (this.stale || !state || state.players.length !== this.server.players.length) return;
    const now = this.clock();
    const prevHorizon = this.synced ? this.horizonTick : null;
    /** Position continue (ms, échelle des ticks serveur) de l'horizon précédent, à cet instant. */
    const prevPos = this.server.tick * TICK_MS + this.leadNow(now);
    this.server = state;
    this.synced = true;
    this.arrivals.push(now - state.tick * TICK_MS);
    if (this.arrivals.length > ARRIVAL_WINDOW) this.arrivals.shift();
    /** Instant où cet état serait arrivé sans gigue. */
    const anchor = Math.min(...this.arrivals) + state.tick * TICK_MS;
    // Pas des autres joueurs datés sur la ligne d'arrivée (sans la gigue du réseau).
    this.queueOthers(state, msg.events ?? [], Math.min(now, Math.max(anchor, now - MAX_ANCHOR_AGE_MS)));

    if (this.spectator) {
      this.current = state;
      this.emit(msg.events ?? []);
      return;
    }

    // Les intentions accusées ne sont plus rejouées ; la dernière reste la direction maintenue.
    const ack = msg.acks?.[this.localPlayer] ?? 0;
    const acked: SentIntent[] = [];
    while (this.pending.length > 0 && this.pending[0]!.seq <= ack) acked.push(this.pending.shift()!);
    if (acked.length > 0) {
      const last = acked[acked.length - 1]!;
      // Un pouvoir ne change pas la direction maintenue.
      const lastDir = [...acked].reverse().find((i) => !i.power);
      if (lastDir) this.ackedHeld = lastDir.dir;
      // Une direction retenue par la recharge retarde son accusé et celui des suivantes : pas de mesure.
      const sample = now - last.sentAt;
      if (!acked.some((i) => i.expectWait) && Number.isFinite(sample) && sample >= 0) {
        pushSample(this.rttSamples, { ms: sample, at: now });
        pushSample(this.leadSamples, { ms: anchor - last.sentAt, at: now });
      }
    }

    // Horizon : un RTT d'avance (en continu : la partie fractionnaire est la phase du prochain
    // tick local, si bien que l'horizon atteint ceil(RTT / TICK_MS) ticks dans le tick qui suit),
    // sans reculer de plus d'un tick sur l'horizon précédent (gigue).
    const clampLead = (ms: number): number => Math.min(MAX_AHEAD_TICKS * TICK_MS, Math.max(0, ms));
    // Un état en retard sur la ligne d'arrivée (gigue au retour) : le serveur est d'autant plus loin.
    const late = Math.min(MAX_LATE_COMPENSATION_MS, Math.max(0, now - anchor));
    const target = this.targetLeadMs() + late;
    this.leadMs = clampLead(prevHorizon === null ? target : Math.max(target, prevPos - state.tick * TICK_MS - TICK_MS));
    this.leadAt = now;
    let predicted = this.predictAt(this.aheadTicks);
    if (prevHorizon !== null && this.horizonTick < prevHorizon) {
      // Reculer d'un tick n'est permis que s'il ne défait rien de visible (un pas fait au
      // dernier tick reviendrait en arrière) ; sinon l'horizon reste où il était.
      const keep = clampLead((prevHorizon - state.tick) * TICK_MS);
      const kept = this.predictAt(Math.floor(keep / TICK_MS));
      if (!sameLocalPosition(predicted, kept, this.localPlayer)) {
        this.leadMs = keep;
        predicted = kept;
      }
    }
    this.current = predicted;
    // Sans avance (réseau très rapide), les pas du joueur local arrivent avec les états : datés
    // sur la ligne d'arrivée, leur cadence ne dépend pas de la gigue. Avec avance, ils viennent
    // d'update() ; ce qui change ici est un recalage, qui part de ce qui est affiché maintenant.
    this.emit(msg.events ?? [], this.aheadTicks === 0 ? Math.min(now, Math.max(anchor, now - MAX_ANCHOR_AGE_MS)) : undefined);
  }

  /** Avance à l'instant `now` (l'avance croît avec le temps écoulé depuis son calcul). */
  private leadNow(now: number): number {
    // Avant le premier état serveur, ou partie finie : rien n'avance.
    if (!this.synced || this.server.status !== 'playing') return this.leadMs;
    return Math.min(MAX_AHEAD_TICKS * TICK_MS, this.leadMs + Math.max(0, now - this.leadAt));
  }

  /**
   * Avance visée (ms) sur un état arrivé sans gigue : le RTT réseau. Chaque mesure (accusé reçu,
   * rapporté à la ligne d'arrivée, moins l'envoi) vaut RTT + attente du tick serveur suivant
   * (0 à TICK_MS) : le RTT est donc dans ]max - TICK_MS, min]. On prend le milieu de cet
   * intervalle ; s'il est vide (gigue à l'aller), min - TICK_MS / 2. Avant toute mesure :
   * INITIAL_RTT_MS. Borné à MAX_ESTIMATED_AHEAD_TICKS ticks.
   */
  private targetLeadMs(): number {
    let lead = INITIAL_RTT_MS;
    if (this.leadSamples.length > 0) {
      const values = this.leadSamples.map((s) => s.ms);
      const min = Math.min(...values);
      const low = Math.max(...values) - TICK_MS;
      lead = low < min ? (low + min) / 2 : min - TICK_MS / 2;
    }
    return Math.min(MAX_ESTIMATED_AHEAD_TICKS * TICK_MS, Math.max(0, lead));
  }

  private predictAt(aheadTicks: number): GameState {
    // Le serveur n'envoie pas les intentions des autres : on les suppose relâchées.
    const othersHeld = this.server.players.map(() => null);
    return predict(this.level, this.server, this.localPlayer, this.pending, othersHeld, aheadTicks, this.ackedHeld);
  }

  private repredict(events: GameEvent[], at?: number): void {
    this.current = this.predictAt(this.aheadTicks);
    this.emit(events, at);
  }

  private othersOf(state: GameState): OtherView[] {
    return state.players.filter((p) => p.id !== this.localPlayer).map((p) => ({ id: p.id, x: p.x, y: p.y }));
  }

  /** Pas des autres joueurs vus dans un nouvel état serveur, à montrer à partir de `at`. */
  private queueOthers(state: GameState, events: readonly GameEvent[], at: number): void {
    const forced = forcedMovers(events);
    const teleported = new Set<number>();
    for (const e of events) if (e.type === 'powerUsed' && e.power === 'teleport') teleported.add(e.player);
    for (const p of state.players) {
      if (p.id === this.localPlayer) continue;
      let o = this.others.get(p.id);
      if (!o || !this.othersSynced) {
        // Premier état (début ou reconnexion en pleine partie) : posés sans glisse.
        this.others.set(p.id, (o = { track: new Track(p.x, p.y), queue: [], x: p.x, y: p.y }));
        continue;
      }
      if (p.x === o.x && p.y === o.y) continue;
      const cause = forced.players.get(p.id);
      const far = teleported.has(p.id);
      const duration = cause ? forcedMoveMs(cause) : far ? REMOTE_TELEPORT_MS : moveDurationMs(p.lastMove ?? 'walk');
      const last = o.queue[o.queue.length - 1];
      o.queue.push({ x: p.x, y: p.y, duration, at: last ? Math.max(at, last.at) : at, far, forced: !!cause });
      o.x = p.x;
      o.y = p.y;
    }
    this.othersSynced = true;
  }

  private emit(events: GameEvent[], at?: number): void {
    const state = this.current;
    for (const cb of [...this.listeners]) cb(state, events, at);
  }
}

/** Ajoute une mesure : au plus RTT_WINDOW, et plus aucune de plus de RTT_SAMPLE_MAX_AGE_MS. */
function pushSample(samples: Sample[], sample: Sample): void {
  samples.push(sample);
  while (samples.length > RTT_WINDOW || samples[0]!.at < sample.at - RTT_SAMPLE_MAX_AGE_MS) samples.shift();
}

/** Même case pour le joueur local. */
function sameLocalPosition(a: GameState, b: GameState, local: number): boolean {
  const pa = a.players[local];
  const pb = b.players[local];
  return !!pa && !!pb && pa.x === pb.x && pa.y === pb.y;
}
