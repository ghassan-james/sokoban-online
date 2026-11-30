import { describe, expect, it } from 'vitest';
import { parseLevel, WORLDS } from '@sokoban/core';
import { getLevelSet } from '../src/levels';
import { hash2, isWallAt, outsideCells, wallShape } from '../src/render/decor/autotile';
import { decorSize, paintDecor } from '../src/render/decor/paint';
import { decorPalette } from '../src/render/decor/palettes';
import { OVERLAY_FRAMES, overlayOrigin, overlaySheetSize, paintOverlaySheet } from '../src/render/decor/overlays';

const make = (rows: string[], world = 'classique') =>
  parseLevel('test/decor', ['name: D', `world: ${world}`, '---', ...rows].join('\n'));

describe('wallShape (raccord des murs selon les 8 voisins)', () => {
  const level = make(['#####', '#@$.#', '#####', '  #  ']);

  it('coins extérieurs arrondis quand les deux côtés sont ouverts', () => {
    const s = wallShape(level, 0, 0);
    expect(s.tl).toBe('round'); // hors grille en haut et à gauche
    expect(s.tr).toBe('edgeV'); // dessus ouvert, mur à droite
    expect(s.bl).toBe('edgeH'); // mur dessous, gauche ouverte
    expect(s.br).toBe('inner'); // mur dessous et à droite, sol en diagonale
  });

  it('pas de bord entre deux murs voisins', () => {
    const s = wallShape(level, 2, 0);
    expect(s.open.left).toBe(false);
    expect(s.open.right).toBe(false);
    expect(s.tl).toBe('edgeV');
    expect(s.tr).toBe('edgeV');
  });

  it('face avant seulement quand le dessous est ouvert', () => {
    expect(wallShape(level, 1, 0).front).toBe(true); // sol dessous
    expect(wallShape(level, 0, 0).front).toBe(false); // mur dessous
    expect(wallShape(level, 2, 2).front).toBe(false); // mur dessous (pied en T)
    expect(wallShape(level, 2, 3).front).toBe(true); // bas de la grille
  });

  it('mur entouré de murs : plein', () => {
    const solid = make(['#####', '#####', '#####', '#@$.#']);
    const s = wallShape(solid, 2, 1);
    expect([s.tl, s.tr, s.bl, s.br]).toEqual(['solid', 'solid', 'solid', 'solid']);
    expect(s.front).toBe(false);
  });

  it('coin rentrant seulement quand la diagonale est libre', () => {
    const l = make(['###', '#@#', '###']);
    expect(wallShape(l, 0, 0).br).toBe('inner');
    expect(wallShape(l, 1, 0).bl).toBe('edgeV');
  });

  it('isWallAt : hors de la grille compte comme ouvert', () => {
    expect(isWallAt(level, -1, 0)).toBe(false);
    expect(isWallAt(level, 0, 0)).toBe(true);
    expect(isWallAt(level, 1, 1)).toBe(false);
  });
});

describe('outsideCells', () => {
  it('les zones hors des murs qui touchent le bord sont extérieures', () => {
    const l = make(['  #####', '  #@$.#', '  #####']);
    const out = outsideCells(l);
    expect(out[0]).toBe(true);
    expect(out[1 * 7 + 3]).toBe(false); // joueur
    expect(out[1 * 7 + 5]).toBe(false); // objectif
  });

  it('une zone jouable ouverte sur le bord reste du sol de jeu', () => {
    const l = make(['@$. ']);
    expect(outsideCells(l)).toEqual([false, false, false, false]);
  });
});

describe('hash2', () => {
  it('est déterministe et dans [0, 1)', () => {
    for (let i = 0; i < 50; i++) {
      const h = hash2(i, i * 3, 7);
      expect(h).toBe(hash2(i, i * 3, 7));
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(1);
    }
    expect(hash2(1, 2)).not.toBe(hash2(2, 1));
  });
});

describe('palettes', () => {
  it('une palette par monde, couleurs #rrggbb', () => {
    for (const w of WORLDS) {
      const p = decorPalette(w);
      for (const group of [p.ground, p.floor, p.wall, p.rim, p.goal]) {
        for (const c of Object.values(group)) expect(c).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });
});

/** Faux contexte 2D : accepte tout appel, compte les remplissages. */
function fakeContext(): { ctx: CanvasRenderingContext2D; fills: () => number } {
  let fills = 0;
  const gradient = { addColorStop: () => undefined };
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === 'createRadialGradient' || key === 'createLinearGradient') return () => gradient;
      if (key === 'fill' || key === 'fillRect') return () => void fills++;
      return () => undefined;
    },
    set(target, key, value) {
      target[key] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, fills: () => fills };
}

describe('paintDecor', () => {
  it('dessine tous les niveaux du dépôt sans erreur, à plusieurs tailles', () => {
    const set = getLevelSet();
    for (const level of [...set.main, ...set.coop]) {
      for (const [cell, pad] of [
        [64, 58],
        [12, 0],
      ] as const) {
        const { ctx, fills } = fakeContext();
        paintDecor(ctx, level, cell, pad);
        expect(fills()).toBeGreaterThan(0);
      }
    }
  });

  it('dessine tous les terrains spéciaux, aussi avec des cases changées', () => {
    const l = make(['##########', '#@~~_:!?o#', '#|=%^><,&#', '#$R.r$$..#', '##########']);
    const { ctx, fills } = fakeContext();
    paintDecor(ctx, l, 32, 10, { 12: 'floor', 23: 'hole' });
    expect(fills()).toBeGreaterThan(50);
  });

  it('decorSize : plateau plus cadre des deux côtés', () => {
    const l = make(['#####', '#@$.#', '#####']);
    expect(decorSize(l, 10, 5)).toEqual({ w: 60, h: 40 });
  });
});

describe('planche des images animées', () => {
  it('contient une image pour chaque état animé', () => {
    for (const n of ['trapOpen', 'trapWarn', 'spikesOut', 'spikesWarn', 'doorClosed', 'buttonLit', 'turret', 'turretCharge', 'lava0', 'conveyor7']) {
      expect(OVERLAY_FRAMES).toContain(n);
    }
  });

  it('les images tiennent dans la planche et se dessinent sans erreur', () => {
    const c = 40;
    const size = overlaySheetSize(c);
    OVERLAY_FRAMES.forEach((_, i) => {
      const o = overlayOrigin(i, c);
      expect(o.x + c).toBeLessThanOrEqual(size.w);
      expect(o.y + 1.5 * c).toBeLessThanOrEqual(size.h);
    });
    const { ctx, fills } = fakeContext();
    paintOverlaySheet(ctx, c);
    expect(fills()).toBeGreaterThan(OVERLAY_FRAMES.length);
  });
});
