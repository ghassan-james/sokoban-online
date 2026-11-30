// Ce que montre une case animée à un instant donné (sans Phaser) : trappes et piques selon leur
// rythme (avec un avertissement juste avant le danger), portes, boutons, lave, tapis, tourelles.
// Le reste du terrain (glace, fissures, trous, sol des tapis…) est dessiné dans le décor fixe.

import { cellAt, CONVEYOR_TICKS, conveyorDir, rhythmDanger, TICK_MS, turretFires } from '@sokoban/core';
import type { BoxState, GameEvent, GameState, ItemState, LevelDef, Rhythm, Terrain } from '@sokoban/core';

/** Ticks d'avertissement avant qu'une trappe s'ouvre, que des piques sortent ou qu'une tourelle tire (0,5 s). */
export const WARN_TICKS = 10;

export type RhythmLook = 'calm' | 'warn' | 'danger';

/** État visible d'une case rythmée : dangereuse, sur le point de l'être, ou calme. */
export function rhythmLook(rhythm: Rhythm, t: Terrain, tick: number): RhythmLook {
  if (rhythmDanger(rhythm, t, tick)) return 'danger';
  for (let k = 1; k <= WARN_TICKS; k++) if (rhythmDanger(rhythm, t, tick + k)) return 'warn';
  return 'calm';
}

/** Tourelle au repos, ou qui se charge juste avant un tir. */
export function turretLook(tick: number): 'idle' | 'charge' {
  for (let k = 1; k <= WARN_TICKS; k++) if (turretFires(tick + k)) return 'charge';
  return 'idle';
}

/** Image posée sur une case animée (voir render/tiles.ts). */
export type Overlay =
  | 'trapOpen'
  | 'trapWarn'
  | 'spikesOut'
  | 'spikesWarn'
  | 'doorClosed'
  | 'buttonLit'
  | 'lava'
  | 'conveyor'
  | 'turret'
  | 'turretCharge';

const ANIMATED: ReadonlySet<Terrain> = new Set<Terrain>([
  'trap',
  'trapOffbeat',
  'spikes',
  'spikesOffbeat',
  'button',
  'door',
  'lava',
  'conveyorUp',
  'conveyorDown',
  'conveyorLeft',
  'conveyorRight',
  'turret',
]);

/** Cases du niveau qui peuvent porter une image animée (dans l'ordre des index). */
export function animatedCells(level: LevelDef): number[] {
  const out: number[] = [];
  level.terrain.forEach((t, i) => {
    if (ANIMATED.has(t)) out.push(i);
  });
  return out;
}

/** Image de la case (x, y) dans cet état, ou null. `doors` : portes ouvertes (voir `doorsOpen`). */
export function overlayAt(
  level: LevelDef,
  state: Pick<GameState, 'cells' | 'tick'>,
  x: number,
  y: number,
  doors: boolean,
): Overlay | null {
  const t = cellAt(level, state, x, y);
  switch (t) {
    case 'trap':
    case 'trapOffbeat': {
      const look = rhythmLook(level.rhythm, t, state.tick);
      return look === 'danger' ? 'trapOpen' : look === 'warn' ? 'trapWarn' : null;
    }
    case 'spikes':
    case 'spikesOffbeat': {
      const look = rhythmLook(level.rhythm, t, state.tick);
      return look === 'danger' ? 'spikesOut' : look === 'warn' ? 'spikesWarn' : null;
    }
    case 'button':
      return doors ? 'buttonLit' : null;
    case 'door':
      return doors ? null : 'doorClosed';
    case 'lava':
      return 'lava';
    case 'turret':
      return turretLook(state.tick) === 'charge' ? 'turretCharge' : 'turret';
    default:
      return conveyorDir(t) ? 'conveyor' : null;
  }
}

/** Clé des cases changées (pour savoir quand redessiner le décor). */
export function cellsKey(cells: Readonly<Record<number, Terrain>>): string {
  return Object.keys(cells)
    .map(Number)
    .sort((a, b) => a - b)
    .map((i) => `${i}:${cells[i]}`)
    .join(',');
}

/** Image du tapis à l'instant `nowMs` : `frames` images par case parcourue. */
export function conveyorFrame(nowMs: number, frames: number): number {
  const cellMs = CONVEYOR_TICKS * TICK_MS;
  const k = Math.floor(((nowMs % cellMs) + cellMs) % cellMs / (cellMs / frames));
  return Math.min(frames - 1, k);
}

export type ForcedCause = 'ice' | 'conveyor';

/** Joueurs et caisses déplacés de force ce tick (glace, tapis), par id. */
export function forcedMovers(events: readonly GameEvent[]): {
  players: Map<number, ForcedCause>;
  boxes: Map<number, ForcedCause>;
} {
  const players = new Map<number, ForcedCause>();
  const boxes = new Map<number, ForcedCause>();
  for (const e of events) {
    if (e.type !== 'forcedMove') continue;
    (e.kind === 'player' ? players : boxes).set(e.id, e.cause);
  }
  return { players, boxes };
}

/** Un objet est caché tant qu'une caisse est posée dessus. */
export function itemHidden(state: { boxes: readonly BoxState[] }, item: ItemState): boolean {
  return state.boxes.some((b) => b.x === item.x && b.y === item.y);
}
