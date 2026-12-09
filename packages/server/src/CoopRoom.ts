// Salle coopérative : 2 à 4 joueurs, code à 5 caractères, moteur @sokoban/core autoritaire.
//
// Phases : « lobby » (salle ouverte, l'hôte choisit le niveau) → « playing » (verrouillée,
// un tick toutes les TICK_MS) → éventuellement « restarting » (pas assez de joueurs, attente
// avant redémarrage) → retour au lobby après une victoire ou une défaite.
// Tout l'état part en JSON simple (pas de @colyseus/schema).

import { ErrorCode, Room, ServerError, type Client } from '@colyseus/core';
import {
  AVATAR_PRESETS,
  COOP_DEFAULT_TIME_LIMIT_SEC,
  COOP_TIME_CHOICES_SEC,
  createState,
  DIRS,
  emptyInput,
  ERRORS,
  isPowerId,
  MAX_NAME_LENGTH,
  nextLevelId,
  NOT_ENOUGH_PLAYERS_RESTART_MS,
  onlyClockChanged,
  receiveInput,
  RECONNECTION_SECONDS,
  sanitizeAvatar,
  step,
  takeInput,
  TICK_MS,
  unlockedAfterWin,
  unlockedPowers,
  waitingSeq,
} from '@sokoban/core';
import type {
  AvatarConfig,
  Dir,
  GameState,
  GameStatus,
  InputBuffer,
  LevelDef,
  LevelMessage,
  LobbyMessage,
  StateMessage,
  TickMessage,
  VotesMessage,
} from '@sokoban/core';
import { getLevels } from './levels';
import { generateRoomCode } from './roomCode';
import { TICK_POLL_MS, TickClock } from './tickClock';

/** Codes des salles vivantes de ce processus. */
const usedCodes = new Set<string>();

const DEFAULT_LEVEL = 'coop/001';
const MIN_PLAYERS = 2;
/** Nombre de niveaux principaux (borne haute de unlockedMain). */
const MAX_MAIN_LEVELS = 140;

/**
 * Répartit les emplacements connectés (ordre croissant) entre joueurs de la partie
 * (au plus `starts`, un par départ du niveau) et spectateurs (le surplus).
 */
export function pickGameSlots(connected: readonly number[], starts: number): { players: number[]; spectators: number[] } {
  const n = Math.max(0, Math.min(connected.length, starts, 4));
  return { players: connected.slice(0, n), spectators: connected.slice(n) };
}

/**
 * Salle après une partie terminée. Victoire : main/NNN débloque main/NNN+1 et le niveau
 * suivant de la même liste (ordre `ids`, celui du manifeste) est présélectionné — le même
 * s'il était le dernier. Défaite : rien ne change (« Recommencer » rejoue le niveau).
 */
export function progressAfterGame(
  room: { levelId: string; unlockedMain: number },
  status: GameStatus,
  ids: readonly string[],
  maxMain: number,
): { levelId: string; unlockedMain: number } {
  if (status !== 'won') return { ...room };
  return {
    levelId: nextLevelId(room.levelId, ids),
    unlockedMain: unlockedAfterWin(room.unlockedMain, room.levelId, maxMain),
  };
}

type Phase = 'lobby' | 'playing' | 'restarting';

interface Slot {
  sessionId: string;
  name: string;
  /** Personnage du joueur, validé à l'entrée. */
  avatar: AvatarConfig;
  connected: boolean;
  client: Client;
}

