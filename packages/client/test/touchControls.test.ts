import { describe, expect, it } from 'vitest';
import {
  arrowDir,
  boardArea,
  clampCenter,
  clampScale,
  CONTROLS_KEY,
  controlBox,
  controlSizes,
  defaultControls,
  freeCenter,
  rectsOverlap,
  loadControls,
  moveControl,
  orientationOf,
  placeControls,
  resetControls,
  saveControls,
  toSpot,
  type Rect,
} from '../src/touchControls';

function fakeStorage(initial?: string): Storage {
  const raw = new Map<string, string>();
  if (initial !== undefined) raw.set(CONTROLS_KEY, initial);
  return {
    get length() {
      return raw.size;
    },
    clear: () => raw.clear(),
    getItem: (k: string) => raw.get(k) ?? null,
    key: () => null,
    removeItem: (k: string) => void raw.delete(k),
    setItem: (k: string, v: string) => void raw.set(k, v),
  };
}

const throwing = (): Storage =>
  ({
    getItem: () => {
      throw new Error('bloqué');
    },
    setItem: () => {
      throw new Error('bloqué');
    },
  }) as unknown as Storage;

const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (r: Rect, W: number, H: number, top: number): boolean => r.x >= 0 && r.y >= top && r.x + r.w <= W && r.y + r.h <= H;

describe('réglages des commandes (stockage)', () => {
  it('valeurs par défaut sans stockage, avec un stockage bloqué ou illisible', () => {
    expect(loadControls(null)).toEqual(defaultControls());
    expect(loadControls(throwing())).toEqual(defaultControls());
    expect(loadControls(fakeStorage('{pas du json'))).toEqual(defaultControls());
    expect(loadControls(fakeStorage('[1]'))).toEqual(defaultControls());
    expect(() => saveControls(defaultControls(), throwing())).not.toThrow();
  });

  it('aller-retour, sous la clé sokoban-online/controls/v1', () => {
    expect(CONTROLS_KEY).toBe('sokoban-online/controls/v1');
    const s = fakeStorage();
    const settings = moveControl({ ...defaultControls(), mode: 'arrows', scale: 1.2 }, 'landscape', 'pad', { x: 0.2, y: 0.7 });
    saveControls(settings, s);
    expect(loadControls(s)).toEqual(settings);
  });

  it('valeurs abîmées corrigées', () => {
    const s = fakeStorage(
      JSON.stringify({ mode: 'souris', scale: 9, portrait: { pad: { x: 2, y: -1 }, pause: { x: 'a' }, autre: { x: 0, y: 0 } } }),
    );
    const c = loadControls(s);
    expect(c.mode).toBe('joystick');
    expect(c.scale).toBeCloseTo(1.4);
    expect(c.portrait).toEqual({ pad: { x: 1, y: 0 } });
    expect(c.landscape).toEqual({});
  });

  it('taille bornée et arrondie au pas', () => {
    expect(clampScale(0.1)).toBeCloseTo(0.7);
    expect(clampScale(1.03)).toBeCloseTo(1.05);
    expect(clampScale(Number.NaN)).toBe(1);
  });

  it('« Par défaut » remet positions et taille, garde le mode', () => {
    const moved = moveControl({ ...defaultControls(), mode: 'arrows', scale: 0.8 }, 'portrait', 'undo', { x: 0.5, y: 0.5 });
    expect(resetControls(moved)).toEqual({ ...defaultControls(), mode: 'arrows' });
  });

  it('moveControl ne touche que l’orientation donnée', () => {
    const a = moveControl(defaultControls(), 'portrait', 'pause', { x: 0.1, y: 0.2 });
    expect(a.portrait.pause).toEqual({ x: 0.1, y: 0.2 });
    expect(a.landscape).toEqual({});
  });
});

describe('placement des commandes', () => {
  it('orientation', () => {
    expect(orientationOf(375, 812)).toBe('portrait');
    expect(orientationOf(812, 375)).toBe('landscape');
  });

  it('tailles : boutons assez grands pour le pouce, proportionnelles au réglage', () => {
    const s = controlSizes(375, 812, 1);
    expect(s.button).toBeGreaterThanOrEqual(48);
    expect(s.pad / 3).toBeGreaterThanOrEqual(48); // une case de la croix
    const big = controlSizes(375, 812, 1.4);
    expect(big.pad).toBeGreaterThan(s.pad);
  });

  it('groupe des pouvoirs : rangée en portrait, colonne en paysage', () => {
    const s = controlSizes(375, 812, 1);
    expect(controlBox('powers', s, 3, 'portrait').h).toBe(s.button);
    expect(controlBox('powers', s, 3, 'landscape').w).toBe(s.button);
  });

  for (const [W, H] of [
    [375, 812],
    [812, 375],
    [390, 844],
    [1280, 720],
  ] as const) {
    for (const scale of [0.7, 1, 1.4]) {
      it(`par défaut ${W}×${H} (taille ${scale}) : tout à l’écran, sous la barre, sans chevauchement`, () => {
        const view = { viewW: W, viewH: H, top: 52, powers: 3, undo: true };
        const placed = placeControls({ ...defaultControls(), scale }, view);
        const rects = Object.values(placed).filter((r): r is Rect => !!r);
        expect(rects).toHaveLength(4);
        for (const r of rects) expect(inside(r, W, H, 52)).toBe(true);
        for (let i = 0; i < rects.length; i++) {
          for (let j = i + 1; j < rects.length; j++) expect(overlaps(rects[i]!, rects[j]!)).toBe(false);
        }
      });
    }
  }

  it('commandes absentes : null', () => {
    const placed = placeControls(defaultControls(), { viewW: 375, viewH: 812, top: 52, powers: 0, undo: false });
    expect(placed.powers).toBeNull();
    expect(placed.undo).toBeNull();
    expect(placed.pad).not.toBeNull();
  });

  it('position enregistrée en proportion de l’écran, ramenée dans l’écran', () => {
    const settings = moveControl(defaultControls(), 'portrait', 'pad', { x: 0.5, y: 0.5 });
    const pad = placeControls(settings, { viewW: 400, viewH: 800, top: 52, powers: 0, undo: false }).pad!;
    expect(pad.x + pad.w / 2).toBeCloseTo(200);
    expect(pad.y + pad.h / 2).toBeCloseTo(400);
    const corner = moveControl(defaultControls(), 'portrait', 'pad', { x: 1, y: 0 });
    const p2 = placeControls(corner, { viewW: 400, viewH: 800, top: 52, powers: 0, undo: false }).pad!;
    expect(inside(p2, 400, 800, 52)).toBe(true);
    // Le paysage garde ses positions par défaut.
    const land = placeControls(settings, { viewW: 800, viewH: 400, top: 52, powers: 0, undo: false }).pad!;
    expect(land.x + land.w).toBeGreaterThan(780);
  });

  it('clampCenter et toSpot', () => {
    expect(clampCenter(-50, 1000, { w: 20, h: 20 }, { viewW: 100, viewH: 200, top: 10 })).toEqual({ x: 14, y: 186 });
    expect(toSpot(50, 150, 200, 300)).toEqual({ x: 0.25, y: 0.5 });
    expect(toSpot(-5, 999, 200, 300)).toEqual({ x: 0, y: 1 });
  });
});

