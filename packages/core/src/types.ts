export type OrthoDir = 'up' | 'down' | 'left' | 'right';
export type DiagDir = 'upLeft' | 'upRight' | 'downLeft' | 'downRight';
export type Dir = OrthoDir | DiagDir;

/** Les 8 directions : d'abord les 4 orthogonales, puis les 4 diagonales. */
export const DIRS: readonly Dir[] = ['up', 'down', 'left', 'right', 'upLeft', 'upRight', 'downLeft', 'downRight'];

export function isDiagonal(d: Dir): d is DiagDir {
  return d === 'upLeft' || d === 'upRight' || d === 'downLeft' || d === 'downRight';
}

export type Terrain = 'floor' | 'wall' | 'goal';
export type WorldId = 'classique' | 'prairie' | 'canyon' | 'volcan' | 'glace' | 'ciel' | 'espace';

/** Ordre des mondes du jeu. */
export const WORLDS: readonly WorldId[] = [
  'classique',
  'prairie',
  'canyon',
  'volcan',
  'glace',
  'ciel',
  'espace',
];

/** Pouvoirs : gant aimant, poussée double, téléporteur. */
export type PowerId = 'aimant' | 'double' | 'teleport';

/** Les pouvoirs, dans l'ordre de leur déblocage. */
export const POWER_IDS: readonly PowerId[] = ['aimant', 'double', 'teleport'];

export interface Vec {
  x: number;
  y: number;
}

export interface BoxDef extends Vec {
  weight: 1 | 2 | 3 | 4;
}

export interface LevelDef {
  id: string;
  name: string;
  world: WorldId;
  timeLimitSec: number | null;
  width: number;
  height: number;
  /** Row-major, index = y * width + x. */
  terrain: Terrain[];
  boxes: BoxDef[];
  /** starts[0] = joueur 1 ; longueur 1 à 4. */
  starts: Vec[];
  /** Charges données par l'en-tête `powers:` (les pouvoirs absents gardent la valeur par défaut du monde). */
  powers?: Partial<Record<PowerId, number>>;
}

/** Durée d'un tick de simulation (20 ticks/s). */
export const TICK_MS = 50;
/** Ticks d'attente après un pas orthogonal sans poussée. */
export const WALK_TICKS = 3;
/** Ticks d'attente après un pas en diagonale. */
export const DIAGONAL_TICKS = 4;
/** Ticks d'attente après une poussée (toute la chaîne, et le joueur poussé). */
export const PUSH_TICKS = 4;
/** Ticks d'attente après s'être tourné vers une caisse ou un coéquipier (sans bouger). */
export const TURN_TICKS = 3;

/** Nature du dernier déplacement réussi d'un joueur. */
export type MoveKind = 'walk' | 'diagonal' | 'push';

export interface BoxState {
  /** Index dans level.boxes. */
  id: number;
  x: number;
  y: number;
  weight: 1 | 2 | 3 | 4;
}

export interface PlayerState {
  /** Index 0..playerCount-1 ; players[i].id === i. */
  id: number;
  x: number;
  y: number;
  alive: boolean;
  facing: Dir;
  cooldown: number;
  /** Dernier déplacement réussi (null tant que le joueur n'a pas bougé). */
  lastMove: MoveKind | null;
  /** Charges restantes de chaque pouvoir pour ce niveau (0 si le pouvoir n'est pas débloqué). */
  charges: Record<PowerId, number>;
}

export type GameStatus = 'playing' | 'won' | 'lost';

export interface GameState {
  tick: number;
  /** Ticks restants ; `null` = sans limite de temps (jamais de défaite au temps). */
  ticksLeft: number | null;
  status: GameStatus;
  playerCount: 1 | 2 | 3 | 4;
  boxes: BoxState[];
  players: PlayerState[];
}

export type GameEvent =
  | { type: 'moved'; player: number }
  | { type: 'blocked'; player: number }
  | { type: 'turned'; player: number }
  | { type: 'pushedBox'; player: number; box: number }
  | { type: 'pushedPlayer'; player: number; target: number }
  | { type: 'powerUsed'; player: number; power: PowerId }
  | { type: 'boxOnGoal'; box: number }
  | { type: 'won' }
  | { type: 'lost'; reason: 'time' };
