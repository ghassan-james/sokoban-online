// Thèmes des mondes (nom, couleur) et sprites communs (sans Phaser). Le décor des mondes est
// dessiné par le code : voir render/decor/.

import type { WorldId } from '@sokoban/core';

/** Nom affiché et couleur claire du monde. */
const WORLD_INFO: Record<WorldId, { name: string; accent: number }> = {
  classique: { name: 'Classique', accent: 0xf3c27c },
  prairie: { name: 'Prairie', accent: 0xb7e46d },
  canyon: { name: 'Canyon', accent: 0xf0b56a },
  volcan: { name: 'Volcan', accent: 0xff7139 },
  glace: { name: 'Glace', accent: 0xdff8ff },
  ciel: { name: 'Ciel', accent: 0xffffff },
  espace: { name: 'Espace', accent: 0x83f5ff },
};

/** Clés de textures des sprites communs à tous les mondes. */
export const SPRITES = {
  box: 'box',
  boxOnTarget: 'boxOnTarget',
  playerUp: 'playerUp',
  playerDown: 'playerDown',
  playerLeft: 'playerLeft',
  playerRight: 'playerRight',
} as const;

/** Monde du fond des menus : celui du dernier niveau joué, sinon la Prairie. */
export function menuWorld(save: { lastWorld: WorldId | null }): WorldId {
  return save.lastWorld ?? 'prairie';
}

export interface Theme {
  key: WorldId;
  name: string;
  /** Couleur claire du monde (titres, liserés). */
  accent: number;
}

export function themeFor(world: WorldId): Theme {
  return { key: world, name: WORLD_INFO[world].name, accent: WORLD_INFO[world].accent };
}

/** Liste [clé de texture, chemin relatif à la racine publique] des images à précharger. */
export function assetManifest(): [key: string, url: string][] {
  return Object.values(SPRITES).map((s): [string, string] => [s, `assets/sprites/${s}.png`]);
}
