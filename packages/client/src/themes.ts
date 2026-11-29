// Thèmes graphiques des mondes et choix des variantes de mur (sans Phaser).

import type { LevelDef, WorldId } from '@sokoban/core';

export type WallVariant =
  | 'center'
  | 'top'
  | 'bottom'
  | 'left'
  | 'right'
  | 'top_left'
  | 'top_right'
  | 'bottom_left'
  | 'bottom_right';

export type FramePart =
  | 'border_top'
  | 'border_bottom'
  | 'border_left'
  | 'border_right'
  | 'corner_top_left'
  | 'corner_top_right'
  | 'corner_bottom_left'
  | 'corner_bottom_right';

export const WALL_VARIANTS: readonly WallVariant[] = [
  'center',
  'top',
  'bottom',
  'left',
  'right',
  'top_left',
  'top_right',
  'bottom_left',
  'bottom_right',
];

export const FRAME_PARTS: readonly FramePart[] = [
  'border_top',
  'border_bottom',
  'border_left',
  'border_right',
  'corner_top_left',
  'corner_top_right',
  'corner_bottom_left',
  'corner_bottom_right',
];

const FLOOR_SUFFIXES = ['a', 'b', 'c', 'd'] as const;

/** Nom affiché et couleurs du cadre (border_colors de main.py : clair, foncé). */
const WORLD_INFO: Record<WorldId, { name: string; accent: number; backing: number }> = {
  classique: { name: 'Classique', accent: 0xf3c27c, backing: 0x7c3f24 },
  prairie: { name: 'Prairie', accent: 0xb7e46d, backing: 0x5c8a3d },
  canyon: { name: 'Canyon', accent: 0xf0b56a, backing: 0x8d4f2d },
  volcan: { name: 'Volcan', accent: 0xff7139, backing: 0x541b22 },
  glace: { name: 'Glace', accent: 0xdff8ff, backing: 0x65b9db },
  ciel: { name: 'Ciel', accent: 0xffffff, backing: 0x7cc8f5 },
  espace: { name: 'Espace', accent: 0x83f5ff, backing: 0x7c5cff },
};

/** Clés de textures des sprites communs à tous les mondes. */
export const SPRITES = {
  box: 'box',
  boxOnTarget: 'boxOnTarget',
  goal: 'goal',
  playerUp: 'playerUp',
  playerDown: 'playerDown',
  playerLeft: 'playerLeft',
  playerRight: 'playerRight',
} as const;

export const BACKGROUND_KEY = 'background';

export interface Theme {
  key: WorldId;
  name: string;
  /** Clés de textures du sol, variantes a à d. */
  floors: string[];
  walls: Record<WallVariant, string>;
  /** Cadre décoratif ; null si le monde n'en a pas. */
  frame: Record<FramePart, string> | null;
  /** Couleur claire du monde (titres, liserés). */
  accent: number;
  /** Couleur opaque posée sous le cadre pour masquer les trous des images. */
  frameBacking: number;
}

const textureKey = (world: WorldId, file: string): string => `${world}/${file}`;

export function themeFor(world: WorldId): Theme {
  const walls = {} as Record<WallVariant, string>;
  for (const v of WALL_VARIANTS) walls[v] = textureKey(world, `wall_${v}`);
  const frame = {} as Record<FramePart, string>;
  for (const p of FRAME_PARTS) frame[p] = textureKey(world, p);
  return {
    key: world,
    name: WORLD_INFO[world].name,
    floors: FLOOR_SUFFIXES.map((s) => textureKey(world, `floor_${s}`)),
    walls,
    frame,
    accent: WORLD_INFO[world].accent,
    frameBacking: WORLD_INFO[world].backing,
  };
}

/** Liste [clé de texture, chemin relatif à la racine publique] de tout ce qu'il faut précharger. */
export function assetManifest(worlds: readonly WorldId[]): [key: string, url: string][] {
  const out: [string, string][] = [];
  for (const s of Object.values(SPRITES)) out.push([s, `assets/sprites/${s}.png`]);
  for (const w of worlds) {
    const t = themeFor(w);
    const all = [...t.floors, ...Object.values(t.walls), ...Object.values(t.frame ?? {})];
    for (const key of all) out.push([key, `assets/themes/${key}.png`]);
  }
  return out;
}

/**
 * Variante de mur selon les voisins (même logique que wall_variant_for de main.py) :
 * un côté est « ouvert » quand la case voisine n'est pas un mur ; hors de la grille
 * compte comme ouvert.
 */
export function wallVariant(level: LevelDef, x: number, y: number): WallVariant {
  const isWall = (nx: number, ny: number): boolean =>
    nx >= 0 && ny >= 0 && nx < level.width && ny < level.height && level.terrain[ny * level.width + nx] === 'wall';
  const top = !isWall(x, y - 1);
  const bottom = !isWall(x, y + 1);
  const left = !isWall(x - 1, y);
  const right = !isWall(x + 1, y);
  if (top && left) return 'top_left';
  if (top && right) return 'top_right';
  if (bottom && left) return 'bottom_left';
  if (bottom && right) return 'bottom_right';
  if (top) return 'top';
  if (bottom) return 'bottom';
  if (left) return 'left';
  if (right) return 'right';
  return 'center';
}

/** Variante de sol (a–d) d'une case, stable d'une partie à l'autre. */
export function floorIndex(x: number, y: number): number {
  return (x * 7 + y * 13) % 4;
}
