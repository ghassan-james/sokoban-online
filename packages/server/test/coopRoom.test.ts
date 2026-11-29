import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { boot, type ColyseusTestServer } from '@colyseus/testing';
import type { Room as SDKRoom } from '@colyseus/sdk';
import {
  ERRORS,
  ROOM_CODE_ALPHABET,
  type CreateOptions,
  type LevelMessage,
  type LobbyMessage,
  type StateMessage,
  type VotesMessage,
} from '@sokoban/core';
import { createGameServer } from '../src/app';
import { CoopRoom, pickGameSlots } from '../src/CoopRoom';
import { generateRoomCode } from '../src/roomCode';

// --- Boîte de réception : mémorise tous les messages d'une connexion ---------

interface Inbox {
  /** Prochain message `type` vérifiant `pred` ; les messages de ce type qui le précèdent sont jetés. */
  next<T = unknown>(type: string, pred?: (msg: T) => boolean, timeoutMs?: number): Promise<T>;
  /** Vrai si un message `type` déjà reçu (non consommé) existe. */
  has(type: string): boolean;
}

function inbox(room: SDKRoom): Inbox {
  const log: { type: string; msg: unknown }[] = [];
  let wake: (() => void) | null = null;
  room.onMessage('*', (type: string | number, msg: unknown) => {
    log.push({ type: String(type), msg });
    wake?.();
  });
  return {
    has: (type) => log.some((e) => e.type === type),
    next<T>(type: string, pred: (msg: T) => boolean = () => true, timeoutMs = 3000): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
          wake = null;
          reject(new Error(`message « ${type} » attendu, reçus : ${log.map((e) => e.type).join(', ')}`));
        }, timeoutMs);
        const check = (): void => {
          const i = log.findIndex((e) => e.type === type && pred(e.msg as T));
          if (i < 0) return;
          const found = log[i]!.msg as T;
          for (let j = i; j >= 0; j--) if (log[j]!.type === type) log.splice(j, 1);
          clearTimeout(timer);
          wake = null;
          resolve(found);
        };
        wake = check;
        check();
      });
    },
  };
}

// --- Serveur de test ---------------------------------------------------------

let colyseus: ColyseusTestServer;
const defaultRestartDelay = CoopRoom.restartDelayMs;

beforeAll(async () => {
  colyseus = await boot(createGameServer());
});
afterEach(async () => {
  CoopRoom.restartDelayMs = defaultRestartDelay;
  await colyseus.cleanup();
});
afterAll(async () => {
  await colyseus.shutdown();
});

const hostOptions: CreateOptions = { size: 2, name: 'Alice', unlockedMain: 3 };

async function createRoom(opts: CreateOptions = hostOptions): Promise<{ room: SDKRoom; box: Inbox }> {
  const room = await colyseus.sdk.create('coop', opts);
  return { room, box: inbox(room) };
}

async function joinRoom(code: string, name: string): Promise<{ room: SDKRoom; box: Inbox }> {
  const room = await colyseus.sdk.joinById(code, { name });
  return { room, box: inbox(room) };
}

/** Salle à deux, partie coop/001 lancée. */
async function startedCoop(): Promise<{ a: SDKRoom; b: SDKRoom; ia: Inbox; ib: Inbox }> {
  const { room: a, box: ia } = await createRoom();
  await ia.next<LobbyMessage>('lobby');
  const { room: b, box: ib } = await joinRoom(a.roomId, 'Bob');
  await ia.next<LobbyMessage>('lobby', (m) => m.players.length === 2);
  a.send('chooseLevel', { levelId: 'coop/001' });
  await ia.next<LobbyMessage>('lobby', (m) => m.levelId === 'coop/001');
  a.send('start', {});
  await ia.next<LevelMessage>('level');
  await ib.next<LevelMessage>('level');
  return { a, b, ia, ib };
}

// --- Tests -------------------------------------------------------------------

describe('generateRoomCode', () => {
  it('donne 5 caractères de l’alphabet', () => {
    for (const r of [0, 0.5, 0.999999, 1]) {
      const code = generateRoomCode(() => r);
      expect(code).toHaveLength(5);
      for (const c of code) expect(ROOM_CODE_ALPHABET).toContain(c);
    }
    expect(generateRoomCode(() => 0)).toBe('AAAAA');
  });

  it('suit la suite pseudo-aléatoire', () => {
    const seq = [0, 0.1, 0.5, 0.9, 0.99];
    let i = 0;
    const code = generateRoomCode(() => seq[i++]!);
    expect(code).toMatch(/^[A-HJKMNP-Z2-9]{5}$/);
    expect(new Set(code).size).toBeGreaterThan(1);
  });
});

