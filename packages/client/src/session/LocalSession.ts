// Partie solo : le moteur @sokoban/core tourne dans le navigateur.

import { createState, step, TICK_MS } from '@sokoban/core';
import type { Dir, GameEvent, GameState, LevelDef } from '@sokoban/core';
import type { ChangeListener, Session } from './Session';

/** Rattrapage maximal par update (onglet en arrière-plan, gros ralentissement). */
const MAX_TICKS_PER_UPDATE = 5;

export class LocalSession implements Session {
  readonly localPlayer = 0;
  private current: GameState;
  private readonly timeLimitSec: number;
  private accMs = 0;
  /** Touche actuellement maintenue. */
  private held: Dir | null = null;
  /** Dernière direction demandée, gardée jusqu'au prochain tick où le joueur peut bouger. */
  private pending: Dir | null = null;
  private readonly listeners = new Set<ChangeListener>();

  /** `timeLimitSec` : durée choisie par le joueur, utilisée si le niveau n'impose pas la sienne. */
  constructor(
    readonly level: LevelDef,
    timeLimitSec: number,
  ) {
    this.timeLimitSec = level.timeLimitSec ?? timeLimitSec;
    this.current = createState(level, 1, this.timeLimitSec);
  }

  get state(): GameState {
    return this.current;
  }

  get serverState(): GameState {
    return this.current;
  }

  setIntent(dir: Dir | null): void {
    this.held = dir;
    if (dir !== null) this.pending = dir;
  }

  update(deltaMs: number): void {
    if (this.current.status !== 'playing') {
      this.accMs = 0;
      return;
    }
    this.accMs += Math.max(0, deltaMs);
    let ticks = Math.floor(this.accMs / TICK_MS);
    this.accMs -= ticks * TICK_MS;
    if (ticks > MAX_TICKS_PER_UPDATE) ticks = MAX_TICKS_PER_UPDATE; // surplus jeté
    for (let i = 0; i < ticks && this.current.status === 'playing'; i++) this.tick();
  }

  private tick(): void {
    const me = this.current.players[this.localPlayer]!;
    // step décrémente la recharge avant de tester cooldown === 0.
    const canMove = me.alive && me.cooldown <= 1;
    const intent = this.pending ?? this.held;
    if (canMove) this.pending = null;
    const { state, events } = step(this.level, this.current, [intent]);
    this.current = state;
    this.emit(events);
  }

  onChange(cb: ChangeListener): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  restart(): void {
    this.current = createState(this.level, 1, this.timeLimitSec);
    this.accMs = 0;
    this.pending = null;
    this.emit([]);
  }

  dispose(): void {
    this.listeners.clear();
  }

  private emit(events: GameEvent[]): void {
    for (const cb of [...this.listeners]) cb(this.current, events);
  }
}
