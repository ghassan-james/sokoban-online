import { describe, expect, it } from 'vitest';
import { dpadToDir, mergePads, noButtons, pressedNow, readPad, stickToDir } from '../src/gamepad';

describe('stickToDir', () => {
  it('8 secteurs (y vers le bas)', () => {
    expect(stickToDir(1, 0)).toBe('right');
    expect(stickToDir(-1, 0)).toBe('left');
    expect(stickToDir(0, -1)).toBe('up');
    expect(stickToDir(0, 1)).toBe('down');
    expect(stickToDir(0.7, -0.7)).toBe('upRight');
    expect(stickToDir(-0.7, -0.7)).toBe('upLeft');
    expect(stickToDir(0.7, 0.7)).toBe('downRight');
    expect(stickToDir(-0.7, 0.7)).toBe('downLeft');
  });

  it('limites des secteurs à 22,5°', () => {
    const at = (deg: number) => stickToDir(Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180));
    expect(at(22)).toBe('right');
    expect(at(23)).toBe('downRight');
    expect(at(-22)).toBe('right');
    expect(at(-23)).toBe('upRight');
    expect(at(179)).toBe('left');
    expect(at(-179)).toBe('left');
  });

  it('zone morte 0,35 par défaut', () => {
    expect(stickToDir(0.3, 0)).toBeNull();
    expect(stickToDir(0.2, 0.2)).toBeNull();
    expect(stickToDir(0.36, 0)).toBe('right');
    expect(stickToDir(0, 0)).toBeNull();
    expect(stickToDir(0.3, 0, 0.1)).toBe('right');
    expect(stickToDir(Number.NaN, 0)).toBeNull();
  });
});

describe('dpadToDir', () => {
  it('combine les flèches comme le clavier', () => {
    expect(dpadToDir(true, false, false, false)).toBe('up');
    expect(dpadToDir(true, false, false, true)).toBe('upRight');
    expect(dpadToDir(false, true, true, false)).toBe('downLeft');
    expect(dpadToDir(false, false, false, false)).toBeNull();
  });

  it('deux flèches opposées s’annulent', () => {
    expect(dpadToDir(true, true, false, false)).toBeNull();
    expect(dpadToDir(true, true, false, true)).toBe('right');
  });
});

function pad(pressed: number[], axes: number[] = [0, 0]) {
  return { axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i) })) };
}

describe('readPad', () => {
  it('croix prioritaire sur le stick, boutons A, B et Start', () => {
    expect(readPad(pad([12], [1, 0])).dir).toBe('up');
    expect(readPad(pad([], [1, 0])).dir).toBe('right');
    expect(readPad(pad([], [0.1, 0])).dir).toBeNull();
    expect(readPad(pad([0, 9]))).toEqual({ dir: null, ...noButtons(), a: true, start: true });
    expect(readPad({ axes: [], buttons: [] })).toEqual({ dir: null, ...noButtons() });
  });

  it('X, Y, LB et RB (pouvoirs et retour arrière)', () => {
    expect(readPad(pad([2, 3, 4, 5]))).toEqual({ dir: null, ...noButtons(), x: true, y: true, lb: true, rb: true });
  });

  it('pressedNow : seulement les boutons qui viennent d’être enfoncés', () => {
    const up = noButtons();
    expect(pressedNow(up, { ...up, a: true, start: true })).toEqual(['start', 'a']);
    expect(pressedNow({ ...up, a: true, start: true }, { ...up, a: true, b: true, start: true })).toEqual(['b']);
    expect(pressedNow(up, { ...up, x: true, rb: true, lb: true })).toEqual(['x', 'rb', 'lb']);
  });

  it('mergePads : première direction, boutons cumulés', () => {
    const r = mergePads([
      { dir: null, ...noButtons(), b: true, y: true },
      { dir: 'left', ...noButtons(), a: true },
    ]);
    expect(r).toEqual({ dir: 'left', ...noButtons(), a: true, b: true, y: true });
  });
});
