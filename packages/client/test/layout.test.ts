import { describe, expect, it } from 'vitest';
import { computeBoardLayout } from '../src/layout';

const HUD = 64;

function expectFits(
  l: { tile: number; x: number; y: number; framePad: number },
  viewW: number,
  viewH: number,
  cols: number,
  rows: number,
): void {
  expect(l.x - l.framePad).toBeGreaterThanOrEqual(0);
  expect(l.y - l.framePad).toBeGreaterThanOrEqual(HUD);
  expect(l.x + cols * l.tile + l.framePad).toBeLessThanOrEqual(viewW);
  expect(l.y + rows * l.tile + l.framePad).toBeLessThanOrEqual(viewH);
}

describe('computeBoardLayout', () => {
  it('8×8 dans 1280×720 : tuile ≤ 132 et tout tient', () => {
    const l = computeBoardLayout(1280, 720, 8, 8, HUD);
    expect(l.tile).toBeLessThanOrEqual(132);
    expect(l.tile).toBeGreaterThanOrEqual(20);
    expect(l.framePad).toBe(Math.min(104, Math.max(58, Math.round(l.tile * 0.92))));
    expectFits(l, 1280, 720, 8, 8);
  });

  it('prend la plus grande tuile possible (compute_tile_size)', () => {
    const l = computeBoardLayout(1280, 720, 8, 8, HUD);
    const bigger = l.tile + 1;
    const pad = Math.min(104, Math.max(58, Math.round(bigger * 0.92)));
    expect(8 * bigger + 2 * pad).toBeGreaterThan(720 - HUD - 20);
  });

  it('plafonne la tuile à 132 sur un très grand écran', () => {
    const l = computeBoardLayout(3840, 2160, 4, 4, HUD);
    expect(l.tile).toBe(132);
    expect(l.framePad).toBe(104);
  });

  it('centre le plateau sous la barre du haut', () => {
    const l = computeBoardLayout(1280, 720, 8, 8, HUD);
    expect(l.x).toBe(Math.round((1280 - 8 * l.tile) / 2));
    expect(l.y).toBe(HUD + Math.round((720 - HUD - 8 * l.tile) / 2));
  });

  it('30×20 dans 375×667 : tuile ≥ 12 et tout tient', () => {
    const l = computeBoardLayout(375, 667, 30, 20, HUD);
    expect(l.tile).toBeGreaterThanOrEqual(12);
    expectFits(l, 375, 667, 30, 20);
  });

  it('1280×720 puis 720×1280 : nouvelle tuile, plateau toujours visible', () => {
    const a = computeBoardLayout(1280, 720, 8, 8, HUD);
    const b = computeBoardLayout(720, 1280, 8, 8, HUD);
    expect(b.tile).not.toBe(a.tile);
    expectFits(a, 1280, 720, 8, 8);
    expectFits(b, 720, 1280, 8, 8);
  });
});
