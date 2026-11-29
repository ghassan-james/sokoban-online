export type Dir = 'up' | 'down' | 'left' | 'right';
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
}

/** Durée d'un tick de simulation (10 ticks/s). */
export const TICK_MS = 100;
/** Nombre de ticks d'attente après chaque déplacement. */
export const MOVE_COOLDOWN_TICKS = 2;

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
}

export type GameStatus = 'playing' | 'won' | 'lost';

export interface GameState {
  tick: number;
  ticksLeft: number;
  status: GameStatus;
  playerCount: 1 | 2 | 3 | 4;
  boxes: BoxState[];
  players: PlayerState[];
}

export type GameEvent =
  | { type: 'moved'; player: number }
  | { type: 'blocked'; player: number }
  | { type: 'pushedBox'; player: number; box: number }
  | { type: 'pushedPlayer'; player: number; target: number }
  | { type: 'boxOnGoal'; box: number }
  | { type: 'won' }
  | { type: 'lost'; reason: 'time' };
