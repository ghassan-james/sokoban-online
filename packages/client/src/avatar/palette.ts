// Couleurs et noms français des choix d'un avatar. Le premier choix de chaque couleur est celle
// du perso de base (gardée telle quelle, sans recoloration).

import type { AvatarConfig, AvatarPart } from '@sokoban/core';

export type Rgb = readonly [number, number, number];

export const SKIN_TONES = ['#f8d3b6', '#fde3d0', '#e8b48c', '#c98c62', '#99623f', '#6b4129'] as const;
export const HAIR_COLORS = ['#0c3a4f', '#2c2427', '#4f3022', '#8a5a30', '#e3b84e', '#b8481f', '#d86f9c', '#d9d9e2'] as const;
export const OUTFIT_COLORS = ['#4e7bd6', '#cf3f38', '#3f9b4c', '#e8a92c', '#8352c8', '#e66fa5', '#545b68', '#8c5a34'] as const;
/** Gants : jaunes (base), rouges, verts, blancs, puis « aucun » (mains nues, couleur de la peau). */
export const GLOVE_COLORS = ['#fbe562', '#d8473a', '#5bb04c', '#f2f2f2'] as const;

export const PART_LABELS: Readonly<Record<AvatarPart, string>> = {
  skin: 'Peau',
  hair: 'Coiffure',
  hairColor: 'Cheveux',
  outfit: 'Tenue',
  outfitColor: 'Couleur tenue',
  accessory: 'Gants',
};

export const CHOICE_NAMES: Readonly<Record<AvatarPart, readonly string[]>> = {
  skin: ['Clair', 'Très clair', 'Doré', 'Mat', 'Brun', 'Foncé'],
  hair: ['En pics', 'Court', 'Longs', 'Queue de cheval', 'Couettes', 'Chignon'],
  hairColor: ['Bleu nuit', 'Noir', 'Brun', 'Châtain', 'Blond', 'Roux', 'Rose', 'Blanc'],
  outfit: ['Salopette', 'T-shirt et short', 'Robe-salopette'],
  outfitColor: ['Bleu', 'Rouge', 'Vert', 'Jaune', 'Violet', 'Rose', 'Gris', 'Marron'],
  accessory: ['Jaunes', 'Rouges', 'Verts', 'Blancs', 'Sans gants'],
};

/** Couleur montrée à côté du choix (parties « couleur » seulement). */
export function swatchFor(part: AvatarPart, index: number): string | null {
  if (part === 'skin') return SKIN_TONES[index] ?? null;
  if (part === 'hairColor') return HAIR_COLORS[index] ?? null;
  if (part === 'outfitColor') return OUTFIT_COLORS[index] ?? null;
  if (part === 'accessory') return GLOVE_COLORS[index] ?? null;
  return null;
}

export function hexToRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Nouvelle teinte principale de chaque zone (indice = numéro de zone, voir parts.ts), ou
 * undefined pour garder les couleurs d'origine. Zones : 1 peau, 2 cheveux, 5 tenue, 6 gants.
 */
export function colorTargets(a: AvatarConfig): (Rgb | undefined)[] {
  const out: (Rgb | undefined)[] = [];
  const skin = SKIN_TONES[a.skin];
  if (a.skin !== 0 && skin) out[1] = hexToRgb(skin);
  const hair = HAIR_COLORS[a.hairColor];
  if (a.hairColor !== 0 && hair) out[2] = hexToRgb(hair);
  const outfit = OUTFIT_COLORS[a.outfitColor];
  if (a.outfitColor !== 0 && outfit) out[5] = hexToRgb(outfit);
  const gloves = GLOVE_COLORS[a.accessory];
  if (a.accessory !== 0) out[6] = hexToRgb(gloves ?? skin ?? SKIN_TONES[0]);
  return out;
}