interface Game {
  level: LevelDef;
  state: GameState;
  /** gameSlots[i] = emplacement de salle du joueur i de la partie. */
  gameSlots: number[];
  /** Entrées de chaque joueur de la partie (direction maintenue, direction collante, pouvoir). */
  inputs: InputBuffer[];
  /** `seq` du dernier message d'intention accepté, par joueur (0 : aucun). */
  lastSeq: number[];
  /**
   * Accusés envoyés dans chaque 'state' : seq du dernier message pris en compte par un tick
   * complet. Un message reçu avant un tick y est acquitté, sauf une entrée que la recharge (ou
   * une glissade) empêche de consommer : alors on n'acquitte que `waitingSeq - 1`. Jamais décroissant.
   */
  acks: number[];
  /**
   * Dernier état envoyé en entier (null : le prochain tick envoie un 'state' complet). Tant que
   * seul le temps change, on n'envoie qu'un 'tick' (voir TickMessage).
   */
  sent: GameState | null;
  /** sessionId des votants pour le redémarrage. */
  votes: Set<string>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Pseudo propre : sans caractères de contrôle ni retours à la ligne, espaces multiples réduits. */
export function cleanName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const name = raw
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, MAX_NAME_LENGTH)
    .trim();
  return name.length > 0 ? name : fallback;
}

/** Temps choisi par l'hôte : une valeur de la liste (null = sans limite), sinon le défaut. */
function parseTimeLimit(raw: unknown): number | null {
  return raw === null || (typeof raw === 'number' && COOP_TIME_CHOICES_SEC.includes(raw)) ? raw : COOP_DEFAULT_TIME_LIMIT_SEC;
}

export class CoopRoom extends Room {
  /** Délai avant redémarrage après « pas assez de joueurs » (modifiable par les tests). */
  static restartDelayMs = NOT_ENOUGH_PLAYERS_RESTART_MS;
  /** Fenêtre de reconnexion après une coupure (modifiable par les tests). */
  static reconnectionSeconds = RECONNECTION_SECONDS;

  private size: 2 | 3 | 4 = 2;
  private unlockedMain = 0;
  /** Temps choisi par l'hôte à la création (null = sans limite). */
  private timeLimitSec: number | null = COOP_DEFAULT_TIME_LIMIT_SEC;
  private slots: (Slot | null)[] = [];
  private hostIndex = 0;
  private levelId = DEFAULT_LEVEL;
  private phase: Phase = 'lobby';
  private game: Game | null = null;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;

  onCreate(options: unknown): void {
    const o = isRecord(options) ? options : {};
    const size = o.size;
    if (size !== 2 && size !== 3 && size !== 4) {
      throw new ServerError(ErrorCode.APPLICATION_ERROR, ERRORS.invalidOptions);
    }
    this.size = size;
    this.maxClients = size;
    const unlocked = o.unlockedMain;
    this.unlockedMain =
      typeof unlocked === 'number' && Number.isFinite(unlocked) ? Math.min(MAX_MAIN_LEVELS, Math.max(0, Math.floor(unlocked))) : 0;
    this.timeLimitSec = parseTimeLimit(o.timeLimitSec);
    this.slots = Array.from({ length: size }, () => null);

    let code: string;
    do code = generateRoomCode(Math.random);
    while (usedCodes.has(code));
    usedCodes.add(code);
    this.roomId = code;

    this.onMessage('chooseLevel', (client, msg: unknown) => this.handleChooseLevel(client, msg));
    this.onMessage('start', (client) => this.handleStart(client));
    this.onMessage('intent', (client, msg: unknown) => this.handleIntent(client, msg));
    this.onMessage('restartVote', (client) => this.handleRestartVote(client));
  }

  onJoin(client: Client, options: unknown): void {
    if (this.phase !== 'lobby') throw new ServerError(ErrorCode.APPLICATION_ERROR, ERRORS.gameInProgress);
    const index = this.slots.findIndex((s) => s === null);
    if (index < 0) throw new ServerError(ErrorCode.APPLICATION_ERROR, ERRORS.roomFull);
    const o = isRecord(options) ? options : {};
    const name = cleanName(o.name, `Joueur ${index + 1}`);
    // Avatar absent ou invalide : le personnage tout fait de cet emplacement (champ par champ).
    const avatar = sanitizeAvatar(o.avatar, AVATAR_PRESETS[index % AVATAR_PRESETS.length]!.avatar);
    this.slots[index] = { sessionId: client.sessionId, name, avatar, connected: true, client };
    this.updateHost();
    this.broadcastLobby();
  }

