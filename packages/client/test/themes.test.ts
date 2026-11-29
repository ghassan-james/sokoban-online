import { describe, expect, it } from 'vitest';
import { parseLevel, WORLDS } from '@sokoban/core';
import { themeFor, wallVariant } from '../src/themes';

const level = parseLevel(
  'test/murs',
  ['name: Murs', 'world: classique', '---', '#####', '#@$.#', '#####', '  #  '].join('\n'),
);

describe('wallVariant (wall_variant_for de main.py)', () => {
  it('coins : bord libre en haut/bas combiné à gauche/droite', () => {
    expect(wallVariant(level, 0, 0)).toBe('top_left'); // hors grille en haut et à gauche
    expect(wallVariant(level, 4, 0)).toBe('top_right');
    expect(wallVariant(level, 0, 2)).toBe('bottom_left');
    expect(wallVariant(level, 4, 2)).toBe('bottom_right');
  });

  it('bords simples', () => {
    expect(wallVariant(level, 1, 0)).toBe('top'); // dessous : sol
    expect(wallVariant(level, 2, 2)).toBe('top'); // dessus : sol (mur dessous)
    expect(wallVariant(level, 1, 2)).toBe('top'); // dessus : sol, dessous : vide → « top » prioritaire
    expect(wallVariant(level, 0, 1)).toBe('left'); // dessus et dessous : murs
    expect(wallVariant(level, 4, 1)).toBe('left'); // gauche et droite ouvertes → « left » prioritaire
    expect(wallVariant(level, 2, 3)).toBe('bottom_left');
    const thick = parseLevel('test/epais', ['name: E', 'world: classique', '---', '######', '##@$.#', '######'].join('\n'));
    expect(wallVariant(thick, 1, 1)).toBe('right');
  });

  it('mur entouré de murs → center', () => {
    const solid = parseLevel(
      'test/plein',
      ['name: P', 'world: classique', '---', '#####', '#####', '#####', '#@$.#'].join('\n'),
    );
    expect(wallVariant(solid, 2, 1)).toBe('center');
    expect(wallVariant(solid, 2, 2)).toBe('bottom');
  });
});

describe('themeFor', () => {
  it('donne un thème complet pour chaque monde', () => {
    for (const w of WORLDS) {
      const t = themeFor(w);
      expect(t.key).toBe(w);
      expect(t.name.length).toBeGreaterThan(0);
      expect(t.floors).toHaveLength(4);
      expect(Object.keys(t.walls)).toHaveLength(9);
      expect(t.frame).not.toBeNull();
      expect(Object.keys(t.frame!)).toHaveLength(8);
    }
    expect(themeFor('espace').name).toBe('Espace');
  });
});
