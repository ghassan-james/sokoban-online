// Textures Phaser des avatars : une planche SVG par avatar est dessinée une seule fois, puis
// découpée en une texture par image (clé « avatar:<avatar>:<vue>:<pose> »). Cache par clé ;
// les avatars inutilisés depuis un moment sont libérés quand il y en a trop.

import type * as Phaser from 'phaser';
import { avatarKey, type AvatarConfig, type Dir } from '@sokoban/core';
import { VISIBLE_FRAME } from '../render/sprite';
import { ALL_FRAMES, frameKey, viewForFacing, type AvatarFrame, type AvatarPose } from './frames';
import { sheetCell, sheetSvg } from './svg';

/** Taille d'une image en pixels (la plus grande case du jeu fait 132 px). */
export const RASTER_W = 128;
export const RASTER_H = 160;
const COLS = 7;
/** Au-delà de ce nombre d'avatars en mémoire, les moins récents sont libérés. */
const MAX_AVATARS = 12;
/** Un avatar affiché il y a moins longtemps que ça n'est jamais libéré. */
const KEEP_MS = 3000;

interface Entry {
  keys: Set<string>;
  lastUsed: number;
}

const entries = new Map<string, Entry>();
/** Images en cours de dessin, par clé de texture. */
const pending = new Map<string, Promise<void>>();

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

function loadImage(svg: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Dessin de l’avatar impossible'));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

/**
 * Prépare les textures de ces images de l'avatar (toutes par défaut). Résout `true` si de
 * nouvelles textures ont été créées, `false` si tout était déjà prêt. N'échoue jamais : en cas
 * d'erreur, le jeu garde les anciennes images du joueur.
 */
export function ensureAvatarTextures(
  textures: Phaser.Textures.TextureManager,
  avatar: AvatarConfig,
  frames: readonly AvatarFrame[] = ALL_FRAMES,
): Promise<boolean> {
  const entry = entryOf(avatar);
  entry.lastUsed = performance.now();
  const waits: Promise<void>[] = [];
  const missing: AvatarFrame[] = [];
  for (const f of frames) {
    const key = frameKey(avatar, f.view, f.pose);
    const p = pending.get(key);
    if (p) waits.push(p);
    else if (!textures.exists(key)) missing.push(f);
  }
  if (missing.length === 0) return Promise.all(waits).then(() => false);

  const cols = Math.min(COLS, missing.length);
  const job = loadImage(sheetSvg(avatar, missing, cols, RASTER_W, RASTER_H))
    .then((img) => {
      missing.forEach((f, i) => {
        const key = frameKey(avatar, f.view, f.pose);
        if (textures.exists(key)) return;
        const tex = textures.createCanvas(key, RASTER_W, RASTER_H);
        if (!tex) return;
        const { col, row } = sheetCell(i, cols);
        tex.getContext().drawImage(img, col * RASTER_W, row * RASTER_H, RASTER_W, RASTER_H, 0, 0, RASTER_W, RASTER_H);
        tex.refresh();
        // Le dessin remplit déjà toute l'image : pas de rognage (BoardView prend ce cadre tel quel).
        tex.add(VISIBLE_FRAME, 0, 0, 0, RASTER_W, RASTER_H);
        entry.keys.add(key);
      });
    })
    .catch((err: unknown) => console.warn(err))
    .finally(() => {
      for (const f of missing) pending.delete(frameKey(avatar, f.view, f.pose));
      evict(textures);
    });
  for (const f of missing) pending.set(frameKey(avatar, f.view, f.pose), job);
  return Promise.all([job, ...waits]).then(() => true);
}

/** Libère les avatars les moins récemment affichés au-delà de MAX_AVATARS. */
function evict(textures: Phaser.Textures.TextureManager): void {
  if (entries.size <= MAX_AVATARS) return;
  const now = performance.now();
  const old = [...entries.entries()]
    .filter(([, e]) => now - e.lastUsed > KEEP_MS && ![...e.keys].some((k) => pending.has(k)))
    .sort((a, b) => a[1].lastUsed - b[1].lastUsed);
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
