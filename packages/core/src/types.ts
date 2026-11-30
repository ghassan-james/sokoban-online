export type OrthoDir = 'up' | 'down' | 'left' | 'right';
export type DiagDir = 'upLeft' | 'upRight' | 'downLeft' | 'downRight';
export type Dir = OrthoDir | DiagDir;

/** Les 8 directions : d'abord les 4 orthogonales, puis les 4 diagonales. */
export const DIRS: readonly Dir[] = ['up', 'down', 'left', 'right', 'upLeft', 'upRight', 'downLeft', 'downRight'];

export function isDiagonal(d: Dir): d is DiagDir {
  return d === 'upLeft' || d === 'upRight' || d === 'downLeft' || d === 'downRight';
}

/**
 * Nature d'une case. `trap` et `spikes` suivent le rythme du niveau (`LevelDef.rhythm`),
 * `trapOffbeat` et `spikesOffbeat` le rythme inversé (dangereuses quand les autres sont calmes) ;
 * `door` est ouverte tant qu'assez de `button` sont pressés (`LevelDef.buttonsNeeded`).
 * `ice` fait glisser, `crack` casse en `hole` (trou) quand on la quitte, les `conveyor*` emportent
 * ce qui est dessus, `turret` est un mur qui tire (voir `turretShots`).
 * Pendant la partie, une case peut changer (lave, trappe ou trou bouchés par une caisse,
 * fissure cassée) : voir `GameState.cells` et `cellAt`.
 */
export type Terrain =
  | 'floor'
  | 'wall'
  | 'goal'
  | 'lava'
  | 'trap'
  | 'spikes'
  | 'trapOffbeat'
  | 'spikesOffbeat'
  | 'button'
  | 'door'
  | 'ice'
  | 'crack'
  | 'hole'
  | 'conveyorUp'
  | 'conveyorDown'
  | 'conveyorLeft'
  | 'conveyorRight'
  | 'turret';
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

/** Couleurs des caisses et objectifs colorés. */
export type BoxColor = 'rouge' | 'vert' | 'bleu' | 'jaune';
export const BOX_COLORS: readonly BoxColor[] = ['rouge', 'vert', 'bleu', 'jaune'];

/** Objets ramassables : sablier (+temps), charge de pouvoir, cœur (coop), retour arrière (solo). */
export type ItemKind = 'sablier' | 'charge' | 'coeur' | 'retour';

/**
 * Rythme des trappes et piques, en ticks : `off` ticks calmes (fermées, rentrées), puis `on` ticks
 * dangereux (ouvertes, sorties), et ainsi de suite. Le niveau commence au début d'une phase calme.
 */
export interface Rhythm {
  on: number;
  off: number;
}

/** Rythme par défaut : 2 s calmes, 2 s dangereuses. */
export const DEFAULT_RHYTHM: Rhythm = { on: 40, off: 40 };

export interface Vec {
  x: number;
  y: number;
}

export interface BoxDef extends Vec {
  weight: 1 | 2 | 3 | 4;
  /** Caisse de couleur : ne compte que sur un objectif de la même couleur (absent = caisse ordinaire). */
  color?: BoxColor;
}

