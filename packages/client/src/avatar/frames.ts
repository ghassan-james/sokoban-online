// Images d'un avatar : 4 vues × (debout, clignement, pas A, pas B). La pose « pousse » et le
// rebond de la marche sont faits par BoardView en déformant l'image debout.
// Logique pure (sans Phaser) : choix de la vue et de l'image, clés des textures.

import { avatarKey, type AvatarConfig, type Dir } from '@sokoban/core';

export const AVATAR_VIEWS = ['down', 'up', 'left', 'right'] as const;
export type AvatarView = (typeof AVATAR_VIEWS)[number];

export const AVATAR_POSES = ['stand', 'blink', 'walkA', 'walkB'] as const;
export type AvatarPose = (typeof AVATAR_POSES)[number];

export interface AvatarFrame {
  view: AvatarView;
  pose: AvatarPose;
}

/** Toutes les images d'un avatar (16). */
export const ALL_FRAMES: readonly AvatarFrame[] = AVATAR_VIEWS.flatMap((view) => AVATAR_POSES.map((pose) => ({ view, pose })));

/** Portrait seul (vignettes) : de face, debout. */
export const PORTRAIT: readonly AvatarFrame[] = [{ view: 'down', pose: 'stand' }];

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

/** Image de marche selon le trajet parcouru (en cases) : pas A, debout, pas B, debout (deux cases). */
export function walkPose(travel: number): AvatarPose {
  const i = ((Math.floor(travel * 2) % 4) + 4) % 4;
  return (['walkA', 'stand', 'walkB', 'stand'] as const)[i]!;
}

/** Image à afficher : debout en poussant, sinon marche, sinon debout (yeux fermés pendant un clignement). */
export function playerPose(s: { pushing: boolean; moving: boolean; travel: number; blink: boolean }): AvatarPose {
  if (s.pushing) return 'stand';
  if (s.moving) return walkPose(s.travel);
  return s.blink ? 'blink' : 'stand';
}

/** Préfixe des clés de texture des avatars. */
export const AVATAR_TEXTURE_PREFIX = 'avatar:';

/** Clé de texture d'une image d'avatar, ex. « avatar:1-2-3-1-3-3:left:walkA ». */
export function frameKey(avatar: AvatarConfig, view: AvatarView, pose: AvatarPose): string {
  return `${AVATAR_TEXTURE_PREFIX}${avatarKey(avatar)}:${view}:${pose}`;
}
