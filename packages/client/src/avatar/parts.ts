// Personnages = variantes du perso de base. Les pièces (corps par tenue et par pas, cheveux de
// derrière et de devant par coiffure) sont tirées des images du joueur par
// tools/assets/avatar_parts.py, dans deux atlas : avatarParts.png (couleurs d'origine) et
// avatarZones.png (zone de chaque pixel). Ici, logique pure (sans DOM) : on superpose les pièces
// d'une image et on recolore chaque zone en gardant ses nuances.

import type { AvatarConfig } from '@sokoban/core';
import type { AvatarPose, AvatarView } from './frames';
import { colorTargets, type Rgb } from './palette';

export const PARTS_KEY = 'avatarParts';
export const ZONES_KEY = 'avatarZones';

/** Taille d'une case de l'atlas (cadre commun à toutes les vues du perso de base). */
export const CELL_W = 86;
export const CELL_H = 109;

export const OUTFIT_COUNT = 3;
export const HAIR_COUNT = 6;
/** Images du corps pour chaque tenue : debout, pas A, pas B. */
const BODY_IMAGES = 3;

/** Zones (même numérotation que le script Python). */
export const Zone = { keep: 0, skin: 1, hair: 2, eyes: 3, shirt: 4, outfit: 5, gloves: 6, shoes: 7 } as const;
export const ZONE_COUNT = 8;

const VIEW_ROW: Readonly<Record<AvatarView, number>> = { down: 0, up: 1, left: 2, right: 3 };

/** Colonnes de l'atlas : 9 corps, puis 6 cheveux de derrière, puis 6 cheveux de devant. */
export const ATLAS_COLS = OUTFIT_COUNT * BODY_IMAGES + 2 * HAIR_COUNT;
export const ATLAS_W = ATLAS_COLS * CELL_W;
export const ATLAS_H = 4 * CELL_H;

/** Image RGBA (ImageData, PNG décodé…). */
export interface Pixels {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

function bodyImage(pose: AvatarPose): number {
  return pose === 'walkA' ? 1 : pose === 'walkB' ? 2 : 0;
}

/** Cases de l'atlas à superposer, dans l'ordre : cheveux de derrière, corps, cheveux de devant. */
export function layerCells(avatar: AvatarConfig, view: AvatarView, pose: AvatarPose): { x: number; y: number }[] {
  const y = VIEW_ROW[view] * CELL_H;
  const outfit = Math.min(OUTFIT_COUNT - 1, Math.max(0, avatar.outfit));
  const hair = Math.min(HAIR_COUNT - 1, Math.max(0, avatar.hair));
  const cols = [OUTFIT_COUNT * BODY_IMAGES + hair, outfit * BODY_IMAGES + bodyImage(pose), OUTFIT_COUNT * BODY_IMAGES + HAIR_COUNT + hair];
  return cols.map((c) => ({ x: c * CELL_W, y }));
}

// --- Recoloration ----------------------------------------------------------------------------

/** Luminosité (0 à 1) d'une couleur. */
export function luminance(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/**
 * Luminosités de référence de chaque zone sur le perso de base : ombre, teinte principale,
 * reflet. La teinte principale prend la nouvelle couleur ; ombres et reflets suivent.
 */
const ZONE_REFS: Readonly<Partial<Record<number, readonly [number, number, number]>>> = {
  [Zone.skin]: [0.05, 0.85, 0.95],
  [Zone.hair]: [0.03, 0.19, 0.33],
  [Zone.outfit]: [0.08, 0.47, 0.62],
  [Zone.gloves]: [0.25, 0.8, 0.92],
};

const mixC = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const shadowOf = (c: Rgb): Rgb => [c[0] * 0.24, c[1] * 0.2, c[2] * 0.26 + 10];
const lightOf = (c: Rgb): Rgb => mixC(c, [255, 255, 255], 0.6);

/** Nouvelle couleur d'un pixel de la zone : même position entre ombre, teinte et reflet. */
export function recolor(r: number, g: number, b: number, zone: number, target: Rgb): Rgb {
  const ref = ZONE_REFS[zone];
  if (!ref) return [r, g, b];
  const [lo, mid, hi] = ref;
  const l = luminance(r, g, b);
  if (l <= mid) return mixC(target, shadowOf(target), Math.min(1, (mid - l) / (mid - lo)));
  return mixC(target, lightOf(target), Math.min(1, (l - mid) / (hi - mid)));
}

/** Trait des yeux fermés. */
const LASH: Rgb = [58, 36, 32];
/** Teinte principale de la peau du perso de base (paupières quand la peau n'est pas changée). */
const BASE_SKIN: Rgb = [248, 211, 182];

/**
 * Image d'un avatar (CELL_W × CELL_H, RGBA) composée à partir des deux atlas. Le perso tout fait
 * n° 1 (tous les choix à 0) redonne exactement l'image d'origine du joueur.
 */
export function composeFrame(parts: Pixels, zones: Pixels, avatar: AvatarConfig, view: AvatarView, pose: AvatarPose): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(CELL_W * CELL_H * 4);
  const targets = colorTargets(avatar);
  const skin = targets[Zone.skin] ?? null;
  const blink = pose === 'blink';
  for (const cell of layerCells(avatar, view, pose)) {
    for (let y = 0; y < CELL_H; y++) {
      for (let x = 0; x < CELL_W; x++) {
        const si = ((cell.y + y) * parts.width + cell.x + x) * 4;
        const a = parts.data[si + 3]!;
        if (a === 0) continue;
        const zone = zones.data[si]! >> 4;
        let r = parts.data[si]!;
        let g = parts.data[si + 1]!;
        let b = parts.data[si + 2]!;
        if (blink && zone === Zone.eyes) {
          // Paupière : couleur de la peau, et un trait sous l'œil.
          const below = y + 1 < CELL_H ? zones.data[si + parts.width * 4]! >> 4 : -1;
          [r, g, b] = below === Zone.eyes ? (skin ?? BASE_SKIN) : LASH;
        } else {
          const target = targets[zone];
          if (target) [r, g, b] = recolor(r, g, b, zone, target);
        }
        const oi = (y * CELL_W + x) * 4;
        const la = a / 255;
        const oa = out[oi + 3]! / 255;
        const na = la + oa * (1 - la);
        out[oi] = Math.round((r * la + out[oi]! * oa * (1 - la)) / na);
        out[oi + 1] = Math.round((g * la + out[oi + 1]! * oa * (1 - la)) / na);
        out[oi + 2] = Math.round((b * la + out[oi + 2]! * oa * (1 - la)) / na);
        out[oi + 3] = Math.round(na * 255);
      }
    }
  }
  return out;
}
