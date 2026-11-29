import { describe, expect, it, vi } from 'vitest';
import { ERRORS, MAX_NAME_LENGTH } from '@sokoban/core';
import {
  cleanName,
  createRoom,
  isValidCode,
  joinRoom,
  coopTimeLabel,
  coopTimeValue,
  parseCoopTimeValue,
  COOP_TIME_KEY,
  loadCoopTime,
  saveCoopTime,
  loadPseudo,
  normalizeCode,
  PSEUDO_KEY,
  roomLink,
  savePseudo,
  withTimeout,
  type MatchmakerLike,
} from '../src/net';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  };
}

describe('pseudo', () => {
  it('cleanName : espaces retirés, longueur bornée, vide → Joueur', () => {
    expect(cleanName('  Alice  ')).toBe('Alice');
    expect(cleanName('')).toBe('Joueur');
    expect(cleanName('    ')).toBe('Joueur');
    expect(cleanName('x'.repeat(40))).toHaveLength(MAX_NAME_LENGTH);
  });

  it('mémorisé dans localStorage, sans planter si le stockage échoue', () => {
    const st = memoryStorage();
    expect(loadPseudo(st)).toBe('');
    savePseudo(' Bob ', st);
    expect(st.getItem(PSEUDO_KEY)).toBe('Bob');
    expect(loadPseudo(st)).toBe('Bob');
    const broken = {
      getItem: () => {
        throw new Error('refusé');
      },
      setItem: () => {
        throw new Error('refusé');
      },
    } as unknown as Storage;
    expect(loadPseudo(broken)).toBe('');
    expect(() => savePseudo('Bob', broken)).not.toThrow();
  });
});

describe('temps coop', () => {
  it('défaut 600 s, mémorisé, « Sans limite » = null, valeur inconnue ignorée', () => {
    const st = memoryStorage();
    expect(loadCoopTime(st)).toBe(600);
    saveCoopTime(300, st);
    expect(loadCoopTime(st)).toBe(300);
    saveCoopTime(null, st);
    expect(loadCoopTime(st)).toBeNull();
    st.setItem(COOP_TIME_KEY, '123');
    expect(loadCoopTime(st)).toBe(600);
    expect(coopTimeLabel(180)).toBe('3 min');
    expect(coopTimeLabel(null)).toBe('Sans limite');
  });

  it('valeur du formulaire : « Sans limite » reste null (pas remplacé par 600)', () => {
    expect(parseCoopTimeValue(coopTimeValue(null))).toBeNull();
    for (const t of [180, 300, 600, 1200]) expect(parseCoopTimeValue(coopTimeValue(t))).toBe(t);
    expect(parseCoopTimeValue(undefined)).toBe(600);
    expect(parseCoopTimeValue('')).toBe(600);
    expect(parseCoopTimeValue('42')).toBe(600);
  });

  it('sans planter si le stockage échoue', () => {
    const broken = {
      getItem: () => {
        throw new Error('x');
      },
      setItem: () => {
        throw new Error('x');
      },
    } as unknown as Storage;
    expect(loadCoopTime(broken)).toBe(600);
    expect(() => saveCoopTime(null, broken)).not.toThrow();
  });
});

describe('codes et liens', () => {
  it('normalise et valide un code', () => {
    expect(normalizeCode(' ab c2d ')).toBe('ABC2D');
    expect(isValidCode('ABC2D')).toBe(true);
    expect(isValidCode('ABCD')).toBe(false);
    expect(isValidCode('ABCD0')).toBe(false); // 0 exclu de l'alphabet
  });

  it('lien de salle : origine + base + ?salle=CODE', () => {
    expect(roomLink('https://ex.org', '/sokoban/', 'ABC2D')).toBe('https://ex.org/sokoban/?salle=ABC2D');
    expect(roomLink('http://localhost:5173', '/', 'ABC2D')).toBe('http://localhost:5173/?salle=ABC2D');
  });
});

describe('withTimeout', () => {
  it('rejette avec le message donné au-delà du délai, et libère le résultat tardif', async () => {
    vi.useFakeTimers();
    try {
      let resolveLate!: (v: string) => void;
      const late = new Promise<string>((r) => (resolveLate = r));
      const onLate = vi.fn();
      const p = withTimeout(late, 1000, 'trop long', onLate);
      const assertion = expect(p).rejects.toThrow('trop long');
      await vi.advanceTimersByTimeAsync(1001);
      await assertion;
      resolveLate('salle');
      await vi.advanceTimersByTimeAsync(0);
      expect(onLate).toHaveBeenCalledWith('salle');
    } finally {
      vi.useRealTimers();
    }
  });

  it('laisse passer un résultat à temps', async () => {
    await expect(withTimeout(Promise.resolve(3), 1000, 'x')).resolves.toBe(3);
  });
});

describe('createRoom / joinRoom', () => {
  const fakeRoom = { roomId: 'ABC2D' } as never;

  it('crée la salle coop avec un pseudo nettoyé', async () => {
    const client: MatchmakerLike = { create: vi.fn(async () => fakeRoom), joinById: vi.fn() };
    await expect(createRoom({ size: 3, name: '  ', unlockedMain: 4 }, client)).resolves.toBe(fakeRoom);
    expect(client.create).toHaveBeenCalledWith('coop', { size: 3, name: 'Joueur', unlockedMain: 4 });
  });

  it('rejoint par code normalisé', async () => {
    const client: MatchmakerLike = { create: vi.fn(), joinById: vi.fn(async () => fakeRoom) };
    await joinRoom(' abc2d', 'Zoé', client);
    expect(client.joinById).toHaveBeenCalledWith('ABC2D', { name: 'Zoé' });
  });

  it('transmet l’avatar avec le pseudo', async () => {
    const avatar = { skin: 1, hair: 2, hairColor: 3, outfit: 4, outfitColor: 5, accessory: 1 };
    const client: MatchmakerLike = { create: vi.fn(async () => fakeRoom), joinById: vi.fn(async () => fakeRoom) };
    await joinRoom('ABC2D', { name: ' Zoé ', avatar }, client);
    expect(client.joinById).toHaveBeenCalledWith('ABC2D', { name: 'Zoé', avatar });
    await createRoom({ size: 2, name: 'A', unlockedMain: 1, avatar }, client);
    expect(client.create).toHaveBeenCalledWith('coop', { size: 2, name: 'A', unlockedMain: 1, avatar });
  });

  it('traduit les erreurs en français', async () => {
    const failing = (message: string): MatchmakerLike => ({
      create: vi.fn(async () => {
        throw new Error(message);
      }),
      joinById: vi.fn(async () => {
        throw new Error(message);
      }),
    });
    await expect(joinRoom('ABC2D', 'A', failing('room "ABC2D" not found'))).rejects.toThrow(ERRORS.roomNotFound);
    await expect(joinRoom('ABC2D', 'A', failing('room "ABC2D" is locked'))).rejects.toThrow(ERRORS.roomFullOrInProgress);
    await expect(joinRoom('ABC2D', 'A', failing('Failed to fetch'))).rejects.toThrow(ERRORS.connectionFailed);
    await expect(createRoom({ size: 2, name: 'A', unlockedMain: 1 }, failing('ECONNREFUSED'))).rejects.toThrow(
      ERRORS.connectionFailed,
    );
  });

  it('un code mal formé est refusé sans appeler le serveur', async () => {
    const client: MatchmakerLike = { create: vi.fn(), joinById: vi.fn() };
    await expect(joinRoom('AB', 'A', client)).rejects.toThrow(ERRORS.roomNotFound);
    expect(client.joinById).not.toHaveBeenCalled();
  });
});