  /**
   * Coupure sans consentement (onglet ou appli quittés, réseau perdu) : la place est gardée
   * `reconnectionSeconds`. En salle d'attente, le joueur apparaît déconnecté. En partie, il reste
   * immobile à sa place (ni mort ni fantôme : les autres ne perdent pas à cause de lui) ; il ne
   * compte plus dans les votes. Délai dépassé : onLeave le retire (fantôme parti).
   */
  onDrop(client: Client): void {
    const index = this.slotIndexOf(client);
    if (index < 0) return;
    const slot = this.slots[index]!;
    slot.connected = false;
    this.freezePlayerOfSlot(index);
    this.game?.votes.delete(slot.sessionId);
    this.updateHost();
    if (this.phase === 'lobby') this.broadcastLobby();
    else this.checkVotes();
    this.allowReconnection(client, CoopRoom.reconnectionSeconds).catch(() => {
      // Délai dépassé : Colyseus appelle ensuite onLeave, qui libère la place.
    });
  }

  onReconnect(client: Client): void {
    const index = this.slotIndexOf(client);
    if (index < 0) return;
    const slot = this.slots[index]!;
    slot.connected = true;
    slot.client = client;
    this.updateHost();
    if (this.phase === 'lobby') {
      this.broadcastLobby();
      return;
    }
    // Il regarde la partie en cours (en fantôme, ou en spectateur s'il n'y participe pas)
    // et reprend sa place au prochain redémarrage.
    const game = this.game;
    if (game) {
      // Le revenu n'a pas de base pour les 'tick' : le prochain tick envoie un état complet.
      game.sent = null;
      // Il repart avec une nouvelle session (numéros d'entrée depuis 1) : rien d'ancien n'est rejoué.
      const gameIndex = game.gameSlots.indexOf(index);
      if (gameIndex >= 0) {
        game.inputs[gameIndex] = emptyInput();
        game.lastSeq[gameIndex] = 0;
        game.acks[gameIndex] = 0;
      }
      const msg: LevelMessage = {
        levelId: this.levelId,
        playerCount: game.state.playerCount,
        yourIndex: game.gameSlots.indexOf(index), // -1 = spectateur
        names: this.gameNames(game.gameSlots),
        avatars: this.gameAvatars(game.gameSlots),
        powers: [...game.state.powers],
      };
      client.send('level', msg);
    }
  }

  onLeave(client: Client): void {
    const index = this.slotIndexOf(client);
    if (index < 0) return;
    const slot = this.slots[index]!;
    this.slots[index] = null;
    this.killPlayerOfSlot(index);
    this.game?.votes.delete(slot.sessionId);
    this.updateHost();
    if (this.phase === 'lobby') this.broadcastLobby();
    else this.checkVotes();
  }

  onDispose(): void {
    usedCodes.delete(this.roomId);
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    this.setTimestep();
  }

  // --- Messages des clients ------------------------------------------------

  private handleChooseLevel(client: Client, msg: unknown): void {
    if (!isRecord(msg) || typeof msg.levelId !== 'string') return;
    const index = this.slotIndexOf(client);
    if (index < 0 || this.phase !== 'lobby') return;
    if (index !== this.hostIndex) return this.sendError(client, ERRORS.notHostChoose);
    const levelId = msg.levelId;
    if (!getLevels().has(levelId)) return this.sendError(client, ERRORS.levelUnknown);
    const main = /^main\/(\d+)$/.exec(levelId);
    if (main && Number(main[1]) > this.unlockedMain) return this.sendError(client, ERRORS.levelLocked);
    if (!main && !levelId.startsWith('coop/')) return this.sendError(client, ERRORS.levelUnknown);
    this.levelId = levelId;
    this.broadcastLobby();
  }

