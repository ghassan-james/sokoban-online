// Personnages personnalisables : description d'un avatar par des indices bornés, validation
// (côté serveur, à l'entrée d'une salle), personnages tout faits et tirage au hasard.
// Le dessin (SVG) est fait par le client ; ici, seulement des nombres.

/** Accessoires : aucun, lunettes, chapeau, nœud, casque audio. */
export type AvatarAccessory = 0 | 1 | 2 | 3 | 4;

export interface AvatarConfig {
  /** Ton de peau (0 à 5). */
  skin: number;
  /** Coiffure (0 à 5). */
  hair: number;
  /** Couleur des cheveux (0 à 7). */
  hairColor: number;
  /** Tenue (0 à 5). */
  outfit: number;
  /** Couleur de la tenue (0 à 7). */
  outfitColor: number;
  /** Accessoire (0 à 4) : aucun, lunettes, chapeau, nœud, casque audio. */
  accessory: number;
}

export type AvatarPart = keyof AvatarConfig;

/** Nombre de choix de chaque partie (les indices vont de 0 à n - 1). */
export const AVATAR_CHOICES: Readonly<Record<AvatarPart, number>> = {
  skin: 6,
  hair: 6,
  hairColor: 8,
  outfit: 6,
  outfitColor: 8,
  accessory: 5,
};

/** Ordre des parties (réglages de l'éditeur, clé de cache). */
export const AVATAR_PARTS: readonly AvatarPart[] = ['skin', 'hair', 'hairColor', 'outfit', 'outfitColor', 'accessory'];

export interface AvatarPreset {
  /** Nom français affiché sous le personnage. */
  name: string;
  avatar: AvatarConfig;
}

/** Huit personnages tout faits, à choisir d'un clic puis à modifier. */
export const AVATAR_PRESETS: readonly AvatarPreset[] = [
  { name: 'Capucine', avatar: { skin: 1, hair: 2, hairColor: 3, outfit: 1, outfitColor: 3, accessory: 3 } },
  { name: 'Basile', avatar: { skin: 3, hair: 0, hairColor: 0, outfit: 0, outfitColor: 4, accessory: 0 } },
  { name: 'Lilou', avatar: { skin: 0, hair: 5, hairColor: 2, outfit: 3, outfitColor: 6, accessory: 0 } },
  { name: 'Nino', avatar: { skin: 4, hair: 1, hairColor: 1, outfit: 2, outfitColor: 0, accessory: 4 } },
  { name: 'Maïa', avatar: { skin: 5, hair: 3, hairColor: 1, outfit: 4, outfitColor: 5, accessory: 1 } },
  { name: 'Théo', avatar: { skin: 2, hair: 4, hairColor: 4, outfit: 5, outfitColor: 2, accessory: 2 } },
  { name: 'Rose', avatar: { skin: 1, hair: 1, hairColor: 5, outfit: 3, outfitColor: 7, accessory: 3 } },
  { name: 'Ilyes', avatar: { skin: 3, hair: 0, hairColor: 6, outfit: 2, outfitColor: 1, accessory: 1 } },
];

/** Avatar par défaut : le premier personnage tout fait. */
export const DEFAULT_AVATAR: AvatarConfig = AVATAR_PRESETS[0]!.avatar;

function validIndex(v: unknown, count: number): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < count;
}

/**
 * Avatar sûr à partir de n'importe quelle valeur reçue : chaque champ qui n'est pas un indice
 * entier valide prend celui de `fallback` (l'avatar par défaut si rien n'est donné). Les champs
 * inconnus sont ignorés. Le résultat est toujours un nouvel objet.
 */
export function sanitizeAvatar(x: unknown, fallback: AvatarConfig = DEFAULT_AVATAR): AvatarConfig {
  const o = typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {};
  const out = {} as AvatarConfig;
  for (const part of AVATAR_PARTS) {
    const v = o[part];
    out[part] = validIndex(v, AVATAR_CHOICES[part]) ? v : fallback[part];
  }
  return out;
}

/** Avatar tiré au hasard avec `rand` (valeurs dans [0, 1), comme Math.random). */
export function randomAvatar(rand: () => number): AvatarConfig {
  const out = {} as AvatarConfig;
  for (const part of AVATAR_PARTS) {
    const n = AVATAR_CHOICES[part];
    const r = rand();
    const i = Number.isFinite(r) ? Math.floor(r * n) : 0;
    out[part] = Math.min(n - 1, Math.max(0, i));
  }
  return out;
}

/** Deux avatars identiques. */
export function sameAvatar(a: AvatarConfig, b: AvatarConfig): boolean {
  return AVATAR_PARTS.every((p) => a[p] === b[p]);
}

/** Clé courte et stable d'un avatar (cache des textures), ex. « 1-2-3-1-3-3 ». */
export function avatarKey(a: AvatarConfig): string {
  return AVATAR_PARTS.map((p) => a[p]).join('-');
}
