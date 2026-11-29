import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createState, parseLevel, terrainAt, WORLDS } from '@sokoban/core';

const levelsDir = resolve(import.meta.dirname, '../../../levels');
const manifest = JSON.parse(readFileSync(resolve(levelsDir, 'manifest.json'), 'utf8')) as {
  main: string[];
  coop: string[];
};

describe('niveaux convertis', () => {
  it('contient 140 niveaux principaux', () => {
    expect(manifest.main.length).toBe(140);
  });

  manifest.main.forEach((path, i) => {
    it(`${path} est valide`, () => {
      const text = readFileSync(resolve(levelsDir, path), 'utf8');
      const l = parseLevel(path.replace(/\.txt$/, ''), text);
      expect(l.starts.length).toBe(4);
      expect(l.world).toBe(WORLDS[Math.floor(i / 20)]);
      expect(l.timeLimitSec).toBeNull();
      expect(() => createState(l, 4, 180)).not.toThrow();
      const boxCells = new Set(l.boxes.map((b) => `${b.x},${b.y}`));
      for (const s of l.starts.slice(1)) {
        expect(terrainAt(l, s.x, s.y)).not.toBe('goal');
        expect(boxCells.has(`${s.x},${s.y}`)).toBe(false);
      }
    });
  });
});
