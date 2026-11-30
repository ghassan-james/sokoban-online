import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AVATAR_CHOICES, AVATAR_PARTS, AVATAR_PRESETS, DEFAULT_AVATAR, type AvatarConfig } from '@sokoban/core';
import { ALL_FRAMES, AVATAR_POSES, AVATAR_VIEWS, frameKey, playerPose, viewForFacing, walkPose, type AvatarView } from '../src/avatar/frames';
import { CHOICE_NAMES, colorTargets, hexToRgb, PART_LABELS, SKIN_TONES, swatchFor } from '../src/avatar/palette';
import { ATLAS_H, ATLAS_W, CELL_H, CELL_W, composeFrame, HAIR_COUNT, OUTFIT_COUNT, recolor, Zone } from '../src/avatar/parts';
import { AVATAR_KEY, loadAvatar, saveAvatar } from '../src/avatar/storage';
import { decodePng, encodePng, type Rgba } from './png';

const SPRITES = new URL('../public/assets/sprites/', import.meta.url);
const png = (name: string): Rgba => decodePng(readFileSync(new URL(name, SPRITES)));
const parts = png('avatarParts.png');
const zones = png('avatarZones.png');
/** Cadre commun dans les images 128 × 128 d'origine (voir tools/assets/avatar_parts.py). */
const CROP_X = 21;
const CROP_Y = 19;
const BASE_FILES: Record<AvatarView, string> = {
  down: 'playerDown.png',
  up: 'playerUp.png',
  left: 'playerLeft.png',
  right: 'playerRight.png',
};

/** Faux localStorage en mémoire. */
function memoryStorage(init: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(init));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
}

const every = (part: keyof AvatarConfig): AvatarConfig[] =>
  Array.from({ length: AVATAR_CHOICES[part] }, (_, i) => ({ ...DEFAULT_AVATAR, [part]: i }));

const frame = (a: AvatarConfig, view: AvatarView, pose: (typeof AVATAR_POSES)[number] = 'stand'): Uint8ClampedArray =>
  composeFrame(parts, zones, a, view, pose);

const sameImage = (a: Uint8ClampedArray, b: Uint8ClampedArray): boolean => a.every((v, i) => v === b[i]);

