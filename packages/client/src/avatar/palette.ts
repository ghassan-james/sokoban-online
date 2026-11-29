// Couleurs et noms français des choix d'un avatar (dessins 100 % originaux, palette pastel).

import type { AvatarPart } from '@sokoban/core';

export const SKIN_TONES = ['#ffe3cf', '#f8cfac', '#e9b58c', '#cf966b', '#a36d49', '#744a30'] as const;
export const HAIR_COLORS = ['#7a5240', '#3d3340', '#f0cf78', '#e08550', '#efe9e4', '#f4a6c3', '#90c3ee', '#b8a3e6'] as const;
export const OUTFIT_COLORS = ['#ff9b8a', '#ffc08a', '#ffe08a', '#9fe0b4', '#8cc8f2', '#b8a6ee', '#f7a6cf', '#9aa3b8'] as const;

/** Encre des contours et des yeux : un prune très foncé, plus doux que le noir. */
export const INK = '#3a2a3c';

export const PART_LABELS: Readonly<Record<AvatarPart, string>> = {
  skin: 'Peau',
  hair: 'Coiffure',
  hairColor: 'Cheveux',
  outfit: 'Tenue',
  outfitColor: 'Couleur tenue',
  accessory: 'Accessoire',
};

export const CHOICE_NAMES: Readonly<Record<AvatarPart, readonly string[]>> = {
  skin: ['Très clair', 'Clair', 'Doré', 'Mat', 'Brun', 'Foncé'],
  hair: ['Court', 'Bouclé', 'Couettes', 'Chignon', 'En épis', 'Long'],
  hairColor: ['Châtain', 'Noir', 'Blond', 'Roux', 'Blanc', 'Rose', 'Bleu', 'Lavande'],
  outfit: ['T-shirt', 'Salopette', 'Sweat', 'Robe', 'Marinière', 'Veste'],
  outfitColor: ['Corail', 'Pêche', 'Citron', 'Menthe', 'Ciel', 'Lavande', 'Rose', 'Ardoise'],
  accessory: ['Aucun', 'Lunettes', 'Chapeau', 'Nœud', 'Casque audio'],
};

/** Couleur montrée à côté du choix (parties « couleur » seulement). */
export function swatchFor(part: AvatarPart, index: number): string | null {
  if (part === 'skin') return SKIN_TONES[index] ?? null;
  if (part === 'hairColor') return HAIR_COLORS[index] ?? null;
  if (part === 'outfitColor') return OUTFIT_COLORS[index] ?? null;
  return null;
}

function parseHex(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Mélange de deux couleurs « #rrggbb » : t = 0 → a, t = 1 → b. */
export function mix(a: string, b: string, t: number): string {
  const ca = parseHex(a);
  const cb = parseHex(b);
  const out = ca.map((v, i) => Math.round(v + (cb[i]! - v) * t));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Contour doux d'une couleur : la même, très assombrie vers l'encre. */
export const outline = (fill: string): string => mix(fill, INK, 0.72);
