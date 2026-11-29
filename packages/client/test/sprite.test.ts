import { describe, expect, it } from 'vitest';
import { alphaBounds, fitInBox } from '../src/render/sprite';

function image(w: number, h: number, opaque: [number, number][]): number[] {
  const data = new Array<number>(w * h * 4).fill(0);
  for (const [x, y] of opaque) data[(y * w + x) * 4 + 3] = 255;
  return data;
}

describe('alphaBounds', () => {
  it('rectangle des pixels visibles', () => {
    expect(alphaBounds(image(6, 5, [[1, 2], [4, 3], [2, 1]]), 6, 5)).toEqual({ x: 1, y: 1, w: 4, h: 3 });
  });

  it('image transparente : image entière', () => {
    expect(alphaBounds(image(4, 4, []), 4, 4)).toEqual({ x: 0, y: 0, w: 4, h: 4 });
  });
});

describe('fitInBox', () => {
  it('garde les proportions dans la boîte', () => {
    const tall = fitInBox(70, 109, 64, 80);
    expect(tall.w).toBeCloseTo((70 * 80) / 109);
    expect(tall.h).toBeCloseTo(80);
    expect(fitInBox(200, 100, 64, 80)).toEqual({ w: 64, h: 32 });
  });
});
