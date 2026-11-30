// Texture des icônes en pixel art (render/icons.ts), créée une fois pour tout le jeu.

import * as Phaser from 'phaser';
import { ICON_NAMES, ICON_PX, ICONS_KEY, paintIcon } from './icons';

/** Crée la texture des icônes si besoin ; chaque icône est une image nommée comme elle. */
export function ensureIconTexture(textures: Phaser.Textures.TextureManager): void {
  if (textures.exists(ICONS_KEY)) return;
  const tex = textures.createCanvas(ICONS_KEY, ICON_PX * ICON_NAMES.length, ICON_PX);
  if (!tex) return;
  ICON_NAMES.forEach((name, i) => {
    paintIcon(tex.context, name, i * ICON_PX, 0, 1);
    tex.add(name, 0, i * ICON_PX, 0, ICON_PX, ICON_PX);
  });
  tex.refresh();
  tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
}