/** Rectangle des pixels visibles. */
function bounds(px: Uint8ClampedArray): { minX: number; maxX: number; minY: number; maxY: number } {
  let minX = CELL_W;
  let maxX = -1;
  let minY = CELL_H;
  let maxY = -1;
  for (let y = 0; y < CELL_H; y++) {
    for (let x = 0; x < CELL_W; x++) {
      if (px[(y * CELL_W + x) * 4 + 3]! <= 8) continue;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  return { minX, maxX, minY, maxY };
}

describe('frames', () => {
  it('16 images : 4 vues × (debout, clignement, pas A, pas B)', () => {
    expect(ALL_FRAMES).toHaveLength(AVATAR_VIEWS.length * AVATAR_POSES.length);
    expect(ALL_FRAMES).toHaveLength(16);
  });

  it('une diagonale prend la vue de sa composante horizontale', () => {
    expect(viewForFacing('up')).toBe('up');
    expect(viewForFacing('down')).toBe('down');
    expect(viewForFacing('upLeft')).toBe('left');
    expect(viewForFacing('downLeft')).toBe('left');
    expect(viewForFacing('upRight')).toBe('right');
    expect(viewForFacing('downRight')).toBe('right');
  });

  it('marche : pas A, debout, pas B, debout pour deux cases, en boucle', () => {
    expect([0, 0.49, 0.5, 1, 1.5, 2, 2.75].map(walkPose)).toEqual(['walkA', 'walkA', 'stand', 'walkB', 'stand', 'walkA', 'stand']);
  });

  it('pose : debout en poussant, sinon marche, sinon debout ou clignement', () => {
    expect(playerPose({ pushing: true, moving: true, travel: 1, blink: true })).toBe('stand');
    expect(playerPose({ pushing: false, moving: true, travel: 1, blink: true })).toBe('walkB');
    expect(playerPose({ pushing: false, moving: false, travel: 1, blink: true })).toBe('blink');
    expect(playerPose({ pushing: false, moving: false, travel: 1, blink: false })).toBe('stand');
  });

  it('clé de texture par avatar, vue et pose', () => {
    expect(frameKey({ skin: 1, hair: 2, hairColor: 3, outfit: 2, outfitColor: 5, accessory: 0 }, 'left', 'walkA')).toBe(
      'avatar:1-2-3-2-5-0:left:walkA',
    );
  });
});

describe('palette', () => {
  it('un nom français par choix, une pastille pour chaque couleur', () => {
    for (const part of AVATAR_PARTS) {
      expect(PART_LABELS[part].length).toBeGreaterThan(0);
      expect(CHOICE_NAMES[part]).toHaveLength(AVATAR_CHOICES[part]);
    }
    for (const part of ['skin', 'hairColor', 'outfitColor'] as const) {
      for (let i = 0; i < AVATAR_CHOICES[part]; i++) expect(swatchFor(part, i)).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(swatchFor('hair', 0)).toBeNull();
    expect(swatchFor('accessory', 4)).toBeNull(); // sans gants
  });

  it('perso de base : aucune couleur changée ; sans gants : mains couleur de peau', () => {
    expect(colorTargets(DEFAULT_AVATAR).filter(Boolean)).toHaveLength(0);
    expect(colorTargets({ ...DEFAULT_AVATAR, skin: 4, accessory: 4 })[Zone.gloves]).toEqual(hexToRgb(SKIN_TONES[4]));
    expect(colorTargets({ ...DEFAULT_AVATAR, accessory: 4 })[Zone.gloves]).toEqual(hexToRgb(SKIN_TONES[0]));
  });

  it('recoloration : la teinte principale prend la couleur choisie, ombres plus sombres, reflets plus clairs', () => {
    const target = hexToRgb('#cf3f38');
    expect(recolor(78, 123, 214, Zone.outfit, target).map(Math.round)).toEqual([...target]);
    const lum = (c: readonly number[]) => c[0]! + c[1]! + c[2]!;
    expect(lum(recolor(30, 40, 90, Zone.outfit, target))).toBeLessThan(lum(target));
    expect(lum(recolor(110, 170, 250, Zone.outfit, target))).toBeGreaterThan(lum(target));
    expect(recolor(10, 20, 30, Zone.keep, target)).toEqual([10, 20, 30]);
  });
});

describe('pièces des personnages', () => {
  it('atlas : 4 vues × (9 corps + 12 cheveux), pixels de zone valides', () => {
    expect([parts.width, parts.height]).toEqual([ATLAS_W, ATLAS_H]);
    expect([zones.width, zones.height]).toEqual([ATLAS_W, ATLAS_H]);
    expect(ATLAS_W).toBe((OUTFIT_COUNT * 3 + 2 * HAIR_COUNT) * CELL_W);
    // Un seul expect (un par pixel prenait plusieurs secondes et dépassait le délai sous charge).
    let invalid = 0;
    for (let i = 0; i < zones.data.length; i += 4) if (!(zones.data[i]! % 16 === 0 && zones.data[i]! >> 4 < 8)) invalid++;
    expect(invalid).toBe(0);
  });

  it('le premier perso tout fait redonne exactement les images du joueur', () => {
    for (const view of AVATAR_VIEWS) {
      const base = png(BASE_FILES[view]);
      const out = frame(AVATAR_PRESETS[0]!.avatar, view);
      for (let y = 0; y < base.height; y++) {
        for (let x = 0; x < base.width; x++) {
          const bi = (y * base.width + x) * 4;
          const inside = x >= CROP_X && x < CROP_X + CELL_W && y >= CROP_Y && y < CROP_Y + CELL_H;
          if (!inside) {
            expect(base.data[bi + 3]).toBe(0);
            continue;
          }
          const oi = ((y - CROP_Y) * CELL_W + x - CROP_X) * 4;
          expect(out[oi + 3]).toBe(base.data[bi + 3]);
          if (base.data[bi + 3]! > 0) expect([out[oi], out[oi + 1], out[oi + 2]]).toEqual([base.data[bi], base.data[bi + 1], base.data[bi + 2]]);
        }
      }
    }
  });

  it('chaque choix de chaque partie change le dessin ; les 8 persos sont tous différents', () => {
    for (const part of AVATAR_PARTS) {
      const drawings = every(part).map((a) => frame(a, 'down'));
      for (let i = 1; i < drawings.length; i++) expect(sameImage(drawings[i]!, drawings[0]!)).toBe(false);
    }
    const presets = AVATAR_PRESETS.map((p) => frame(p.avatar, 'down'));
    for (let i = 0; i < presets.length; i++) for (let j = i + 1; j < presets.length; j++) expect(sameImage(presets[i]!, presets[j]!)).toBe(false);
  });

  it('pas A, pas B et clignement changent l’image (pas de clignement de dos)', () => {
    for (const p of AVATAR_PRESETS) {
      for (const view of AVATAR_VIEWS) {
        const stand = frame(p.avatar, view);
        expect(sameImage(frame(p.avatar, view, 'walkA'), stand)).toBe(false);
        expect(sameImage(frame(p.avatar, view, 'walkB'), stand)).toBe(false);
        expect(sameImage(frame(p.avatar, view, 'blink'), stand)).toBe(view === 'up');
      }
    }
  });

  it('même cadre pour tous : pieds en bas, rien de coupé sur les bords', () => {
    const all = [...AVATAR_PRESETS.map((p) => p.avatar), ...every('hair'), ...every('outfit')];
    for (const view of AVATAR_VIEWS) {
      const top = bounds(frame(DEFAULT_AVATAR, view)).minY;
      for (const a of all) {
        const b = bounds(frame(a, view));
        expect(b.maxY).toBeGreaterThanOrEqual(CELL_H - 6);
        expect(b.minY).toBeGreaterThanOrEqual(Math.min(top, 1));
        expect(b.minX).toBeGreaterThanOrEqual(1);
        expect(b.maxX).toBeLessThanOrEqual(CELL_W - 2);
      }
    }
  });

  // Planche de contrôle : AVATAR_PLANCHE=chemin.png npx vitest run packages/client/test/avatar.test.ts
  it('planche des 8 persos (si AVATAR_PLANCHE est donné)', () => {
    const path = process.env.AVATAR_PLANCHE;
    if (!path) return;
    const scale = 3;
    const poses = ['stand', 'walkA', 'walkB', 'blink'] as const;
    const cols = AVATAR_VIEWS.length * (process.env.AVATAR_PLANCHE_POSES ? poses.length : 1);
    const W = cols * CELL_W * scale;
    const H = AVATAR_PRESETS.length * CELL_H * scale;
    const data = new Uint8Array(W * H * 4);
    for (let i = 0; i < W * H; i++) data.set(Math.floor(i / W / (CELL_H * scale)) % 2 ? [74, 92, 112, 255] : [84, 104, 126, 255], i * 4);
    AVATAR_PRESETS.forEach((p, r) => {
      let c = 0;
      for (const view of AVATAR_VIEWS) {
        for (const pose of process.env.AVATAR_PLANCHE_POSES ? poses : (['stand'] as const)) {
          const px = frame(p.avatar, view, pose);
          for (let y = 0; y < CELL_H * scale; y++) {
            for (let x = 0; x < CELL_W * scale; x++) {
              const si = (Math.floor(y / scale) * CELL_W + Math.floor(x / scale)) * 4;
              const a = px[si + 3]! / 255;
              const di = ((r * CELL_H * scale + y) * W + c * CELL_W * scale + x) * 4;
              for (let k = 0; k < 3; k++) data[di + k] = Math.round(px[si + k]! * a + data[di + k]! * (1 - a));
            }
          }
          c++;
        }
      }
    });
    writeFileSync(path, encodePng({ data, width: W, height: H }));
  });
});

describe('storage', () => {
  it('rien d’enregistré → null ; enregistrer puis relire', () => {
    const st = memoryStorage();
    expect(loadAvatar(st)).toBeNull();
    const a = AVATAR_PRESETS[5]!.avatar;
    saveAvatar(a, st);
    expect(JSON.parse(st.getItem(AVATAR_KEY)!)).toEqual(a);
    expect(loadAvatar(st)).toEqual(a);
  });

  it('clé sokoban-online/avatar/v1 ; enregistrement abîmé réparé ou ignoré', () => {
    expect(AVATAR_KEY).toBe('sokoban-online/avatar/v1');
    expect(loadAvatar(memoryStorage({ [AVATAR_KEY]: '{pas du json' }))).toBeNull();
    expect(loadAvatar(memoryStorage({ [AVATAR_KEY]: '42' }))).toBeNull();
    expect(loadAvatar(memoryStorage({ [AVATAR_KEY]: '{"skin":4,"hair":77}' }))).toEqual({ ...DEFAULT_AVATAR, skin: 4 });
  });

  it('stockage indisponible : pas d’exception', () => {
    const broken = {
      getItem: () => {
        throw new Error('refusé');
      },
      setItem: () => {
        throw new Error('plein');
      },
    } as unknown as Storage;
    expect(loadAvatar(broken)).toBeNull();
    expect(() => saveAvatar(DEFAULT_AVATAR, broken)).not.toThrow();
    expect(loadAvatar(null)).toBeNull();
  });
});
