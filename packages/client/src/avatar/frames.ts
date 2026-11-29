// Images d'un avatar : 4 vues × (debout, clignement, 4 images de marche, pose « pousse »).
// Logique pure (sans Phaser) : choix de la vue et de l'image, clés des textures.

import { avatarKey, type AvatarConfig, type Dir } from '@sokoban/core';

export const AVATAR_VIEWS = ['down', 'up', 'left', 'right'] as const;
export type AvatarView = (typeof AVATAR_VIEWS)[number];

export const AVATAR_POSES = ['stand', 'blink', 'walk0', 'walk1', 'walk2', 'walk3', 'push'] as const;
export type AvatarPose = (typeof AVATAR_POSES)[number];

export interface AvatarFrame {
  view: AvatarView;
  pose: AvatarPose;
}

/** Toutes les images d'un avatar (28). */
export const ALL_FRAMES: readonly AvatarFrame[] = AVATAR_VIEWS.flatMap((view) => AVATAR_POSES.map((pose) => ({ view, pose })));

/** Portrait seul (vignettes) : de face, debout. */
export const PORTRAIT: readonly AvatarFrame[] = [{ view: 'down', pose: 'stand' }];

/** Taille d'une image, en unités du dessin SVG : toute la case en largeur, 1,25 case en hauteur. */
export const FRAME_W = 100;
export const FRAME_H = 125;

/** Une diagonale prend la vue de sa composante horizontale (comme les anciennes images). */
export function viewForFacing(facing: Dir): AvatarView {
  switch (facing) {
    case 'up':
      return 'up';
    case 'down':
      return 'down';
    case 'left':
    case 'upLeft':
    case 'downLeft':
      return 'left';
    default:
      return 'right';
  }
}

/** Image de marche selon le trajet parcouru (en cases) : un pas par case, 4 images pour 2 pas. */
export function walkPose(travel: number): AvatarPose {
  const i = ((Math.floor(travel * 2) % 4) + 4) % 4;
  return AVATAR_POSES[2 + i]!;
}

/** Image à afficher : pousse, sinon marche, sinon debout (yeux fermés pendant un clignement). */
export function playerPose(s: { pushing: boolean; moving: boolean; travel: number; blink: boolean }): AvatarPose {
  if (s.pushing) return 'push';
  if (s.moving) return walkPose(s.travel);
  return s.blink ? 'blink' : 'stand';
}

/** Préfixe des clés de texture des avatars. */
export const AVATAR_TEXTURE_PREFIX = 'avatar:';

/** Clé de texture d'une image d'avatar, ex. « avatar:1-2-3-1-3-3:left:walk2 ». */
export function frameKey(avatar: AvatarConfig, view: AvatarView, pose: AvatarPose): string {
  return `${AVATAR_TEXTURE_PREFIX}${avatarKey(avatar)}:${view}:${pose}`;
}
