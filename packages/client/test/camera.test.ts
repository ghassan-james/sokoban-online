import { describe, expect, it } from 'vitest';
import {
  boardRect,
  centerOn,
  clampScroll,
  closeTile,
  deadZone,
  easeScroll,
  fitTile,
  followTarget,
  scrollBounds,
  touchBoardView,
  type Scroll,
} from '../src/camera';

// Téléphone de 375 × 812 : barre du haut de 52 px, plateau sur tout le reste.
const PORTRAIT = { x: 0, y: 52, w: 375, h: 760 };
const LANDSCAPE = { x: 0, y: 52, w: 812, h: 323 };

describe('taille des cases', () => {
  it('vue proche : 44 px sur un téléphone de 375 px, bornée entre 40 et 48', () => {
    expect(closeTile(375, 812)).toBe(44);
    expect(closeTile(812, 375)).toBe(44);
    expect(closeTile(320, 568)).toBe(40);
    expect(closeTile(1280, 800)).toBe(48);
  });

  it('niveau entier : tout le plateau et son cadre tiennent dans la zone', () => {
    for (const [cols, rows] of [
      [9, 8],
      [22, 16],
      [11, 13],
    ] as const) {
      for (const area of [PORTRAIT, LANDSCAPE]) {
        const { tile, framePad } = fitTile(area, cols, rows, 44);
        expect(cols * tile + 2 * framePad).toBeLessThanOrEqual(area.w);
        expect(rows * tile + 2 * framePad).toBeLessThanOrEqual(area.h);
      }
    }
  });

  it('grand écran : même rendu qu’avant (cadre habituel)', () => {
    const area = { x: 0, y: 64, w: 1280, h: 656 };
    const fit = fitTile(area, 9, 8, 48);
    expect(fit.framePad).toBeGreaterThanOrEqual(58);
    expect(fit.tile).toBeGreaterThanOrEqual(48);
  });
});

describe('touchBoardView', () => {
  it('petit niveau (9 × 8) : pas de zoom, tout le niveau', () => {
    const v = touchBoardView(PORTRAIT, 9, 8, 375, 812, false);
    expect(v.zoomed).toBe(false);
    expect(v.canZoom).toBe(false);
    expect(v.tile).toBeGreaterThanOrEqual(33);
  });

  it('grand niveau (22 × 16) : vue proche à 44 px, ou niveau entier sur demande', () => {
    const close = touchBoardView(PORTRAIT, 22, 16, 375, 812, false);
    expect(close).toMatchObject({ zoomed: true, canZoom: true, tile: 44 });
    expect(22 * close.tile).toBeGreaterThan(375);
    const whole = touchBoardView(PORTRAIT, 22, 16, 375, 812, true);
    expect(whole).toMatchObject({ zoomed: false, canZoom: true });
    expect(whole.tile).toBeLessThan(33);
  });

  it('niveau entier centré dans la zone', () => {
    const v = touchBoardView(PORTRAIT, 9, 8, 375, 812, false);
    const r = boardRect(v, 9, 8);
    expect(Math.abs(r.x + r.w / 2 - 187.5)).toBeLessThanOrEqual(1);
    expect(Math.abs(r.y + r.h / 2 - (52 + 380))).toBeLessThanOrEqual(1);
  });
});

describe('scrollBounds', () => {
  it('plateau plus grand : la caméra s’arrête aux bords du cadre', () => {
    const b = scrollBounds({ x: 0, y: 30, w: 1000, h: 800 }, { x: 0, y: 52, w: 375, h: 760 });
    expect(b).toEqual({ minX: 0, maxX: 625, minY: -22, maxY: 18 });
  });

  it('plateau plus petit : il peut glisser en restant entier dans la zone', () => {
    const b = scrollBounds({ x: 100, y: 100, w: 200, h: 200 }, { x: 0, y: 52, w: 375, h: 760 });
    expect(b).toEqual({ minX: -75, maxX: 100, minY: -512, maxY: 48 });
    // Le plateau reste entier quel que soit le défilement permis.
    for (const s of [
      { x: b.minX, y: b.minY },
      { x: b.maxX, y: b.maxY },
    ]) {
      expect(100 - s.x).toBeGreaterThanOrEqual(0);
      expect(300 - s.x).toBeLessThanOrEqual(375);
      expect(100 - s.y).toBeGreaterThanOrEqual(52);
      expect(300 - s.y).toBeLessThanOrEqual(812);
    }
  });
});

