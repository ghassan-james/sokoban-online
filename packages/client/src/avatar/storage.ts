// Avatar choisi sur cet appareil, gardé dans le navigateur (localStorage, sous try/catch).

import { sanitizeAvatar, type AvatarConfig } from '@sokoban/core';

export const AVATAR_KEY = 'sokoban-online/avatar/v1';

function defaultStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Avatar enregistré, ou null si le joueur n'en a jamais choisi (en coop, le serveur lui donne
 * alors le personnage tout fait de sa place). Un enregistrement abîmé est réparé champ par champ.
 */
export function loadAvatar(storage: Storage | null = defaultStorage()): AvatarConfig | null {
  try {
    const raw = storage?.getItem(AVATAR_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    return sanitizeAvatar(parsed);
  } catch {
    return null;
  }
}

export function saveAvatar(avatar: AvatarConfig, storage: Storage | null = defaultStorage()): void {
  try {
    storage?.setItem(AVATAR_KEY, JSON.stringify(sanitizeAvatar(avatar)));
  } catch {
    // Stockage indisponible : l'avatar ne sera simplement pas mémorisé.
  }
}

// --- Taille des personnages à l'écran (réglage propre à cet appareil) ----------------------

export const AVATAR_SIZE_KEY = 'sokoban-online/avatar-size/v1';

/** Tailles proposées : facteur appliqué à la boîte du joueur (1 = toute la largeur de la case). */
export const AVATAR_SIZES = [
  { label: 'Petite', scale: 0.72 },
  { label: 'Moyenne', scale: 0.85 },
  { label: 'Grande', scale: 1 },
] as const;

/** Taille par défaut : « Moyenne ». */
export const DEFAULT_AVATAR_SIZE = 1;

export function loadAvatarSize(storage: Storage | null = defaultStorage()): number {
  try {
    const n = Number(storage?.getItem(AVATAR_SIZE_KEY));
    const raw = storage?.getItem(AVATAR_SIZE_KEY);
    if (raw == null || !Number.isInteger(n) || n < 0 || n >= AVATAR_SIZES.length) return DEFAULT_AVATAR_SIZE;
    return n;
  } catch {
    return DEFAULT_AVATAR_SIZE;
  }
}

export function saveAvatarSize(index: number, storage: Storage | null = defaultStorage()): void {
  try {
    storage?.setItem(AVATAR_SIZE_KEY, String(index));
  } catch {
    // Stockage indisponible : la taille ne sera pas mémorisée.
  }
}

export function avatarScale(storage: Storage | null = defaultStorage()): number {
  return AVATAR_SIZES[loadAvatarSize(storage)]!.scale;
}
