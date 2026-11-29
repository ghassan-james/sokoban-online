import { describe, expect, it } from 'vitest';
import { AVATAR_SIZES, avatarScale, DEFAULT_AVATAR_SIZE, loadAvatarSize, saveAvatarSize } from '../src/avatar/storage';

function memory(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    get length() {
      return m.size;
    },
  } as Storage;
}

describe('taille des persos', () => {
  it('vaut « Moyenne » par défaut, plus petite que la case', () => {
    const s = memory();
    expect(loadAvatarSize(s)).toBe(DEFAULT_AVATAR_SIZE);
    expect(AVATAR_SIZES[DEFAULT_AVATAR_SIZE]!.label).toBe('Moyenne');
    expect(avatarScale(s)).toBeLessThan(1);
  });
  it('est mémorisée', () => {
    const s = memory();
    saveAvatarSize(0, s);
    expect(loadAvatarSize(s)).toBe(0);
    expect(avatarScale(s)).toBe(0.72);
  });
  it('ignore une valeur abîmée', () => {
    const s = memory();
    s.setItem('sokoban-online/avatar-size/v1', '9');
    expect(loadAvatarSize(s)).toBe(DEFAULT_AVATAR_SIZE);
    expect(loadAvatarSize(null)).toBe(DEFAULT_AVATAR_SIZE);
  });
});
