import { describe, expect, it } from 'vitest';
import { parseLevel, terrainAt, WORLDS } from '@sokoban/core';

const hdr = 'name: T\nworld: classique\n---\n';

describe('parseLevel', () => {
  it('rejects a duplicated header key', () => {
    expect(() => parseLevel('t', 'name: A\nworld: prairie\nname: B\n---\n#####\n#@$.#\n#####')).toThrow(
      /en double « name »/,
    );
  });

  it('parses header and grid', () => {
    const l = parseLevel('main/001', 'name: Test\nworld: prairie\ntime: 60\n---\n#####\n#@$.#\n#####');
    expect(l.id).toBe('main/001');
    expect(l.name).toBe('Test');
    expect(l.world).toBe('prairie');
    expect(l.timeLimitSec).toBe(60);
    expect(l.width).toBe(5);
    expect(l.height).toBe(3);
    expect(terrainAt(l, 3, 1)).toBe('goal');
    expect(l.boxes).toEqual([{ x: 2, y: 1, weight: 1 }]);
    expect(l.starts).toEqual([{ x: 1, y: 1 }]);
  });

  it('box and player on goal', () => {
    const a = parseLevel('t', hdr + '#####\n#@*#\n#####');
    expect(a.boxes).toEqual([{ x: 2, y: 1, weight: 1 }]);
    expect(terrainAt(a, 2, 1)).toBe('goal');
    const b = parseLevel('t', hdr + '#####\n#+$#\n#####');
    expect(b.starts[0]).toEqual({ x: 1, y: 1 });
    expect(terrainAt(b, 1, 1)).toBe('goal');
  });

  it('heavy boxes', () => {
    const l = parseLevel('t', hdr + '#######\n#@ABC.#\n#..   #\n#######');
    expect(l.boxes.map((b) => b.weight)).toEqual([2, 3, 4]);
    const m = parseLevel('t', hdr + '####\n#@b#\n####');
    expect(m.boxes).toEqual([{ x: 2, y: 1, weight: 3 }]);
    expect(terrainAt(m, 2, 1)).toBe('goal');
  });

  it('extra starts ordered by player number', () => {
    const l = parseLevel('t', hdr + '#######\n#@4 2 3#\n#######');
    expect(l.starts).toEqual([{ x: 1, y: 1 }, { x: 4, y: 1 }, { x: 6, y: 1 }, { x: 2, y: 1 }]);
  });

  it('pads short rows with floor', () => {
    const l = parseLevel('t', hdr + '#####\n#@$.\n#####');
    expect(l.width).toBe(5);
    expect(terrainAt(l, 4, 1)).toBe('floor');
  });

  it('outside grid is wall', () => {
    const l = parseLevel('t', hdr + '#####\n#@$.#\n#####');
    expect(terrainAt(l, -1, 0)).toBe('wall');
    expect(terrainAt(l, 99, 0)).toBe('wall');
    expect(terrainAt(l, 0, 99)).toBe('wall');
  });

  it('time is optional', () => {
    expect(parseLevel('t', hdr + '#####\n#@$.#\n#####').timeLimitSec).toBeNull();
  });

  it('accepts CRLF and ignores trailing blank lines', () => {
    const l = parseLevel('t', 'name: T\r\nworld: glace\r\n\r\n---\r\n#####\r\n#@$.#\r\n#####\r\n\r\n');
    expect(l.height).toBe(3);
    expect(l.width).toBe(5);
  });

  it('rejects invalid levels', () => {
    expect(() => parseLevel('t', hdr + '#####\n# $.#\n#####')).toThrow();
    expect(() => parseLevel('t', hdr + '#####\n#@@$.#\n#####')).toThrow();
    expect(() => parseLevel('t', hdr + '#####\n#@Z$.#\n#####')).toThrow();
    expect(() => parseLevel('t', 'name: T\nworld: mars\n---\n#####\n#@$.#\n#####')).toThrow();
    expect(() => parseLevel('t', hdr + '######\n#@3$.#\n######')).toThrow();
    expect(() => parseLevel('t', hdr + '######\n#@$..#\n######')).toThrow(); // moins de caisses que d'objectifs
    expect(() => parseLevel('t', 'name: T\nworld: classique\nfoo: x\n---\n#####\n#@$.#\n#####')).toThrow();
    expect(() => parseLevel('t', 'name: T\nworld: classique\n#@$.')).toThrow();
  });

  it('error messages are French and include the level id', () => {
    expect(() => parseLevel('main/001', hdr + '#####\n#@Z$.#\n#####')).toThrow(/main\/001.*symbole inconnu/);
  });

  it('exposes world order', () => {
    expect(WORLDS).toEqual(['classique', 'prairie', 'canyon', 'volcan', 'glace', 'ciel', 'espace']);
  });
});
