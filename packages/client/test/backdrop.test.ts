import { describe, expect, it } from 'vitest';
import { WORLDS } from '@sokoban/core';
import { artSize, backdropLayers, backdropScale, BAND_W, FIELD, layerSize, paintBackdropLayer } from '../src/render/decor/backdrop';

/** Faux contexte : note chaque fillRect (et sa couleur). */
function recorder(): { ctx: Parameters<typeof paintBackdropLayer>[0]; calls: number[][]; colors: Set<string> } {
  const calls: number[][] = [];
  const colors = new Set<string>();
  const ctx = {
    fillStyle: '' as string | CanvasGradient | CanvasPattern,
    fillRect(x: number, y: number, w: number, h: number) {
      calls.push([x, y, w, h]);
      colors.add(String(this.fillStyle));
    },
    clearRect() {},
  };
  return { ctx, calls, colors };
}

describe('fond des mondes (pixel art dessiné par le code)', () => {
  it('pixel d’art de 2 à 6 px, environ 320 pixels d’art sur le grand côté', () => {
    expect(backdropScale(375, 812)).toBe(3);
    expect(backdropScale(812, 375)).toBe(3);
    expect(backdropScale(1920, 1080)).toBe(6);
    expect(backdropScale(320, 200)).toBe(2);
    expect(backdropScale(8000, 4000)).toBe(6);
    const a = artSize(1280, 720);
    expect(a).toEqual({ s: 4, w: 320, h: 180 });
    expect(a.w * a.s).toBeGreaterThanOrEqual(1280);
  });

  it('chaque monde : un décor fixe d’abord, puis des couches qui bougent lentement', () => {
    for (const w of WORLDS) {
      const layers = backdropLayers(w);
      expect(layers[0]!.kind).toBe('far');
      expect(layers.length).toBeGreaterThanOrEqual(2);
      for (const l of layers.slice(1)) {
        expect(Math.hypot(l.vx, l.vy) > 0 || l.twinkle).toBeTruthy();
        expect(Math.hypot(l.vx, l.vy)).toBeLessThanOrEqual(10);
      }
    }
  });

  it('taille des couches', () => {
    const [far, band] = backdropLayers('prairie');
    expect(layerSize(far!, 300, 200)).toEqual({ w: 300, h: 200 });
    expect(layerSize(band!, 300, 200)).toEqual({ w: BAND_W, h: 200 });
    expect(layerSize(backdropLayers('espace')[1]!, 300, 200)).toEqual({ w: FIELD, h: FIELD });
  });

  for (const world of WORLDS) {
    it(`${world} : chaque couche peint quelque chose, sur des pixels entiers, toujours pareil`, () => {
      for (const [W, H] of [
        [125, 271],
        [271, 125],
        [320, 180],
      ] as const) {
        for (const layer of backdropLayers(world)) {
          const { w, h } = layerSize(layer, W, H);
          const a = recorder();
          paintBackdropLayer(a.ctx, world, layer.id, w, h);
          expect(a.calls.length).toBeGreaterThan(0);
          for (const c of a.calls) for (const v of c) expect(Number.isInteger(v)).toBe(true);
          for (const c of a.calls) expect(c[2]! > 0 && c[3]! > 0).toBe(true);
          const b = recorder();
          paintBackdropLayer(b.ctx, world, layer.id, w, h);
          expect(b.calls).toEqual(a.calls);
          if (layer.kind === 'far') {
            // Le décor fixe couvre tout le canvas (le ciel d'abord) et a plusieurs couleurs.
            expect(a.calls[0]).toEqual([0, 0, w, expect.any(Number)]);
            expect(a.colors.size).toBeGreaterThan(5);
          }
        }
      }
    });
  }
});