  private handleStart(client: Client): void {
    const index = this.slotIndexOf(client);
    if (index < 0) return;
    if (index !== this.hostIndex) return this.sendError(client, ERRORS.notHostStart);
    if (this.phase !== 'lobby') return this.sendError(client, ERRORS.gameInProgress);
    if (this.connectedSlots().length < MIN_PLAYERS) return this.sendError(client, ERRORS.notEnoughToStart);
    const level = getLevels().get(this.levelId);
    if (!level) return this.sendError(client, ERRORS.levelUnknown);
    if (level.starts.length < this.connectedSlots().length) return this.sendError(client, ERRORS.levelTooSmall);
    void this.lock();
    this.startGame();
  }

  private handleIntent(client: Client, msg: unknown): void {
    const game = this.game;
    if (!game || !isRecord(msg)) return;
    const dir = msg.dir;
    if (dir !== null && !(typeof dir === 'string' && (DIRS as readonly string[]).includes(dir))) return;
    const power = msg.power ?? null;
    if (power !== null && !isPowerId(power)) return;
    const seq = msg.seq;
    if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 1) return;
    const gameIndex = game.gameSlots.indexOf(this.slotIndexOf(client));
    if (gameIndex < 0) return;
    if (seq <= game.lastSeq[gameIndex]!) return;
    game.lastSeq[gameIndex] = seq;
    // Un pouvoir non débloqué ou sans charge échoue dans step (événement `blocked`).
    receiveInput(game.inputs[gameIndex]!, dir as Dir | null, power, seq);
  }

  private handleRestartVote(client: Client): void {
    const game = this.game;
    if (!game || this.phase !== 'playing') return;
    const index = this.slotIndexOf(client);
    if (index < 0 || !this.slots[index]!.connected) return;
    // Les spectateurs (hors de la partie) ne votent pas.
    if (!game.gameSlots.includes(index)) return;
    game.votes.add(client.sessionId);
    this.checkVotes();
  }

  // --- Partie ----------------------------------------------------------------

  /** (Re)lance le niveau choisi avec tous les joueurs connectés. */
  private startGame(): void {
    const level = getLevels().get(this.levelId)!;
    const { players: gameSlots, spectators } = pickGameSlots(this.connectedSlots(), level.starts.length);
    if (gameSlots.length < 1) {
      this.backToLobby();
      return;
    }
    const playerCount = gameSlots.length as 1 | 2 | 3 | 4;
    // Tous les joueurs ont les pouvoirs débloqués par l'hôte (progression de la salle).
    const powers = unlockedPowers(this.unlockedMain);
    this.game = {
      level,
      state: createState(level, playerCount, this.timeLimitSec, powers),
      gameSlots,
      inputs: gameSlots.map(() => emptyInput()),
      lastSeq: gameSlots.map(() => 0),
      acks: gameSlots.map(() => 0),
      sent: null,
      votes: new Set(),
    };
    this.phase = 'playing';
    const names = this.gameNames(gameSlots);
    const avatars = this.gameAvatars(gameSlots);
    gameSlots.forEach((slotIndex, yourIndex) => {
      const msg: LevelMessage = { levelId: this.levelId, playerCount, yourIndex, names, avatars, powers: [...powers] };
      this.slots[slotIndex]!.client.send('level', msg);
    });
    for (const slotIndex of spectators) {
      const msg: LevelMessage = { levelId: this.levelId, playerCount, yourIndex: -1, names, avatars, powers: [...powers] };
      this.slots[slotIndex]!.client.send('level', msg);
    }
    // Ticks à TICK_MS d'intervalle en moyenne, sans dérive (voir tickClock.ts).
    const game = this.game;
    const clock = new TickClock(performance.now(), TICK_MS);
    this.setTimestep(
      () =>
        this.guarded('tick', () => {
          for (let n = clock.due(performance.now()); n > 0 && this.game === game && this.phase === 'playing'; n--) this.tick();
        }),
      TICK_POLL_MS,
    );
  }

  private tick(): void {
    const game = this.game;
    if (!game || this.phase !== 'playing') return;
    // Même consommation des entrées que le solo et la prédiction (InputBuffer).
    const taken = game.state.players.map((p, i) => takeInput(game.inputs[i]!, p));
    const { state, events } = step(
      game.level,
      game.state,
      taken.map((t) => t.dir),
      taken.map((t) => t.power),
    );
    game.state = state;
    game.acks = game.acks.map((prev, i) => {
      const waiting = waitingSeq(game.inputs[i]!); // entrée non consommée (recharge, glissade)
      return Math.max(prev, waiting !== null ? waiting - 1 : game.lastSeq[i]!);
    });
    if (events.length === 0 && game.sent && onlyClockChanged(game.sent, state)) {
      // Personne ne bouge : le temps seul (environ 40 octets au lieu de 350).
      const tick: TickMessage = { tick: state.tick, ticksLeft: state.ticksLeft, acks: [...game.acks] };
      this.broadcast('tick', tick);
    } else {
      const msg: StateMessage = { state, events, acks: [...game.acks] };
      this.broadcast('state', msg);
      game.sent = state;
    }

    // Le moteur déclare « pas assez de joueurs » par une défaite dédiée : on recommence le niveau
    // (une mort « solo » ne devrait pas arriver dans une salle, mais elle recommence aussi).
    const notEnough = events.some((e) => e.type === 'lost' && (e.reason === 'notEnoughPlayers' || e.reason === 'death'));
    if (notEnough) {
      this.phase = 'restarting';
      this.setTimestep();
      this.broadcast('notEnoughPlayers', {});
      this.restartTimer = setTimeout(() => {
        this.restartTimer = null;
        this.guarded('restart', () => this.restart());
      }, CoopRoom.restartDelayMs);
    } else if (state.status !== 'playing') {
      const next = progressAfterGame(
        { levelId: this.levelId, unlockedMain: this.unlockedMain },
        state.status,
        [...getLevels().keys()],
        MAX_MAIN_LEVELS,
      );
      this.levelId = next.levelId;
      this.unlockedMain = next.unlockedMain;
      this.backToLobby();
    }
  }

  /** Redémarre le niveau avec les joueurs connectés, ou revient en salle s'ils sont trop peu. */
  private restart(): void {
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    this.setTimestep();
    if (this.connectedSlots().length < MIN_PLAYERS) {
      this.backToLobby();
      return;
    }
    this.startGame();
  }

  private backToLobby(): void {
    this.setTimestep();
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    this.game = null;
    this.phase = 'lobby';
    // Un joueur en attente de reconnexion garde sa place (connected: false) jusqu'au délai.
    this.updateHost();
    void this.unlock();
    this.broadcastLobby();
  }

  /** Redémarre si plus de la moitié des joueurs connectés ont voté. */
  private checkVotes(): void {
    const game = this.game;
    if (!game || this.phase !== 'playing') return;
    // Électeurs = joueurs connectés qui participent à la partie (pas les spectateurs).
    const eligible = game.gameSlots.filter((i) => this.slots[i]?.connected).length;
    const needed = Math.floor(eligible / 2) + 1;
    const msg: VotesMessage = { count: game.votes.size, needed };
    this.broadcast('votes', msg);
    if (eligible > 0 && game.votes.size >= needed) this.restart();
  }

  /**
   * Exécute un rappel de minuterie sans jamais laisser filer d'exception (elle tuerait
   * tout le processus, donc toutes les salles) : on journalise et on revient en salle.
   */
  private guarded(what: string, fn: () => void): void {
    try {
      fn();
    } catch (err) {
      console.error(`[CoopRoom ${this.roomId}] erreur pendant ${what}, retour en salle :`, err);
      try {
        this.backToLobby();
      } catch (err2) {
        console.error(`[CoopRoom ${this.roomId}] retour en salle impossible :`, err2);
      }
    }
  }

  /**
   * Le joueur de cet emplacement devient un fantôme parti (`gone`) : il n'occupe plus de case et
   * aucun cœur ne le ramène (il reprend sa place au prochain redémarrage du niveau).
   */
  /** Le joueur de cet emplacement s'arrête : entrées vidées, plus rien en attente. */
  private freezePlayerOfSlot(slotIndex: number): void {
    const game = this.game;
    if (!game) return;
    const gameIndex = game.gameSlots.indexOf(slotIndex);
    if (gameIndex < 0) return;
    game.inputs[gameIndex] = emptyInput();
    game.acks[gameIndex] = game.lastSeq[gameIndex]!;
  }

  private killPlayerOfSlot(slotIndex: number): void {
    const game = this.game;
    if (!game) return;
    const gameIndex = game.gameSlots.indexOf(slotIndex);
    if (gameIndex < 0) return;
    game.inputs[gameIndex] = emptyInput();
    game.acks[gameIndex] = game.lastSeq[gameIndex]!;
    game.state = {
      ...game.state,
      players: game.state.players.map((p) => {
        if (p.id !== gameIndex) return p;
        const { slide: _slide, ...rest } = p;
        return { ...rest, alive: false, cooldown: 0, gone: true as const };
      }),
    };
  }

  // --- Utilitaires -------------------------------------------------------------

  /** Pseudos des joueurs de la partie (un emplacement libéré depuis garde un nom générique). */
  private gameNames(gameSlots: readonly number[]): string[] {
    return gameSlots.map((slotIndex, i) => this.slots[slotIndex]?.name ?? `Joueur ${i + 1}`);
  }

  /** Personnages des joueurs de la partie (un emplacement libéré depuis prend son personnage tout fait). */
  private gameAvatars(gameSlots: readonly number[]): AvatarConfig[] {
    return gameSlots.map(
      (slotIndex) => this.slots[slotIndex]?.avatar ?? { ...AVATAR_PRESETS[slotIndex % AVATAR_PRESETS.length]!.avatar },
    );
  }

  private slotIndexOf(client: Client): number {
    return this.slots.findIndex((s) => s !== null && s.sessionId === client.sessionId);
  }

  /** Emplacements occupés par un joueur connecté, par ordre croissant. */
  private connectedSlots(): number[] {
    const out: number[] = [];
    this.slots.forEach((s, i) => {
      if (s?.connected) out.push(i);
    });
    return out;
  }

  /** L'hôte reste tant qu'il est connecté ; sinon le joueur connecté de plus petit index prend sa place. */
  private updateHost(): void {
    if (this.slots[this.hostIndex]?.connected) return;
    const connected = this.connectedSlots();
    if (connected.length > 0) {
      this.hostIndex = connected[0]!;
      return;
    }
    const occupied = this.slots.findIndex((s) => s !== null);
    if (occupied >= 0) this.hostIndex = occupied;
  }

  /** État de la salle d'attente, envoyé à chacun avec son propre emplacement (`yourIndex`). */
  private broadcastLobby(): void {
    const base: Omit<LobbyMessage, 'yourIndex'> = {
      code: this.roomId,
      size: this.size,
      hostIndex: this.hostIndex,
      players: this.slots.flatMap((s, index) => (s ? [{ index, name: s.name, connected: s.connected, avatar: s.avatar }] : [])),
      levelId: this.levelId,
      timeLimitSec: this.timeLimitSec,
    };
    this.slots.forEach((slot, yourIndex) => {
      if (!slot?.connected) return;
      const msg: LobbyMessage = { ...base, yourIndex };
      slot.client.send('lobby', msg);
    });
  }

  private sendError(client: Client, message: string): void {
    client.send('error', { message });
  }
}