describe('boardArea (place du plateau)', () => {
  it('sans commande : tout l’écran sous la barre', () => {
    expect(boardArea([], 800, 600, 64, 10, 8)).toEqual({ x: 0, y: 64, w: 800, h: 536 });
  });

  it('portrait par défaut : le plateau s’arrête au-dessus des commandes', () => {
    const view = { viewW: 375, viewH: 812, top: 52, powers: 3, undo: true };
    const placed = placeControls(defaultControls(), view);
    const area = boardArea(Object.values(placed), 375, 812, 52, 8, 8);
    for (const r of Object.values(placed)) if (r) expect(overlaps(area, r)).toBe(false);
    expect(area.w).toBe(375);
    expect(area.y + area.h).toBeLessThanOrEqual(placed.pad!.y);
  });

  it('paysage par défaut : le plateau est à gauche de la croix', () => {
    const view = { viewW: 812, viewH: 375, top: 52, powers: 3, undo: true };
    const placed = placeControls(defaultControls(), view);
    const area = boardArea(Object.values(placed), 812, 375, 52, 10, 7);
    for (const r of Object.values(placed)) if (r) expect(overlaps(area, r)).toBe(false);
    expect(area.x + area.w).toBeLessThanOrEqual(placed.powers!.x);
  });

  it('commande déplacée en haut à gauche : le plateau l’évite aussi', () => {
    const settings = moveControl(defaultControls(), 'landscape', 'pad', { x: 0, y: 0 });
    const placed = placeControls(settings, { viewW: 812, viewH: 375, top: 52, powers: 0, undo: false });
    const area = boardArea(Object.values(placed), 812, 375, 52, 10, 7);
    expect(overlaps(area, placed.pad!)).toBe(false);
    expect(area.x).toBeGreaterThanOrEqual(placed.pad!.x + placed.pad!.w);
  });
});

describe('arrowDir (croix à 8 flèches)', () => {
  const side = 150; // cases de 50 px
  it('les 8 directions et le centre', () => {
    expect(arrowDir(0, -50, side)).toBe('up');
    expect(arrowDir(0, 50, side)).toBe('down');
    expect(arrowDir(-50, 0, side)).toBe('left');
    expect(arrowDir(50, 0, side)).toBe('right');
    expect(arrowDir(-50, -50, side)).toBe('upLeft');
    expect(arrowDir(50, -50, side)).toBe('upRight');
    expect(arrowDir(-50, 50, side)).toBe('downLeft');
    expect(arrowDir(50, 50, side)).toBe('downRight');
    expect(arrowDir(10, -10, side)).toBeNull();
  });
  it('un doigt qui sort de la croix garde la direction de la case la plus proche', () => {
    expect(arrowDir(0, -400, side)).toBe('up');
    expect(arrowDir(400, 400, side)).toBe('downRight');
  });
});

describe('freeCenter (pas de chevauchement au lâcher)', () => {
  const view = { viewW: 400, viewH: 800, top: 50 };
  const other = { x: 100, y: 500, w: 100, h: 100 };
  it('place libre : inchangée', () => {
    expect(freeCenter(300, 300, { w: 50, h: 50 }, [other], view)).toEqual({ x: 300, y: 300 });
  });
  it('lâchée sur une autre : poussée juste à côté', () => {
    const c = freeCenter(150, 550, { w: 50, h: 50 }, [other], view)!;
    const r = { x: c.x - 25, y: c.y - 25, w: 50, h: 50 };
    expect(rectsOverlap(r, other)).toBe(false);
    expect(Math.hypot(c.x - 150, c.y - 550)).toBeLessThan(90);
  });
  it('aucune place : null', () => {
    expect(freeCenter(200, 400, { w: 50, h: 50 }, [{ x: 0, y: 0, w: 400, h: 800 }], view)).toBeNull();
  });
});
