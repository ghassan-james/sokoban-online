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
