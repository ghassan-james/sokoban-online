import { describe, expect, it } from 'vitest';
import { nextLevelId, unlockedAfterWin } from '../src/progression';

const IDS = ['main/001', 'main/002', 'main/003', 'coop/001', 'coop/002', 'coop/003'];

describe('nextLevelId', () => {
  it('donne le niveau suivant de la même liste', () => {
    expect(nextLevelId('main/001', IDS)).toBe('main/002');
    expect(nextLevelId('main/002', IDS)).toBe('main/003');
    expect(nextLevelId('coop/001', IDS)).toBe('coop/002');
    expect(nextLevelId('coop/002', IDS)).toBe('coop/003');
  });

  it('garde le même niveau s’il est le dernier de sa liste (sans passer à l’autre liste)', () => {
    expect(nextLevelId('main/003', IDS)).toBe('main/003');
    expect(nextLevelId('coop/003', IDS)).toBe('coop/003');
  });

  it('suit l’ordre donné (manifeste), pas l’ordre alphabétique', () => {
    expect(nextLevelId('coop/b', ['coop/a', 'coop/b', 'main/001', 'coop/c'])).toBe('coop/c');
  });

  it('garde un niveau inconnu tel quel', () => {
    expect(nextLevelId('main/999', IDS)).toBe('main/999');
  });
});

describe('unlockedAfterWin', () => {
  it('débloque le niveau principal suivant', () => {
    expect(unlockedAfterWin(1, 'main/001', 140)).toBe(2);
    expect(unlockedAfterWin(0, 'main/001', 140)).toBe(2);
    expect(unlockedAfterWin(3, 'main/003', 140)).toBe(4);
  });

  it('ne fait jamais reculer la progression', () => {
    expect(unlockedAfterWin(10, 'main/002', 140)).toBe(10);
  });

  it('plafonne au nombre de niveaux principaux', () => {
    expect(unlockedAfterWin(140, 'main/140', 140)).toBe(140);
    expect(unlockedAfterWin(139, 'main/140', 140)).toBe(140);
  });

  it('ignore les niveaux coop', () => {
    expect(unlockedAfterWin(3, 'coop/002', 140)).toBe(3);
  });
});
