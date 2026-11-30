import { describe, expect, it, vi } from 'vitest';
import { RECONNECTION_SECONDS } from '@sokoban/core';
import {
  clearRejoin,
  loadRejoin,
  REJOIN_KEY,
  REJOIN_MAX_DELAY_MS,
  REJOIN_MAX_RETRIES,
  retryNow,
  saveRejoin,
  tuneReconnection,
} from '../src/session/rejoin';
import { RoomLink, type RoomLike } from '../src/session/RoomLink';

function fakeStorage(): Storage & { raw: Map<string, string> } {
  const raw = new Map<string, string>();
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

describe('jeton de retour (sessionStorage)', () => {
  it('gardé, relu tant que le serveur garde la place, puis périmé', () => {
    const s = fakeStorage();
    saveRejoin('ABCDE:tok', 1000, s);
    expect(s.raw.has(REJOIN_KEY)).toBe(true);
    expect(loadRejoin(1000 + 60_000, s)).toBe('ABCDE:tok');
    expect(loadRejoin(1000 + RECONNECTION_SECONDS * 1000 + 1, s)).toBeNull();
  });

  it('effacé au départ volontaire ; illisible ou absent : null', () => {
    const s = fakeStorage();
    saveRejoin('ABCDE:tok', 0, s);
    clearRejoin(s);
    expect(loadRejoin(0, s)).toBeNull();
    s.setItem(REJOIN_KEY, '{oups');
    expect(loadRejoin(0, s)).toBeNull();
    saveRejoin(undefined, 0, s);
    expect(loadRejoin(0, null)).toBeNull();
  });
});

describe('reconnexion automatique', () => {
  it('assez d’essais pour couvrir la fenêtre de garde, dès l’entrée', () => {
    const room = { reconnection: { enabled: false, maxRetries: 15, minUptime: 5000, maxDelay: 5000, isReconnecting: false } };
    tuneReconnection(room);
    expect(room.reconnection.enabled).toBe(true);
    expect(room.reconnection.minUptime).toBe(0);
    expect(REJOIN_MAX_RETRIES * REJOIN_MAX_DELAY_MS).toBeGreaterThan(RECONNECTION_SECONDS * 1000);
  });

  it('retour sur la page : l’essai en attente part tout de suite, une fois', () => {
    const retry = vi.fn();
    const room = {
      reconnection: { enabled: true, maxRetries: 60, minUptime: 0, maxDelay: 4000, isReconnecting: true },
      retryTimeout: setTimeout(() => {}, 100_000),
      retryReconnection: retry,
    };
    expect(retryNow(room, 10_000)).toBe(true);
    expect(retryNow(room, 10_500)).toBe(false); // focus + pageshow ensemble : un seul essai
    expect(retry).toHaveBeenCalledTimes(1);
    room.reconnection.isReconnecting = false;
    expect(retryNow(room, 20_000)).toBe(false);
  });
});

describe('RoomLink et jeton', () => {
  function fakeRoom(): RoomLike {
    const signal = <F>() => Object.assign((_cb: F) => undefined, { remove: (_cb: F) => undefined });
    return {
      roomId: 'ABCDE',
      reconnectionToken: 'ABCDE:tok',
      reconnection: { enabled: true, maxRetries: 15, minUptime: 5000, maxDelay: 5000, isReconnecting: false },
      send: () => {},
      onMessage: () => () => {},
      leave: () => Promise.resolve(1000),
      onLeave: signal(),
      onDrop: signal(),
      onReconnect: signal(),
    };
  }

  it('jeton gardé à l’entrée, effacé quand on quitte la salle', async () => {
    const store = fakeStorage();
    vi.stubGlobal('sessionStorage', store);
    try {
      const room = fakeRoom();
      const link = new RoomLink(room);
      expect(loadRejoin(Date.now(), store)).toBe('ABCDE:tok');
      expect(room.reconnection!.minUptime).toBe(0);
      await link.leave();
      expect(loadRejoin(Date.now(), store)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
