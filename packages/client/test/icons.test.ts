import { describe, expect, it } from 'vitest';
import { ICON_NAMES, ICON_PX, iconColors, iconRows } from '../src/render/icons';

describe('icônes en pixel art', () => {
  it('pouvoirs, objets et emblèmes des quatre couleurs', () => {
    for (const n of ['aimant', 'double', 'teleport', 'sablier', 'retour', 'coeur', 'gem-rouge', 'gem-vert', 'gem-bleu', 'gem-jaune']) {
      expect(ICON_NAMES).toContain(n);
    }
  });

  it('chaque carte fait 16 × 16 et n’utilise que des couleurs définies', () => {
    for (const name of ICON_NAMES) {
      const rows = iconRows(name);
      expect(rows, name).toHaveLength(ICON_PX);
      const colors = iconColors(name);
      for (const row of rows) {
        expect(row.length, `${name} : ${row}`).toBe(ICON_PX);
        for (const ch of row) if (ch !== '.') expect(colors[ch], `${name} : ${ch}`).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });
});
