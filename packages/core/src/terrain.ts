// Terrain pendant la partie : cases changées, rythme, portes, objectifs et dangers (fonctions pures).
// Le client s'en sert pour l'affichage, le moteur pour les règles.

import { TURRET_TICKS } from './types';
import type { BoxState, DeathCause, GameState, LevelDef, OrthoDir, PlayerState, Rhythm, Terrain, Vec } from './types';

/** Terrain de la case (x, y) dans cet état : celui du niveau, sauf s'il a changé (hors grille = mur). */
export function cellAt(level: LevelDef, state: Pick<GameState, 'cells'>, x: number, y: number): Terrain {
  if (x < 0 || y < 0 || x >= level.width || y >= level.height) return 'wall';
  const i = y * level.width + x;
  return state.cells[i] ?? level.terrain[i]!;
}

/** Vrai pendant la phase dangereuse du rythme (trappes ouvertes, piques sorties) au tick donné. */
export function rhythmActive(rhythm: Rhythm, tick: number): boolean {
  return tick % (rhythm.on + rhythm.off) >= rhythm.off;
}

/**
 * Trappe ouverte ou piques sorties sur une case de ce terrain au tick donné : `trap` et `spikes`
 * pendant la phase dangereuse du rythme, `trapOffbeat` et `spikesOffbeat` pendant la phase calme.
 */
export function rhythmDanger(rhythm: Rhythm, t: Terrain, tick: number): boolean {
  if (t === 'trap' || t === 'spikes') return rhythmActive(rhythm, tick);
  if (t === 'trapOffbeat' || t === 'spikesOffbeat') return !rhythmActive(rhythm, tick);
  return false;
}

/** Trappe (au rythme normal ou en contretemps). */
export function isTrap(t: Terrain): boolean {
  return t === 'trap' || t === 'trapOffbeat';
}

/** Piques (au rythme normal ou en contretemps). */
export function isSpikes(t: Terrain): boolean {
  return t === 'spikes' || t === 'spikesOffbeat';
}

const CONVEYOR_DIR: Partial<Record<Terrain, OrthoDir>> = {
  conveyorUp: 'up',
  conveyorDown: 'down',
  conveyorLeft: 'left',
  conveyorRight: 'right',
};

/** Direction d'un tapis roulant, ou null si ce terrain n'en est pas un. */
export function conveyorDir(t: Terrain): OrthoDir | null {
  return CONVEYOR_DIR[t] ?? null;
}

/** Les tourelles tirent à ce tick (tous les TURRET_TICKS ticks, jamais au tick 0). */
export function turretFires(tick: number): boolean {
  return tick > 0 && tick % TURRET_TICKS === 0;
}

/** Une caisse est placée sur un objectif de sa couleur (caisse ordinaire sur objectif ordinaire). */
export function isBoxOnGoal(level: LevelDef, box: BoxState): boolean {
  if (box.x < 0 || box.y < 0 || box.x >= level.width || box.y >= level.height) return false;
  const i = box.y * level.width + box.x;
  return level.terrain[i] === 'goal' && (level.goalColors[i] ?? null) === (box.color ?? null);
}

/** Données du niveau calculées une fois (le niveau n'est jamais modifié). */
interface LevelInfo {
  goals: number;
  buttons: number[];
  hasDoors: boolean;
  /** Index des cases de tourelle. */
  turrets: number[];
}
const infoCache = new WeakMap<LevelDef, LevelInfo>();
function levelInfo(level: LevelDef): LevelInfo {
  let info = infoCache.get(level);
  if (!info) {
    info = { goals: 0, buttons: [], hasDoors: false, turrets: [] };
    level.terrain.forEach((t, i) => {
      if (t === 'goal') info!.goals++;
      else if (t === 'button') info!.buttons.push(i);
      else if (t === 'door') info!.hasDoors = true;
      else if (t === 'turret') info!.turrets.push(i);
    });
    infoCache.set(level, info);
  }
  return info;
}

/** Tous les objectifs sont couverts par une caisse de leur couleur (condition de victoire). */
export function allGoalsCovered(level: LevelDef, boxes: readonly BoxState[]): boolean {
  const covered = new Set<number>();
  for (const b of boxes) if (isBoxOnGoal(level, b)) covered.add(b.y * level.width + b.x);
  return covered.size === levelInfo(level).goals;
}

/** Le niveau a des portes (donc des boutons). */
export function hasDoors(level: LevelDef): boolean {
  return levelInfo(level).hasDoors;
}

/** Nombre de boutons pressés par une caisse ou un joueur vivant (les fantômes ne pressent rien). */
export function pressedButtons(
  level: LevelDef,
  state: { boxes: readonly BoxState[]; players: readonly PlayerState[] },
): number {
  const occupied = new Set<number>();
  for (const b of state.boxes) occupied.add(b.y * level.width + b.x);
  for (const p of state.players) if (p.alive) occupied.add(p.y * level.width + p.x);
  return levelInfo(level).buttons.filter((i) => occupied.has(i)).length;
}

/** Boutons à presser pour ouvrir les portes avec ce nombre de joueurs. */
export function buttonsNeeded(level: LevelDef, playerCount: number): number {
  return level.buttonsNeeded[Math.min(4, Math.max(1, playerCount)) - 1]!;
}

/**
 * Les portes sont ouvertes : assez de boutons pressés pour le nombre de joueurs de la partie.
 * Une porte fermée bloque l'entrée (comme un mur) ; ce qui est déjà dessus peut en sortir.
 */
export function doorsOpen(
  level: LevelDef,
  state: Pick<GameState, 'boxes' | 'players' | 'playerCount'>,
): boolean {
  return pressedButtons(level, state) >= buttonsNeeded(level, state.playerCount);
}

/** Danger mortel pour un joueur sur la case (x, y) au tick donné, ou null. */
export function hazardAt(
  level: LevelDef,
  state: Pick<GameState, 'cells'>,
  x: number,
  y: number,
  tick: number,
): DeathCause | null {
  const t = cellAt(level, state, x, y);
  if (t === 'lava') return 'lava';
  if (t === 'hole') return 'hole';
  if (rhythmDanger(level.rhythm, t, tick)) return isTrap(t) ? 'trap' : 'spikes';
  return null;
}

/** Directions des tirs, dans l'ordre haut, bas, gauche, droite. */
const LINES: readonly (readonly [number, number])[] = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
];

/**
 * Lignes de tir de chaque tourelle (par index de case croissant) : les cases touchées vers le
 * haut, le bas, la gauche puis la droite, jusqu'au premier mur, tourelle, porte fermée ou caisse
 * (la caisse protège : sa case n'est pas touchée). Les joueurs n'arrêtent pas le tir.
 */
export function turretShots(
  level: LevelDef,
  state: Pick<GameState, 'cells' | 'boxes' | 'players' | 'playerCount'>,
): { x: number; y: number; cells: Vec[] }[] {
  const turrets = levelInfo(level).turrets;
  if (turrets.length === 0) return [];
  const open = doorsOpen(level, state);
  const boxes = new Set(state.boxes.map((b) => b.y * level.width + b.x));
  return turrets.map((i) => {
    const x0 = i % level.width;
    const y0 = (i - x0) / level.width;
    const cells: Vec[] = [];
    for (const [dx, dy] of LINES) {
      for (let x = x0 + dx, y = y0 + dy; ; x += dx, y += dy) {
        const t = cellAt(level, state, x, y);
        if (t === 'wall' || t === 'turret' || (t === 'door' && !open) || boxes.has(y * level.width + x)) break;
        cells.push({ x, y });
      }
    }
    return { x: x0, y: y0, cells };
  });
}
