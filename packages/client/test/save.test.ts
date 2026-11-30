import { describe, expect, it } from 'vitest';
import { loadSave, markPowersSeen, nextSoloTime, recordWin, SAVE_KEY, writeSave } from '../src/save';
import type { SaveData } from '../src/save';

const DEFAULTS: SaveData = { unlockedMain: 1, completed: [], score: 0, timeLimitSec: 300, seenPowers: [], lastWorld: null };

function fakeStorage(initial?: string): Storage & { raw: Map<string, string> } {
  const raw = new Map<string, string>();
  if (initial !== undefined) raw.set(SAVE_KEY, initial);
  return {
    raw,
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

describe('save', () => {
  it('défauts sans stockage', () => {
    expect(loadSave(null)).toEqual(DEFAULTS);
  });

  it('défauts si getItem lève', () => {
    expect(loadSave(throwing())).toEqual(DEFAULTS);
  });

  it('défauts si JSON invalide', () => {
    expect(loadSave(fakeStorage('{pas du json'))).toEqual(DEFAULTS);
    expect(loadSave(fakeStorage('42'))).toEqual(DEFAULTS);
  });

  it('ancien chrono (curseur de 30 s à 10 min) : migré vers le choix le plus proche', () => {
    const load = (t: unknown): number | null => loadSave(fakeStorage(JSON.stringify({ ...DEFAULTS, timeLimitSec: t }))).timeLimitSec;
    expect(load(30)).toBe(180);
    expect(load(180)).toBe(180);
    expect(load(210)).toBe(180);
    expect(load(240)).toBe(300); // à égale distance : le plus long
    expect(load(330)).toBe(300);
    expect(load(450)).toBe(600);
    expect(load(600)).toBe(600);
    expect(load(9999)).toBe(1200);
    expect(load(1200)).toBe(1200);
  });

  it('temps solo : null = sans limite, absent ou illisible = 5 min', () => {
    expect(loadSave(fakeStorage(JSON.stringify({ ...DEFAULTS, timeLimitSec: null }))).timeLimitSec).toBeNull();
    expect(loadSave(fakeStorage(JSON.stringify({ unlockedMain: 2 }))).timeLimitSec).toBe(300);
    expect(loadSave(fakeStorage(JSON.stringify({ ...DEFAULTS, timeLimitSec: 'x' }))).timeLimitSec).toBe(300);
    const s = fakeStorage();
    writeSave({ ...DEFAULTS, timeLimitSec: null }, s);
    expect(loadSave(s).timeLimitSec).toBeNull();
  });

  it('nextSoloTime fait défiler les choix du coop, « Sans limite » compris', () => {
    const seen: (number | null)[] = [];
    let t: number | null = 180;
    for (let i = 0; i < 6; i++) {
      seen.push(t);
      t = nextSoloTime(t);
    }
    expect(seen).toEqual([180, 300, 600, 1200, null, 180]);
    expect(nextSoloTime(42)).toBe(180);
  });

  it('ignore les champs de mauvais type', () => {
    const s = fakeStorage(JSON.stringify({ unlockedMain: 'x', completed: [1, 'main/001'], score: -5 }));
    expect(loadSave(s)).toEqual({ ...DEFAULTS, completed: ['main/001'] });
  });

  it('writeSave puis loadSave font un aller-retour', () => {
    const s = fakeStorage();
    const data: SaveData = { unlockedMain: 5, completed: ['main/001'], score: 40, timeLimitSec: 600, seenPowers: ['aimant'], lastWorld: 'volcan' };
    writeSave(data, s);
    expect(loadSave(s)).toEqual(data);
  });

  it('writeSave ne lève pas si setItem lève', () => {
    expect(() => writeSave(DEFAULTS, throwing())).not.toThrow();
    expect(() => writeSave(DEFAULTS, null)).not.toThrow();
  });

  it('recordWin sur main/001 débloque le 2 et donne 10 points', () => {
    const r = recordWin(DEFAULTS, 'main/001', 140);
    expect(r.unlockedMain).toBe(2);
    expect(r.score).toBe(10);
    expect(r.completed).toEqual(['main/001']);
    expect(DEFAULTS.completed).toEqual([]); // pas de mutation
  });

  it('une 2e victoire sur le même niveau ne change pas le score', () => {
    const once = recordWin(DEFAULTS, 'main/001', 140);
    expect(recordWin(once, 'main/001', 140)).toEqual(once);
  });

  it('rejouer un ancien niveau ne verrouille rien', () => {
    const far = { ...DEFAULTS, unlockedMain: 10 };
    expect(recordWin(far, 'main/003', 140).unlockedMain).toBe(10);
  });

  it('victoire sur main/140 : unlockedMain reste 140', () => {
    const r = recordWin({ ...DEFAULTS, unlockedMain: 140 }, 'main/140', 140);
    expect(r.unlockedMain).toBe(140);
    expect(r.score).toBe(10);
  });

  it('seenPowers : pouvoirs connus seulement, sans doublon (anciennes sauvegardes : vide)', () => {
    const s = fakeStorage(JSON.stringify({ ...DEFAULTS, seenPowers: ['aimant', 'aimant', 'x', 3, 'teleport'] }));
    expect(loadSave(s).seenPowers).toEqual(['aimant', 'teleport']);
    const old = fakeStorage(JSON.stringify({ unlockedMain: 3, completed: [], score: 0, timeLimitSec: 180 }));
    expect(loadSave(old).seenPowers).toEqual([]);
  });

  it('markPowersSeen ajoute sans doublon ni mutation', () => {
    const once = markPowersSeen(DEFAULTS, ['aimant']);
    expect(once.seenPowers).toEqual(['aimant']);
    expect(markPowersSeen(once, ['aimant', 'double']).seenPowers).toEqual(['aimant', 'double']);
    expect(DEFAULTS.seenPowers).toEqual([]);
  });
});

describe('lastWorld (fond des menus)', () => {
  it('monde inconnu ou absent : null', () => {
    const s = fakeStorage(JSON.stringify({ lastWorld: 'lune' }));
    expect(loadSave(s).lastWorld).toBeNull();
  });
});