describe('CoopRoom', () => {
  it('crée une salle avec un code et envoie le lobby à l’hôte', async () => {
    const { room, box } = await createRoom();
    expect(room.roomId).toMatch(/^[A-HJKMNP-Z2-9]{5}$/);
    const lobby = await box.next<LobbyMessage>('lobby');
    expect(lobby.code).toBe(room.roomId);
    expect(lobby.hostIndex).toBe(0);
    expect(lobby.size).toBe(2);
    expect(lobby.players).toEqual([{ index: 0, name: 'Alice', connected: true }]);
  });

  it('refuse une taille invalide', async () => {
    await expect(colyseus.sdk.create('coop', { size: 7, name: 'X', unlockedMain: 0 })).rejects.toThrow();
  });

  it('accepte un 2ᵉ joueur, refuse un 3ᵉ (salle pleine)', async () => {
    const { room: a, box: ia } = await createRoom();
    await ia.next('lobby');
    const { box: ib } = await joinRoom(a.roomId, 'Bob');
    const lobby = await ib.next<LobbyMessage>('lobby');
    expect(lobby.players.map((p) => [p.index, p.name])).toEqual([
      [0, 'Alice'],
      [1, 'Bob'],
    ]);
    expect(lobby.yourIndex).toBe(1);
    expect((await ia.next<LobbyMessage>('lobby', (m) => m.players.length === 2)).yourIndex).toBe(0);
    await expect(colyseus.sdk.joinById(a.roomId, { name: 'Carol' })).rejects.toThrow(/locked|full/);
  });

  it('refuse une salle inexistante', async () => {
    await expect(colyseus.sdk.joinById('ZZZZZ', { name: 'Carol' })).rejects.toThrow(/not found/);
  });

  it('refuse start d’un non-hôte et un niveau non débloqué', async () => {
    const { room: a, box: ia } = await createRoom();
    await ia.next('lobby');
    const { room: b, box: ib } = await joinRoom(a.roomId, 'Bob');
    await ib.next('lobby');

    b.send('start', {});
    expect(await ib.next<{ message: string }>('error')).toEqual({ message: ERRORS.notHostStart });

    a.send('chooseLevel', { levelId: 'main/005' });
    expect(await ia.next<{ message: string }>('error')).toEqual({ message: ERRORS.levelLocked });

    // Messages mal formés : ignorés sans planter la salle.
    a.send('chooseLevel', { levelId: 42 });
    a.send('chooseLevel', null);
    a.send('intent', { dir: 'diagonal' });

    a.send('chooseLevel', { levelId: 'main/003' });
    const lobby = await ia.next<LobbyMessage>('lobby', (m) => m.levelId === 'main/003');
    expect(lobby.levelId).toBe('main/003');
    expect(ib.has('level')).toBe(false);
  });

  it('lance coop/001 : level puis states dont le tick augmente ; rejoindre échoue', async () => {
    const { room: a, box: ia } = await createRoom();
    await ia.next('lobby');
    const { room: b, box: ib } = await joinRoom(a.roomId, 'Bob');
    await ia.next<LobbyMessage>('lobby', (m) => m.players.length === 2);
    a.send('chooseLevel', { levelId: 'coop/001' });
    await ia.next<LobbyMessage>('lobby', (m) => m.levelId === 'coop/001');
    a.send('start', {});

    const la = await ia.next<LevelMessage>('level');
    const lb = await ib.next<LevelMessage>('level');
    expect(la).toEqual({ levelId: 'coop/001', playerCount: 2, yourIndex: 0, names: ['Alice', 'Bob'] });
    expect(lb).toEqual({ levelId: 'coop/001', playerCount: 2, yourIndex: 1, names: ['Alice', 'Bob'] });

    const s1 = await ia.next<StateMessage>('state');
    const s2 = await ia.next<StateMessage>('state');
    expect(s2.state.tick).toBeGreaterThan(s1.state.tick);
    expect(s1.state.players).toHaveLength(2);
    await ib.next<StateMessage>('state');

    await expect(colyseus.sdk.joinById(a.roomId, { name: 'Carol' })).rejects.toThrow(/locked/);
    void b;
  });

  it('applique les intentions (collantes) du joueur', async () => {
    const { a, ia } = await startedCoop();
    const before = await ia.next<StateMessage>('state');
    const x0 = before.state.players[0]!.x;
    // Une pression brève : la direction est gardée jusqu'au prochain tick utile.
    a.send('intent', { dir: 'right' });
    a.send('intent', { dir: null });
    const moved = await ia.next<StateMessage>('state', (m) => m.state.players[0]!.x !== x0);
    expect(moved.state.players[0]!.x).toBe(x0 + 1);
    expect(moved.events).toContainEqual({ type: 'moved', player: 0 });
  });

  it('J2 se déconnecte pendant coop/001 → fantôme puis notEnoughPlayers', async () => {
    const { b, ia } = await startedCoop();
    await ia.next<StateMessage>('state');
    await b.leave();
    const ghost = await ia.next<StateMessage>('state', (m) => m.state.players[1]!.alive === false);
    expect(ghost.state.players[0]!.alive).toBe(true);
    await ia.next('notEnoughPlayers');
  });

  it('coupure : reconnexion automatique, la place est reprise au redémarrage', async () => {
    CoopRoom.restartDelayMs = 800;
    const { b, ia, ib } = await startedCoop();
    // Reconnexion automatique du SDK immédiate (par défaut : 5 s de présence minimale).
    b.reconnection.minUptime = 0;
    b.reconnection.minDelay = 10;
    b.reconnection.delay = 10;
    const reconnected = new Promise<void>((resolve) => b.onReconnect.once(resolve));
    await ia.next<StateMessage>('state');
    void b.leave(false); // ne se résout pas : la salle se reconnecte ; fermeture sans consentement → onDrop + allowReconnection
    await ia.next<StateMessage>('state', (m) => m.state.players[1]!.alive === false);
    await ia.next('notEnoughPlayers');
    await reconnected;
    // Le SDK se reconnecte tout seul ; au redémarrage les deux joueurs repartent.
    const la = await ia.next<LevelMessage>('level', () => true, 5000);
    expect(la.playerCount).toBe(2);
    const lb = await ib.next<LevelMessage>('level', () => true, 5000);
    expect(lb.yourIndex).toBe(1);
    const s = await ia.next<StateMessage>('state', (m) => m.state.tick === 1);
    expect(s.state.players.every((p) => p.alive)).toBe(true);
  });

  it('vote de redémarrage : les deux votent → tick repart à 1', async () => {
    const { a, b, ia, ib } = await startedCoop();
    await ia.next<StateMessage>('state', (m) => m.state.tick >= 3);
    a.send('restartVote', {});
    expect(await ib.next<VotesMessage>('votes')).toEqual({ count: 1, needed: 2 });
    b.send('restartVote', {});
    await ia.next<LevelMessage>('level');
    const restarted = await ia.next<StateMessage>('state', (m) => m.state.tick === 1);
    expect(restarted.state.tick).toBe(1);
  });

  it('l’hôte part → le joueur connecté suivant devient hôte', async () => {
    const { room: a, box: ia } = await createRoom();
    await ia.next('lobby');
    const { room: b, box: ib } = await joinRoom(a.roomId, 'Bob');
    await ib.next('lobby');
    await a.leave();
    const lobby = await ib.next<LobbyMessage>('lobby', (m) => m.players.length === 1);
    expect(lobby.hostIndex).toBe(1);
    b.send('chooseLevel', { levelId: 'coop/002' });
    await ib.next<LobbyMessage>('lobby', (m) => m.levelId === 'coop/002');
  });
});

