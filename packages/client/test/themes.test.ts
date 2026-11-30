import { describe, expect, it } from 'vitest';
import { WORLDS } from '@sokoban/core';
import { assetManifest, menuWorld, themeFor } from '../src/themes';

describe('themeFor', () => {
  it('donne un nom et une couleur pour chaque monde', () => {
    for (const w of WORLDS) {
      const t = themeFor(w);
      expect(t.key).toBe(w);
      expect(t.name.length).toBeGreaterThan(0);
      expect(t.accent).toBeGreaterThan(0);
    }
    expect(themeFor('espace').name).toBe('Espace');
  });

  it('ne précharge plus d’images de décor (dessiné par le code)', () => {
    const urls = assetManifest().map(([, url]) => url);
    expect(urls.every((u) => u.startsWith('assets/sprites/'))).toBe(true);
    expect(urls.some((u) => u.includes('themes/'))).toBe(false);
  });
});

describe('menuWorld', () => {
  it('Prairie par défaut, sinon le dernier monde joué', () => {
    expect(menuWorld({ lastWorld: null })).toBe('prairie');
    expect(menuWorld({ lastWorld: 'glace' })).toBe('glace');
  });
});
