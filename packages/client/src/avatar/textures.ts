// Textures Phaser des avatars : chaque image est composée à partir des atlas de pièces
// (parts.ts), puis gardée sous la clé « avatar:<avatar>:<vue>:<pose> ». Cache par clé ;
// les avatars inutilisés depuis un moment sont libérés quand il y en a trop.

import type * as Phaser from 'phaser';
import { avatarKey, type AvatarConfig, type Dir } from '@sokoban/core';
import { VISIBLE_FRAME } from '../render/sprite';
import { ALL_FRAMES, frameKey, viewForFacing, type AvatarFrame, type AvatarPose } from './frames';
import { CELL_H, CELL_W, composeFrame, PARTS_KEY, ZONES_KEY, type Pixels } from './parts';

/** Au-delà de ce nombre d'avatars en mémoire, les moins récents sont libérés. */
const MAX_AVATARS = 12;
/** Un avatar affiché il y a moins longtemps que ça n'est jamais libéré. */
const KEEP_MS = 3000;

interface Entry {
  keys: Set<string>;
  lastUsed: number;
}

const entries = new Map<string, Entry>();
/** Pixels des deux atlas, lus une fois par gestionnaire de textures. */
const atlases = new WeakMap<Phaser.Textures.TextureManager, { parts: Pixels; zones: Pixels } | null>();

function entryOf(avatar: AvatarConfig): Entry {
  const id = avatarKey(avatar);
  let e = entries.get(id);
  if (!e) entries.set(id, (e = { keys: new Set(), lastUsed: performance.now() }));
  return e;
}

/** Signale qu'un avatar est affiché (il ne sera pas libéré). */
export function touchAvatar(avatar: AvatarConfig): void {
  entryOf(avatar).lastUsed = performance.now();
}

function readPixels(textures: Phaser.Textures.TextureManager, key: string): Pixels | null {
  if (!textures.exists(key)) return null;
  const img = textures.get(key).getSourceImage() as CanvasImageSource & { width: number; height: number };
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, img.width, img.height);
}

function atlasOf(textures: Phaser.Textures.TextureManager): { parts: Pixels; zones: Pixels } | null {
  if (!atlases.has(textures)) {
    let value: { parts: Pixels; zones: Pixels } | null = null;
    try {
      const parts = readPixels(textures, PARTS_KEY);
      const zones = readPixels(textures, ZONES_KEY);
      if (parts && zones) value = { parts, zones };
    } catch (err) {
      console.warn(err);
    }
    // Atlas pas encore chargé : on réessaiera plus tard.
    if (!value) return null;
    atlases.set(textures, value);
  }
  return atlases.get(textures) ?? null;
}

/**
 * Prépare les textures de ces images de l'avatar (toutes par défaut). Résout `true` si de
 * nouvelles textures ont été créées, `false` si tout était déjà prêt ou si les atlas manquent
 * (le jeu garde alors les anciennes images du joueur).
 */
export function ensureAvatarTextures(
  textures: Phaser.Textures.TextureManager,
  avatar: AvatarConfig,
  frames: readonly AvatarFrame[] = ALL_FRAMES,
): Promise<boolean> {
  const entry = entryOf(avatar);
  entry.lastUsed = performance.now();
  const missing = frames.filter((f) => !textures.exists(frameKey(avatar, f.view, f.pose)));
  if (missing.length === 0) return Promise.resolve(false);
  const atlas = atlasOf(textures);
  if (!atlas) return Promise.resolve(false);
  let created = false;
  for (const f of missing) {
    const key = frameKey(avatar, f.view, f.pose);
    const tex = textures.createCanvas(key, CELL_W, CELL_H);
    if (!tex) continue;
    const pixels = composeFrame(atlas.parts, atlas.zones, avatar, f.view, f.pose);
    tex.getContext().putImageData(new ImageData(pixels, CELL_W, CELL_H), 0, 0);
    tex.refresh();
    // Toutes les images ont le même cadre : la taille du perso ne change pas d'une vue à l'autre.
    tex.add(VISIBLE_FRAME, 0, 0, 0, CELL_W, CELL_H);
    entry.keys.add(key);
    created = true;
  }
  evict(textures);
  return Promise.resolve(created);
}

/** Libère les avatars les moins récemment affichés au-delà de MAX_AVATARS. */
function evict(textures: Phaser.Textures.TextureManager): void {
  if (entries.size <= MAX_AVATARS) return;
  const now = performance.now();
  const old = [...entries.entries()].filter(([, e]) => now - e.lastUsed > KEEP_MS).sort((a, b) => a[1].lastUsed - b[1].lastUsed);
  for (const [id, e] of old) {
    if (entries.size <= MAX_AVATARS) break;
    for (const key of e.keys) if (textures.exists(key)) textures.remove(key);
    entries.delete(id);
  }
}

/** Clé de texture prête de cette image de l'avatar, ou null (pas encore dessinée). */
export function avatarTexture(
  textures: Phaser.Textures.TextureManager,
  avatar: AvatarConfig,
  facing: Dir,
  pose: AvatarPose,
): string | null {
  const key = frameKey(avatar, viewForFacing(facing), pose);
  if (!textures.exists(key)) return null;
  touchAvatar(avatar);
  return key;
}