describe('suivi du perso', () => {
  const free = { x: 0, y: 52, w: 375, h: 500 };
  const bounds = { minX: -1000, maxX: 1000, minY: -1000, maxY: 1000 };

  it('zone morte : au milieu en vue proche, presque toute la zone libre sinon', () => {
    const close = deadZone(free, 44, true);
    expect(close.w).toBeCloseTo(375 * 0.4);
    expect(close.x + close.w / 2).toBeCloseTo(187.5);
    const whole = deadZone(free, 30, false);
    expect(whole).toEqual({ x: 22.5, y: 74.5, w: 330, h: 455 });
  });

  it('dans la zone morte, la caméra ne bouge pas ; dehors, juste assez pour l’y ramener', () => {
    const zone = { x: 100, y: 200, w: 100, h: 100 };
    const t: Scroll = { x: 0, y: 0 };
    expect(followTarget(t, { x: 150, y: 250 }, zone, bounds)).toEqual(t);
    expect(followTarget(t, { x: 260, y: 250 }, zone, bounds)).toEqual({ x: 60, y: 0 });
    expect(followTarget(t, { x: 150, y: 120 }, zone, bounds)).toEqual({ x: 0, y: -80 });
  });

  it('bornée aux bords du niveau', () => {
    const zone = { x: 100, y: 200, w: 100, h: 100 };
    const tight = { minX: 0, maxX: 30, minY: 0, maxY: 0 };
    expect(followTarget({ x: 0, y: 0 }, { x: 900, y: 900 }, zone, tight)).toEqual({ x: 30, y: 0 });
    expect(centerOn({ x: -500, y: 0 }, zone, tight)).toEqual({ x: 0, y: 0 });
    expect(clampScroll({ x: 99, y: -5 }, tight)).toEqual({ x: 30, y: 0 });
  });

  it('glisse douce : jamais au-delà de la cible, arrivée exacte, indépendante de la cadence', () => {
    const target = { x: 100, y: -40 };
    for (const dt of [1000 / 30, 1000 / 60, 1000 / 144]) {
      let cur: Scroll = { x: 0, y: 0 };
      let prevX = 0;
      for (let t = 0; t < 2000; t += dt) {
        cur = easeScroll(cur, target, dt);
        expect(cur.x).toBeGreaterThanOrEqual(prevX); // monotone : pas de tremblement
        expect(cur.x).toBeLessThanOrEqual(100);
        prevX = cur.x;
      }
      expect(cur).toEqual(target);
    }
    // Même avance au bout de 100 ms, à 30 comme à 144 images par seconde.
    let a: Scroll = { x: 0, y: 0 };
    let b: Scroll = { x: 0, y: 0 };
    for (let i = 0; i < 3; i++) a = easeScroll(a, target, 100 / 3);
    for (let i = 0; i < 12; i++) b = easeScroll(b, target, 100 / 12);
    expect(a.x).toBeCloseTo(b.x, 6);
  });

  it('perso qui marche à vitesse constante : la caméra le suit sans saccade', () => {
    // 44 px par pas de 180 ms, à 60 images par seconde, vue proche.
    const zone = deadZone(free, 44, true);
    const b = { minX: 0, maxX: 2000, minY: -1000, maxY: 1000 };
    let target: Scroll = { x: 0, y: 0 };
    let cur: Scroll = { x: 0, y: 0 };
    const dt = 1000 / 60;
    const speeds: number[] = [];
    let last = 0;
    for (let t = 0; t < 4000; t += dt) {
      const focus = { x: 150 + (t / 180) * 44, y: 250 };
      target = followTarget(target, focus, zone, b);
      cur = easeScroll(cur, target, dt);
      const shown = Math.round(cur.x);
      speeds.push(shown - last);
      last = shown;
    }
    // Régime établi : la caméra avance de 4 ou 5 px par image, jamais en arrière.
    const steady = speeds.slice(120);
    expect(Math.min(...steady)).toBeGreaterThanOrEqual(3);
    expect(Math.max(...steady)).toBeLessThanOrEqual(5);
  });
});
