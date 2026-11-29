import { describe, expect, it } from 'vitest';
import {
  AVATAR_CHOICES,
  AVATAR_PARTS,
  AVATAR_PRESETS,
  avatarKey,
  DEFAULT_AVATAR,
  randomAvatar,
  sameAvatar,
  sanitizeAvatar,
  type AvatarConfig,
} from '@sokoban/core';

const valid = (a: AvatarConfig): boolean =>
  AVATAR_PARTS.every((p) => Number.isInteger(a[p]) && a[p] >= 0 && a[p] < AVATAR_CHOICES[p]);

describe('AvatarConfig', () => {
  it('bornes : 6 peaux, 6 coiffures, 8 couleurs, 3 tenues, 8 couleurs, 5 gants', () => {
    expect(AVATAR_CHOICES).toEqual({ skin: 6, hair: 6, hairColor: 8, outfit: 3, outfitColor: 8, accessory: 5 });
  });
});

describe('AVATAR_PRESETS', () => {
  it('8 personnages valides, tous différents, chacun avec un nom', () => {
    expect(AVATAR_PRESETS).toHaveLength(8);
    for (const p of AVATAR_PRESETS) {
      expect(valid(p.avatar)).toBe(true);
      expect(p.name.length).toBeGreaterThan(0);
    }
    expect(new Set(AVATAR_PRESETS.map((p) => avatarKey(p.avatar))).size).toBe(8);
    expect(new Set(AVATAR_PRESETS.map((p) => p.name)).size).toBe(8);
  });

  it('le premier est le perso de base (tous les choix à 0) et sert d’avatar par défaut', () => {
    expect(AVATAR_PRESETS[0]!.avatar).toEqual({ skin: 0, hair: 0, hairColor: 0, outfit: 0, outfitColor: 0, accessory: 0 });
    expect(DEFAULT_AVATAR).toEqual(AVATAR_PRESETS[0]!.avatar);
  });

  it('couvrent chaque coiffure, chaque tenue et chaque paire de gants', () => {
    for (const part of ['hair', 'outfit', 'accessory'] as const) {
      const seen = new Set(AVATAR_PRESETS.map((p) => p.avatar[part]));
      expect(seen.size).toBe(AVATAR_CHOICES[part]);
    }
  });
});

describe('sanitizeAvatar', () => {
  it('garde un avatar valide (nouvel objet, champs en trop ignorés)', () => {
    const a = { skin: 5, hair: 5, hairColor: 7, outfit: 2, outfitColor: 7, accessory: 4, extra: 'x' };
    const out = sanitizeAvatar(a);
    expect(out).toEqual({ skin: 5, hair: 5, hairColor: 7, outfit: 2, outfitColor: 7, accessory: 4 });
    expect(out).not.toBe(a);
  });

  it('valeur qui n’est pas un objet → avatar par défaut', () => {
    for (const x of [undefined, null, 3, 'avatar', true, []]) expect(sanitizeAvatar(x)).toEqual(DEFAULT_AVATAR);
  });

  it('chaque champ invalide prend la valeur de secours', () => {
    const bad = { skin: 6, hair: -1, hairColor: 1.5, outfit: 3, outfitColor: Number.NaN, accessory: Infinity };
    expect(sanitizeAvatar(bad)).toEqual(DEFAULT_AVATAR);
    const fallback = AVATAR_PRESETS[3]!.avatar;
    expect(sanitizeAvatar({ ...fallback, skin: 99 }, fallback)).toEqual(fallback);
    expect(sanitizeAvatar({ skin: 2 }, fallback)).toEqual({ ...fallback, skin: 2 });
  });
});

describe('randomAvatar', () => {
  it('toujours valide, même avec un tirage hors bornes', () => {
    for (const r of [0, 0.5, 0.999999, 1, -0.2, Number.NaN]) expect(valid(randomAvatar(() => r))).toBe(true);
  });

  it('suit le tirage : 0 → premiers choix, presque 1 → derniers choix', () => {
    expect(randomAvatar(() => 0)).toEqual({ skin: 0, hair: 0, hairColor: 0, outfit: 0, outfitColor: 0, accessory: 0 });
    expect(randomAvatar(() => 0.9999)).toEqual({ skin: 5, hair: 5, hairColor: 7, outfit: 2, outfitColor: 7, accessory: 4 });
  });

  it('une suite pseudo-aléatoire donne des avatars variés', () => {
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const keys = new Set(Array.from({ length: 40 }, () => avatarKey(randomAvatar(rand))));
    expect(keys.size).toBeGreaterThan(30);
  });
});

describe('sameAvatar / avatarKey', () => {
  it('compare champ par champ ; la clé suit l’ordre des parties', () => {
    const a = AVATAR_PRESETS[0]!.avatar;
    expect(sameAvatar(a, { ...a })).toBe(true);
    expect(sameAvatar(a, { ...a, accessory: (a.accessory + 1) % 5 })).toBe(false);
    expect(avatarKey({ skin: 1, hair: 2, hairColor: 3, outfit: 4, outfitColor: 5, accessory: 0 })).toBe('1-2-3-4-5-0');
  });
});
