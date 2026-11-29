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
