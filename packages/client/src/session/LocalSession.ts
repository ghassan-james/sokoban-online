// Partie solo : le moteur @sokoban/core tourne dans le navigateur.

import { applyUndo, createState, emptyInput, receiveInput, step, takeInput, TICK_MS } from '@sokoban/core';
import type { Dir, GameEvent, GameState, LevelDef, PowerId } from '@sokoban/core';
import type { ChangeListener, Session } from './Session';

/** Rattrapage maximal par update (onglet en arrière-plan, gros ralentissement). */
const MAX_TICKS_PER_UPDATE = 5;
/** Pas gardés pour le retour arrière. */
const MAX_HISTORY = 200;

export class LocalSession implements Session {
  readonly localPlayer = 0;
  private current: GameState;
  /** Temps du niveau ; null : sans limite (pas de chrono, le sablier n'a aucun effet). */
  private readonly timeLimitSec: number | null;
  private accMs = 0;
  /**
   * Entrées du joueur (touche maintenue, dernière direction et pouvoir gardés jusqu'au prochain
   * tick où il peut agir) : même tampon que le serveur et la prédiction.
   */
  private readonly input = emptyInput();
  /** Numéro de la dernière entrée (ordre direction / pouvoir). */
  private seq = 0;
  private readonly listeners = new Set<ChangeListener>();
  /** État avant chaque pas réussi du joueur (marche, poussée, pouvoir), pour le retour arrière. */
  private history: GameState[] = [];

  /**
   * `timeLimitSec` : temps choisi par le joueur (null : sans limite). Il passe avant celui que le
   * niveau impose (`level.timeLimitSec`), comme le choix de l'hôte en coop.
   * `powers` : pouvoirs débloqués par la sauvegarde (voir `unlockedPowers`).
   */
  constructor(
    readonly level: LevelDef,
    timeLimitSec: number | null,
    private readonly powers: readonly PowerId[] = [],
  ) {
    this.timeLimitSec = timeLimitSec;
    this.current = createState(level, 1, this.timeLimitSec, powers);
  }

  get state(): GameState {
    return this.current;
  }

  get serverState(): GameState {
    return this.current;
  }

  setIntent(dir: Dir | null): void {
    receiveInput(this.input, dir, null, ++this.seq);
  }

  usePower(power: PowerId): void {
    receiveInput(this.input, null, power, ++this.seq);
  }

  /**
   * Avance de `deltaMs`. Avec `nowMs`, chaque tick est daté de l'instant où il tombait vraiment
   * (`nowMs` moins le reste accumulé), et non de l'image qui le calcule.
   */
  update(deltaMs: number, nowMs?: number): void {
    if (this.current.status !== 'playing') {
      this.accMs = 0;
      return;
    }
    this.accMs += Math.max(0, deltaMs);
    let ticks = Math.floor(this.accMs / TICK_MS);
    this.accMs -= ticks * TICK_MS;
    if (ticks > MAX_TICKS_PER_UPDATE) ticks = MAX_TICKS_PER_UPDATE; // surplus jeté
    for (let i = 0; i < ticks && this.current.status === 'playing'; i++) {
      this.tick(nowMs === undefined ? undefined : nowMs - this.accMs - (ticks - 1 - i) * TICK_MS);
    }
  }

  private tick(at?: number): void {
    const { dir, power } = takeInput(this.input, this.current.players[this.localPlayer]!);
    const before = this.current;
    const { state, events } = step(this.level, before, [dir], [power]);
    if (events.some((e) => (e.type === 'moved' || e.type === 'powerUsed') && e.player === this.localPlayer)) {
      this.history.push(before);
      if (this.history.length > MAX_HISTORY) this.history.shift();
    }
    this.current = state;
    this.emit(events, at);
  }

  onChange(cb: ChangeListener): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  /** Retour arrière : annule le dernier pas si le joueur a un retour arrière (objet ramassé). */
  undo(): boolean {
    const before = this.history[this.history.length - 1];
    if (!before) return false;
    const next = applyUndo(before, this.current);
    if (!next) return false;
    this.history.pop();
    this.current = next;
    this.input.dir = null;
    this.input.power = null;
    this.emit([]);
    return true;
  }

  restart(): void {
    this.history = [];
    this.current = createState(this.level, 1, this.timeLimitSec, this.powers);
    this.accMs = 0;
    // La touche maintenue reste ; ce qui attendait est oublié.
    this.input.dir = null;
    this.input.power = null;
    this.emit([]);
  }

  dispose(): void {
    this.listeners.clear();
  }

  private emit(events: GameEvent[], at?: number): void {
    for (const cb of [...this.listeners]) cb(this.current, events, at);
  }
}