describe('pickGameSlots', () => {
  it('garde un joueur par départ, le surplus devient spectateur', () => {
    expect(pickGameSlots([0, 1, 3], 4)).toEqual({ players: [0, 1, 3], spectators: [] });
    expect(pickGameSlots([0, 1, 2, 3], 2)).toEqual({ players: [0, 1], spectators: [2, 3] });
    expect(pickGameSlots([2], 1)).toEqual({ players: [2], spectators: [] });
    expect(pickGameSlots([], 4)).toEqual({ players: [], spectators: [] });
  });
});

describe('CoopRoom à 3', () => {
  it('C revient après un redémarrage sans lui → level spectateur (-1) puis states', async () => {
    const { room: a, box: ia } = await createRoom({ size: 3, name: 'Alice', unlockedMain: 0 });
    await ia.next('lobby');
    const { room: b, box: ib } = await joinRoom(a.roomId, 'Bob');
    const { room: c, box: ic } = await joinRoom(a.roomId, 'Carol');
    await ia.next<LobbyMessage>('lobby', (m) => m.players.length === 3);
    a.send('start', {}); // coop/001 par défaut
    expect(await ic.next<LevelMessage>('level')).toEqual({
      levelId: 'coop/001',
      playerCount: 3,
      yourIndex: 2,
      names: ['Alice', 'Bob', 'Carol'],
    });

    // Coupure de C sans reconnexion automatique : on se reconnectera à la main plus tard.
    c.reconnection.enabled = false;
    const token = c.reconnectionToken;
    void c.leave(false);
    await ia.next<StateMessage>('state', (m) => m.state.players[2]!.alive === false);

    // A et B (seuls connectés) votent : redémarrage à deux, sans C.
    a.send('restartVote', {});
    b.send('restartVote', {});
    expect(await ia.next<LevelMessage>('level', (m) => m.playerCount === 2)).toEqual({
      levelId: 'coop/001',
      playerCount: 2,
      yourIndex: 0,
      names: ['Alice', 'Bob'],
    });
    await ib.next<LevelMessage>('level', (m) => m.playerCount === 2);

    const c2 = await colyseus.sdk.reconnect(token);
    const ic2 = inbox(c2);
    expect(await ic2.next<LevelMessage>('level')).toEqual({
      levelId: 'coop/001',
      playerCount: 2,
      yourIndex: -1,
      names: ['Alice', 'Bob'],
    });
    const s = await ic2.next<StateMessage>('state');
    expect(s.state.players).toHaveLength(2);
  });

  it('4 joueurs : C et D reviennent en spectateurs, les votes de A et B suffisent', async () => {
    const { room: a, box: ia } = await createRoom({ size: 4, name: 'Alice', unlockedMain: 0 });
    await ia.next('lobby');
    const { room: b, box: ib } = await joinRoom(a.roomId, 'Bob');
    const { room: c, box: ic } = await joinRoom(a.roomId, 'Carol');
    const { room: d, box: id } = await joinRoom(a.roomId, 'Dan');
    await ia.next<LobbyMessage>('lobby', (m) => m.players.length === 4);
    a.send('start', {}); // coop/001 : 4 départs
    await ic.next<LevelMessage>('level');
    await id.next<LevelMessage>('level');
    c.reconnection.enabled = false;
    d.reconnection.enabled = false;
    const tokenC = c.reconnectionToken;
    const tokenD = d.reconnectionToken;
    void c.leave(false);
    void d.leave(false);
    await ia.next<StateMessage>('state', (m) => !m.state.players[2]!.alive && !m.state.players[3]!.alive);

    // 2 connectés sur 4 : il faut 2 votes, A et B redémarrent à deux.
    a.send('restartVote', {});
    b.send('restartVote', {});
    await ia.next<LevelMessage>('level', (m) => m.playerCount === 2);
    await ib.next<LevelMessage>('level', (m) => m.playerCount === 2);
    await ia.next<VotesMessage>('votes', (m) => m.count === 2); // purge les votes de la première manche

    const c2 = await colyseus.sdk.reconnect(tokenC);
    const ic2 = inbox(c2);
    const d2 = await colyseus.sdk.reconnect(tokenD);
    const id2 = inbox(d2);
    await ic2.next<LevelMessage>('level', (m) => m.yourIndex === -1);
    await id2.next<LevelMessage>('level', (m) => m.yourIndex === -1);

    // Le vote d'un spectateur est ignoré ; le seuil ne compte que A et B (2 sur 2, pas 3 sur 4).
    c2.send('restartVote', {});
    a.send('restartVote', {});
    expect(await ia.next<VotesMessage>('votes', (m) => m.count === 1)).toEqual({ count: 1, needed: 2 });
    b.send('restartVote', {});
    await ia.next<LevelMessage>('level');
    const s = await ia.next<StateMessage>('state', (m) => m.state.tick === 1);
    expect(s.state.tick).toBe(1);
  });
});
