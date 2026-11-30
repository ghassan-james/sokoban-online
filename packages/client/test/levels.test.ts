import { describe, expect, it } from 'vitest';
import { buildLevelSet, getLevel, getLevelSet, hasLevel } from '../src/levels';

const text = (name: string): string => `name: ${name}\nworld: prairie\n---\n#####\n#@$.#\n#####\n`;

describe('levels', () => {
  it('buildLevelSet suit l’ordre du manifeste', () => {
    const set = buildLevelSet(
      { main: ['main/002.txt', 'main/001.txt'], coop: [] },
      { 'main/001.txt': text('Un'), 'main/002.txt': text('Deux') },
    );
    expect(set.main.map((l) => l.id)).toEqual(['main/002', 'main/001']);
    expect(set.main[0]!.name).toBe('Deux');
    expect(set.coop).toEqual([]);
  });

  it('buildLevelSet signale un fichier manquant', () => {
    expect(() => buildLevelSet({ main: ['main/404.txt'], coop: [] }, {})).toThrow(/main\/404/);
  });

  it('charge les 140 niveaux du dépôt', () => {
    const set = getLevelSet();
    expect(set.main).toHaveLength(140);
    expect(set.main[0]!.id).toBe('main/001');
    expect(getLevel('main/130').world).toBe('espace');
  });

  it('getLevel refuse un identifiant inconnu', () => {
    expect(() => getLevel('main/999')).toThrow(/main\/999/);
  });

  it('niveaux de démo (développement) : ouverts par identifiant, absents des listes', () => {
    for (const id of ['demo/pouvoirs', 'demo/canyon', 'demo/volcan', 'demo/glace', 'demo/ciel', 'demo/espace']) {
      expect(hasLevel(id)).toBe(true);
      expect(getLevel(id).id).toBe(id);
    }
    const set = getLevelSet();
    expect([...set.main, ...set.coop].some((l) => l.id.startsWith('demo/'))).toBe(false);
  });
});