export interface ItemDef extends Vec {
  kind: ItemKind;
  /** Pouvoir rechargé (objet `charge` seulement). */
  power?: PowerId;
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
  /** Couleur des objectifs colorés, par index de case (un objectif absent de la table est ordinaire). */
  goalColors: Record<number, BoxColor>;
  /** Objets posés dans le niveau ; un objet peut être caché sous une caisse (même case). */
  items: ItemDef[];
  /** Rythme des trappes et piques (en-tête `rhythm:`, sinon `DEFAULT_RHYTHM`). */
  rhythm: Rhythm;
  /**
   * Boutons à presser en même temps pour ouvrir les portes, pour 1, 2, 3 et 4 joueurs
   * (en-tête `buttons:`, sinon tous les boutons du niveau).
   */
  buttonsNeeded: readonly [number, number, number, number];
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
/** Temps ajouté par un sablier (30 s). */
export const HOURGLASS_TICKS = 30_000 / TICK_MS;
/** Glace : une case de glissade tous les SLIDE_TICKS ticks (aux ticks multiples de cette valeur). */
export const SLIDE_TICKS = 2;
/** Tapis roulants : une case tous les CONVEYOR_TICKS ticks (aux ticks multiples de cette valeur). */
export const CONVEYOR_TICKS = 4;
/** Tourelles : un tir tous les TURRET_TICKS ticks (3 s), aux ticks multiples de cette valeur. */
export const TURRET_TICKS = 60;

/** Nature du dernier déplacement réussi d'un joueur. */
export type MoveKind = 'walk' | 'diagonal' | 'push';

export interface BoxState {
  /** Index dans level.boxes. */
  id: number;
  x: number;
  y: number;
  weight: 1 | 2 | 3 | 4;
  color?: BoxColor;
  /** Glisse sur la glace dans cette direction (absent = immobile). */
  slide?: Dir;
}

export interface ItemState extends ItemDef {
  /** Index dans level.items. Un objet ramassé disparaît de `GameState.items`. */
  id: number;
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
  /** Cœurs portés (coop) : chacun ramène automatiquement un fantôme à côté du porteur. */
  hearts: number;
  /** Retours arrière disponibles (solo ; voir `applyUndo`). */
  undos: number;
  /** Glisse sur la glace dans cette direction : il ne peut rien faire d'autre (absent = libre). */
  slide?: Dir;
  /** Joueur parti (déconnecté en coop) : fantôme qu'aucun cœur ne ramène (absent = présent). */
  gone?: true;
}

export type GameStatus = 'playing' | 'won' | 'lost';

export interface GameState {
  tick: number;
  /** Ticks restants ; `null` = sans limite de temps (jamais de défaite au temps). */
  ticksLeft: number | null;
  status: GameStatus;
  playerCount: 1 | 2 | 3 | 4;
  /** Caisses restantes (une caisse tombée dans la lave ou une trappe disparaît ; garder `id`). */
  boxes: BoxState[];
  players: PlayerState[];
  /** Objets pas encore ramassés. */
  items: ItemState[];
  /** Cases dont le terrain a changé depuis le début du niveau (index de case → nouveau terrain). */
  cells: Record<number, Terrain>;
  /** Pouvoirs débloqués dans cette partie (une charge ramassée n'a d'effet que pour eux). */
  powers: PowerId[];
}

/** Cause d'une mort. */
export type DeathCause = 'lava' | 'trap' | 'spikes' | 'hole' | 'shot';

/** Raison d'une défaite : temps écoulé, mort en solo, ou plus assez de joueurs vivants en coop. */
export type LostReason = 'time' | 'death' | 'notEnoughPlayers';

export type GameEvent =
  | { type: 'moved'; player: number }
  | { type: 'blocked'; player: number }
  | { type: 'turned'; player: number }
  | { type: 'pushedBox'; player: number; box: number }
  | { type: 'pushedPlayer'; player: number; target: number }
  | { type: 'powerUsed'; player: number; power: PowerId }
  | { type: 'boxOnGoal'; box: number }
  /** Caisse disparue (lave ou trappe ouverte) en (x, y) ; la case est devenue du sol. */
  | { type: 'boxSunk'; box: number; x: number; y: number; cause: 'lava' | 'trap' | 'hole' }
  /** Déplacement forcé d'une case : glissade sur la glace ou tapis roulant. */
  | { type: 'forcedMove'; kind: 'player' | 'box'; id: number; cause: 'ice' | 'conveyor' }
  /** Un sol fissuré vient de casser : la case (x, y) est devenue un trou. */
  | { type: 'cracked'; x: number; y: number }
  /** La tourelle en (x, y) tire (lignes : `turretShots`). */
  | { type: 'shot'; x: number; y: number }
  | { type: 'died'; player: number; cause: DeathCause }
  | { type: 'itemTaken'; player: number; item: number; kind: ItemKind }
  /** Fantôme `player` ramené à la vie par le cœur de `by`. */
  | { type: 'revived'; player: number; by: number }
  /** Les portes viennent de s'ouvrir ou de se fermer. */
  | { type: 'doors'; open: boolean }
  | { type: 'won' }
  | { type: 'lost'; reason: LostReason };
