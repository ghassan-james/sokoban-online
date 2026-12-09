import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { boot, type ColyseusTestServer } from '@colyseus/testing';
import type { Room as SDKRoom } from '@colyseus/sdk';
import {
  applyTick,
  AVATAR_PRESETS,
  ERRORS,
  parseLevel,
  ROOM_CODE_ALPHABET,
  type AvatarConfig,
  type CreateOptions,
  type Dir,
  type GameState,
  type LevelMessage,
  type LobbyMessage,
  type StateMessage,
  type TickMessage,
  type VotesMessage,
} from '@sokoban/core';
import { createGameServer } from '../src/app';
import { CoopRoom, cleanName, pickGameSlots, progressAfterGame } from '../src/CoopRoom';
import { getLevels } from '../src/levels';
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
  /** Dernier état connu, comme un client : un 'tick' redonne un 'state' complet. */
  let last: GameState | null = null;
  room.onMessage('*', (type: string | number, msg: unknown) => {
    log.push({ type: String(type), msg });
    if (type === 'state') last = (msg as StateMessage).state;
    if (type === 'level') last = null;
    if (type === 'tick' && last) {
      const t = msg as TickMessage;
      last = applyTick(last, t);
      log.push({ type: 'state', msg: { state: last, events: [], acks: t.acks } satisfies StateMessage });
    }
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


const MOVE_DIRS: Record<string, Dir> = { U: 'up', D: 'down', L: 'left', R: 'right' };

/**
 * Joue une solution en ligne (même notation que packages/core/test/levelsFiles.test.ts :
 * une lettre par joueur, `.` = immobile). Avant chaque coup on attend que les joueurs
 * concernés soient prêts, puis on renvoie l'appui à ceux qui n'ont pas encore bougé.
 */
async function playOnline(rooms: SDKRoom[], box: Inbox, moves: string[]): Promise<GameState> {
  let state = (await box.next<StateMessage>('state')).state;
  const seqs = rooms.map(() => 0);
  for (const [i, move] of moves.entries()) {
    const dirs = [...move].map((c) => (c === '.' ? null : MOVE_DIRS[c]!));
    const pending = new Set(dirs.flatMap((d, p) => (d ? [p] : [])));
    for (let tries = 0; pending.size > 0; tries++) {
      if (tries >= 5) throw new Error(`coup ${i} (${move}) : personne n'a bougé`);
      while ([...pending].some((p) => state.players[p]!.cooldown > 1)) state = (await box.next<StateMessage>('state')).state;
      for (const p of pending) {
        rooms[p]!.send('intent', { dir: dirs[p], seq: ++seqs[p]! });
        rooms[p]!.send('intent', { dir: null, seq: ++seqs[p]! });
      }
      for (let k = 0; k < 4 && pending.size > 0 && state.status === 'playing'; k++) {
        const m = await box.next<StateMessage>('state');
        state = m.state;
        for (const e of m.events) if (e.type === 'moved') pending.delete(e.player);
      }
    }
  }
  return state;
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
    expect(lobby.players).toEqual([{ index: 0, name: 'Alice', connected: true, avatar: AVATAR_PRESETS[0]!.avatar }]);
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
    a.send('intent', { dir: 'diagonal', seq: 1 });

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
    const avatars = [AVATAR_PRESETS[0]!.avatar, AVATAR_PRESETS[1]!.avatar];
    expect(la).toEqual({ levelId: 'coop/001', playerCount: 2, yourIndex: 0, names: ['Alice', 'Bob'], avatars, powers: [] });
    expect(lb).toEqual({ levelId: 'coop/001', playerCount: 2, yourIndex: 1, names: ['Alice', 'Bob'], avatars, powers: [] });

    const s1 = await ia.next<StateMessage>('state');
    const s2 = await ia.next<StateMessage>('state');
    expect(s2.state.tick).toBeGreaterThan(s1.state.tick);
    expect(s1.state.players).toHaveLength(2);
    await ib.next<StateMessage>('state');

    await expect(colyseus.sdk.joinById(a.roomId, { name: 'Carol' })).rejects.toThrow(/locked/);
    void b;
  });

  it("personne ne bouge : 'tick' court au lieu de 'state' ; un pas renvoie un 'state' complet", async () => {
    const { room: a, box: ia } = await createRoom();
    await ia.next('lobby');
    const { box: ib } = await joinRoom(a.roomId, 'Bob');
    await ia.next<LobbyMessage>('lobby', (m) => m.players.length === 2);
    a.send('chooseLevel', { levelId: 'coop/001' });
    await ia.next<LobbyMessage>('lobby', (m) => m.levelId === 'coop/001');
    a.send('start', {});
    await ia.next('level');
    const first = await ia.next<StateMessage>('state'); // premier tick : état complet
    const t = await ia.next<TickMessage>('tick');
    expect(Object.keys(t).sort()).toEqual(['acks', 'tick', 'ticksLeft']);
    expect(t.tick).toBeGreaterThan(first.state.tick);
    // Le client reconstruit exactement l'état du serveur.
    expect(applyTick(first.state, t).players).toEqual(first.state.players);
    a.send('intent', { dir: 'left', seq: 1 });
    const moved = await ia.next<StateMessage>('state', (m) => m.acks[0] === 1 && m.events.length > 0);
    expect(moved.events.some((e) => 'player' in e && e.player === 0)).toBe(true);
    await ib.next('state');
  });

  it('temps de la partie : défaut 600 s, choix valide, valeur invalide → 600, null → sans limite', async () => {
    const startWith = async (extra: Partial<CreateOptions>) => {
      const { room: a, box: ia } = await createRoom({ ...hostOptions, ...extra });
      const lobby = await ia.next<LobbyMessage>('lobby');
      const { room: b } = await joinRoom(a.roomId, 'Bob');
      await ia.next<LobbyMessage>('lobby', (m) => m.players.length === 2);
      a.send('chooseLevel', { levelId: 'coop/001' });
      await ia.next<LobbyMessage>('lobby', (m) => m.levelId === 'coop/001');
      a.send('start', {});
      await ia.next<LevelMessage>('level');
      const st = await ia.next<StateMessage>('state');
      void b;
      return { lobby, st };
    };
    const def = await startWith({});
    expect(def.lobby.timeLimitSec).toBe(600);
    expect(def.st.state.ticksLeft).toBeGreaterThan(11_900);
    const three = await startWith({ timeLimitSec: 180 });
    expect(three.lobby.timeLimitSec).toBe(180);
    expect(three.st.state.ticksLeft).toBeLessThanOrEqual(3600);
    expect(three.st.state.ticksLeft).toBeGreaterThan(3500);
    const bad = await startWith({ timeLimitSec: 999 });
    expect(bad.lobby.timeLimitSec).toBe(600);
    const none = await startWith({ timeLimitSec: null });
    expect(none.lobby.timeLimitSec).toBeNull();
    expect(none.st.state.ticksLeft).toBeNull();
    expect(none.st.state.status).toBe('playing');
  });

  it('avatars : validés à l’entrée, renvoyés à tous dans lobby et level', async () => {
    const mine: AvatarConfig = { skin: 5, hair: 4, hairColor: 7, outfit: 2, outfitColor: 6, accessory: 4 };
    const { room: a, box: ia } = await createRoom({ ...hostOptions, avatar: mine });
    await ia.next<LobbyMessage>('lobby');
    // Avatar en partie invalide : les champs faux prennent ceux du personnage de l'emplacement 1.
    const bob = await colyseus.sdk.joinById(a.roomId, { name: 'Bob', avatar: { skin: 2, hair: 99, outfit: 'x', extra: 1 } } as never);
    const ib = inbox(bob);
    const fallback = AVATAR_PRESETS[1]!.avatar;
    const expectedBob = { ...fallback, skin: 2 };
    const lobby = await ib.next<LobbyMessage>('lobby');
    expect(lobby.players.map((p) => p.avatar)).toEqual([mine, expectedBob]);
    expect((await ia.next<LobbyMessage>('lobby', (m) => m.players.length === 2)).players[1]!.avatar).toEqual(expectedBob);
    a.send('chooseLevel', { levelId: 'coop/001' });
    await ia.next<LobbyMessage>('lobby', (m) => m.levelId === 'coop/001');
    a.send('start', {});
    expect((await ia.next<LevelMessage>('level')).avatars).toEqual([mine, expectedBob]);
    expect((await ib.next<LevelMessage>('level')).avatars).toEqual([mine, expectedBob]);
  });

  it('avatar qui n’est pas un objet → personnage tout fait de l’emplacement', async () => {
    const { room: a, box: ia } = await createRoom({ ...hostOptions, avatar: 'chat' as never });
    expect((await ia.next<LobbyMessage>('lobby')).players[0]!.avatar).toEqual(AVATAR_PRESETS[0]!.avatar);
    void a;
  });

  it('applique les intentions (collantes) du joueur', async () => {
    const { a, ia } = await startedCoop();
    const before = await ia.next<StateMessage>('state');
    const x0 = before.state.players[0]!.x;
    // Une pression brève : la direction est gardée jusqu'au prochain tick utile.
    a.send('intent', { dir: 'right', seq: 1 });
    a.send('intent', { dir: null, seq: 2 });
    const moved = await ia.next<StateMessage>('state', (m) => m.state.players[0]!.x !== x0);
    expect(moved.state.players[0]!.x).toBe(x0 + 1);
    expect(moved.events).toContainEqual({ type: 'moved', player: 0 });
  });

  it('accepte les intentions diagonales', async () => {
    const { a, ia } = await startedCoop();
    // Depuis (1,1) sur coop/001, la diagonale bas-droite vise un mur : refusée, mais le
    // joueur se tourne, preuve que l'intention a été acceptée par la salle.
    a.send('intent', { dir: 'downRight', seq: 1 });
    const turned = await ia.next<StateMessage>('state', (m) => m.state.players[0]!.facing === 'downRight');
    expect(turned.state.players[0]!.facing).toBe('downRight');
  });

  it('les intentions portent un seq et les acks le renvoient', async () => {
    const { a, ia } = await startedCoop();
    const first = await ia.next<StateMessage>('state');
    expect(first.acks).toEqual([0, 0]);
    a.send('intent', { dir: null, seq: 1 });
    const acked = await ia.next<StateMessage>('state', (m) => m.acks[0] === 1);
    expect(acked.acks).toEqual([1, 0]);
  });

  it('un seq périmé ou invalide est ignoré', async () => {
    const { a, ia } = await startedCoop();
    await ia.next<StateMessage>('state');
    a.send('intent', { dir: null, seq: 5 });
    await ia.next<StateMessage>('state', (m) => m.acks[0] === 5);
    a.send('intent', { dir: 'right', seq: 5 }); // même seq : ignoré
    a.send('intent', { dir: 'right', seq: 3 }); // plus ancien : ignoré
    a.send('intent', { dir: 'right', seq: 6.5 }); // non entier : ignoré
    a.send('intent', { dir: 'right' }); // sans seq : ignoré
    const x0 = (await ia.next<StateMessage>('state')).state.players[0]!.x;
    for (let i = 0; i < 6; i++) {
      const m = await ia.next<StateMessage>('state');
      expect(m.acks[0]).toBe(5);
      expect(m.state.players[0]!.x).toBe(x0);
    }
  });

  it("une intention non nulle est acquittée une fois consommée, pas avant (recharge)", async () => {
    const { a, ia } = await startedCoop();
    await ia.next<StateMessage>('state');
    a.send('intent', { dir: 'right', seq: 1 });
    a.send('intent', { dir: null, seq: 2 });
    const first = await ia.next<StateMessage>('state', (m) => m.events.some((e) => e.type === 'moved'));
    expect(first.acks[0]).toBeGreaterThanOrEqual(1);
    const x1 = first.state.players[0]!.x;
    expect(first.state.players[0]!.cooldown).toBeGreaterThan(1);
    // Appui pendant la recharge : retenu, donc non acquitté (reste à seq - 1) jusqu'au tick qui le consomme.
    a.send('intent', { dir: 'right', seq: 3 });
    let held = 0;
    for (;;) {
      const m = await ia.next<StateMessage>('state');
      if (m.state.players[0]!.x === x1) {
        expect(m.acks[0]).toBeLessThanOrEqual(2);
        if (m.acks[0] === 2) held++;
        continue;
      }
      expect(m.state.players[0]!.x).toBe(x1 + 1);
      expect(m.acks[0]).toBe(3);
      break;
    }
    expect(held).toBeGreaterThan(0);
  });

  it('les acks repartent à 0 au redémarrage du niveau', async () => {
    const { a, b, ia } = await startedCoop();
    a.send('intent', { dir: null, seq: 1 });
    await ia.next<StateMessage>('state', (m) => m.acks[0] === 1);
    a.send('restartVote', {});
    b.send('restartVote', {});
    await ia.next<LevelMessage>('level');
    const restarted = await ia.next<StateMessage>('state', (m) => m.state.tick === 1);
    expect(restarted.acks).toEqual([0, 0]);
    // Le compteur repart aussi : seq 1 est de nouveau accepté.
    a.send('intent', { dir: null, seq: 1 });
    await ia.next<StateMessage>('state', (m) => m.acks[0] === 1);
  });

  it("pouvoirs : ceux débloqués par l'hôte, dans 'level' et dans l'état", async () => {
    const startWith = async (unlockedMain: number) => {
      const { room: a, box: ia } = await createRoom({ ...hostOptions, unlockedMain });
      await ia.next<LobbyMessage>('lobby');
      const { room: b } = await joinRoom(a.roomId, 'Bob');
      await ia.next<LobbyMessage>('lobby', (m) => m.players.length === 2);
      a.send('start', {});
      const level = await ia.next<LevelMessage>('level');
      const st = await ia.next<StateMessage>('state');
      void b;
      return { level, st };
    };
    const none = await startWith(3);
    expect(none.level.powers).toEqual([]);
    expect(none.st.state.powers).toEqual([]);
    const two = await startWith(61);
    expect(two.level.powers).toEqual(['aimant', 'double']);
    expect(two.st.state.powers).toEqual(['aimant', 'double']);
  });

  it("un pouvoir s'utilise une seule fois, au tick où le joueur peut agir, puis est acquitté", async () => {
    const id = 'coop/zz-pouvoir';
    const grid = ['########', '# @$ .2#', '########'];
    getLevels().set(id, parseLevel(id, ['name: t', 'world: classique', 'powers: aimant=2', '---', ...grid].join('\n')));
    try {
      const { room: a, box: ia } = await createRoom({ ...hostOptions, unlockedMain: 140 });
      await ia.next<LobbyMessage>('lobby');
      const { room: b } = await joinRoom(a.roomId, 'Bob');
      await ia.next<LobbyMessage>('lobby', (m) => m.players.length === 2);
      a.send('chooseLevel', { levelId: id });
      await ia.next<LobbyMessage>('lobby', (m) => m.levelId === id);
      a.send('start', {});
      await ia.next<LevelMessage>('level');
      // Se tourner vers la caisse (elle est juste à droite) : pas de déplacement.
      a.send('intent', { dir: 'right', seq: 1 });
      a.send('intent', { dir: null, seq: 2 });
      const turned = await ia.next<StateMessage>('state', (m) => m.state.players[0]!.facing === 'right');
      expect(turned.state.players[0]!.cooldown).toBeGreaterThan(1);
      // Demandé pendant la recharge : retenu (non acquitté) puis utilisé dès que possible.
      a.send('intent', { dir: null, power: 'aimant', seq: 3 });
      let used: StateMessage | null = null;
      for (let i = 0; i < 8 && !used; i++) {
        const m = await ia.next<StateMessage>('state');
        if (m.events.some((e) => e.type === 'powerUsed')) used = m;
        else expect(m.acks[0]).toBeLessThanOrEqual(2);
      }
      expect(used!.events).toContainEqual({ type: 'powerUsed', player: 0, power: 'aimant' });
      expect(used!.acks[0]).toBe(3);
      expect(used!.state.players[0]).toMatchObject({ x: 1, y: 1 });
      expect(used!.state.boxes[0]).toMatchObject({ x: 2, y: 1 });
      expect(used!.state.players[0]!.charges.aimant).toBe(1);
      // Pas collant : rien ne se reproduit ensuite.
      for (let i = 0; i < 6; i++) {
        const m = await ia.next<StateMessage>('state');
        expect(m.events.some((e) => e.type === 'powerUsed' || e.type === 'blocked')).toBe(false);
        expect(m.state.players[0]!.charges.aimant).toBe(1);
      }
      // Pouvoir inconnu : tout le message est ignoré.
      a.send('intent', { dir: 'left', power: 'laser', seq: 4 });
      for (let i = 0; i < 4; i++) expect((await ia.next<StateMessage>('state')).acks[0]).toBe(3);
      void b;
    } finally {
      getLevels().delete(id);
    }
  });

  it('mort dans la lave sans assez de vivants → notEnoughPlayers puis redémarrage, tout le monde vivant', async () => {
    CoopRoom.restartDelayMs = 200;
    const id = 'coop/zz-lave';
    // Caisse lourde (2 joueurs) : un mort suffit à rendre le niveau impossible.
    const grid = ['#########', '#~@  A.2#', '#########'];
    getLevels().set(id, parseLevel(id, ['name: t', 'world: classique', '---', ...grid].join('\n')));
    try {
      const { room: a, box: ia } = await createRoom();
      await ia.next<LobbyMessage>('lobby');
      const { room: b } = await joinRoom(a.roomId, 'Bob');
      await ia.next<LobbyMessage>('lobby', (m) => m.players.length === 2);
      a.send('chooseLevel', { levelId: id });
      await ia.next<LobbyMessage>('lobby', (m) => m.levelId === id);
      a.send('start', {});
      await ia.next<LevelMessage>('level');
      a.send('intent', { dir: 'left', seq: 1 });
      a.send('intent', { dir: null, seq: 2 });
      const died = await ia.next<StateMessage>('state', (m) => m.events.some((e) => e.type === 'died'));
      expect(died.events).toContainEqual({ type: 'died', player: 0, cause: 'lava' });
      expect(died.events).toContainEqual({ type: 'lost', reason: 'notEnoughPlayers' });
      await ia.next('notEnoughPlayers');
      expect((await ia.next<LevelMessage>('level')).levelId).toBe(id);
      const s = await ia.next<StateMessage>('state', (m) => m.state.tick === 1);
      expect(s.state.players.every((p) => p.alive)).toBe(true);
      void b;
    } finally {
      getLevels().delete(id);
    }
  });

  it("une direction inconnue ('nord') est ignorée", async () => {
    const { a, ia } = await startedCoop();
    await ia.next<StateMessage>('state');
    a.send('intent', { dir: 'nord', seq: 1 });
    for (let i = 0; i < 4; i++) expect((await ia.next<StateMessage>('state')).acks[0]).toBe(0);
  });

  it('J2 se déconnecte pendant coop/001 → fantôme puis notEnoughPlayers', async () => {
    const { b, ia } = await startedCoop();
    await ia.next<StateMessage>('state');
    await b.leave();
    const ghost = await ia.next<StateMessage>('state', (m) => m.state.players[1]!.alive === false);
    expect(ghost.state.players[0]!.alive).toBe(true);
    // Parti : aucun cœur ne le ramènera.
    expect(ghost.state.players[1]!.gone).toBe(true);
    await ia.next('notEnoughPlayers');
  });

  it('coupure en partie : le joueur reste immobile et vivant, puis reprend sa place sans redémarrage', async () => {
    const { b, ia, ib } = await startedCoop();
    // Reconnexion automatique du SDK immédiate (par défaut : 5 s de présence minimale).
    b.reconnection.minUptime = 0;
    b.reconnection.minDelay = 10;
    b.reconnection.delay = 10;
    const reconnected = new Promise<void>((resolve) => b.onReconnect.once(resolve));
    await ia.next<StateMessage>('state');
    void b.leave(false); // ne se résout pas : la salle se reconnecte ; fermeture sans consentement → onDrop + allowReconnection
    const during = await ia.next<StateMessage>('state', (m) => m.state.tick >= 3);
    expect(during.state.players[1]!.alive).toBe(true);
    expect(during.state.players[1]!.gone).toBeUndefined();
    await reconnected;
    // Le revenu reçoit sa place dans la partie en cours, puis un état complet ; ses entrées repartent de 1.
    const lb = await ib.next<LevelMessage>('level', () => true, 5000);
    expect(lb.yourIndex).toBe(1);
    const s = await ib.next<StateMessage>('state', (m) => m.state.tick > during.state.tick, 5000);
    expect(s.state.players.every((p) => p.alive)).toBe(true);
    b.send('intent', { dir: 'right', seq: 1 });
    await ib.next<StateMessage>('state', (m) => m.acks[1] === 1, 5000);
  });

  it('coupure en salle d’attente : la place est gardée, le joueur revient', async () => {
    const { room: a, box: ia } = await createRoom();
    await ia.next('lobby');
    const { room: b } = await joinRoom(a.roomId, 'Bob');
    await ia.next<LobbyMessage>('lobby', (m) => m.players.length === 2);
    b.reconnection.enabled = false;
    const token = b.reconnectionToken;
    void b.leave(false);
    const absent = await ia.next<LobbyMessage>('lobby', (m) => m.players.some((p) => !p.connected));
    expect(absent.players).toHaveLength(2);
    const b2 = await colyseus.sdk.reconnect(token);
    const ib2 = inbox(b2);
    const back = await ia.next<LobbyMessage>('lobby', (m) => m.players.every((p) => p.connected));
    expect(back.players.map((p) => p.name)).toContain('Bob');
    expect((await ib2.next<LobbyMessage>('lobby')).players).toHaveLength(2);
  });

  it('coupure plus longue que le délai : la place est libérée', async () => {
    CoopRoom.reconnectionSeconds = 0.3;
    try {
      const { room: a, box: ia } = await createRoom();
      await ia.next('lobby');
      const { room: b } = await joinRoom(a.roomId, 'Bob');
      await ia.next<LobbyMessage>('lobby', (m) => m.players.length === 2);
      b.reconnection.enabled = false;
      const token = b.reconnectionToken;
      void b.leave(false);
      await ia.next<LobbyMessage>('lobby', (m) => m.players.length === 1, 5000);
      await expect(colyseus.sdk.reconnect(token)).rejects.toBeTruthy();
    } finally {
      CoopRoom.reconnectionSeconds = 180;
    }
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

  it('victoire sur coop/001 → le lobby suivant présélectionne coop/002', async () => {
    const { a, b, ia, ib } = await startedCoop();
    const end = await playOnline([a, b], ia, ['RL', 'RL', 'D.', '.L', 'DD', 'DD']);
    expect(end.status).toBe('won');
    // Lobbys d'avant-partie encore en boîte : on attend celui d'après la victoire (sinon délai dépassé).
    await ia.next<LobbyMessage>('lobby', (m) => m.levelId === 'coop/002');
    await ib.next<LobbyMessage>('lobby', (m) => m.levelId === 'coop/002');
    // « Niveau suivant » = simple 'start' de l'hôte.
    a.send('start', {});
    expect((await ib.next<LevelMessage>('level')).levelId).toBe('coop/002');
  });

  it('victoire sur main/001 → main/002 débloqué pour la salle (malgré unlockedMain: 1)', async () => {
    const { room: a, box: ia } = await createRoom({ size: 2, name: 'Alice', unlockedMain: 1 });
    await ia.next('lobby');
    const { room: b, box: ib } = await joinRoom(a.roomId, 'Bob');
    await ia.next<LobbyMessage>('lobby', (m) => m.players.length === 2);
    a.send('chooseLevel', { levelId: 'main/002' });
    expect(await ia.next<{ message: string }>('error')).toEqual({ message: ERRORS.levelLocked });
    a.send('chooseLevel', { levelId: 'main/001' });
    await ia.next<LobbyMessage>('lobby', (m) => m.levelId === 'main/001');
    a.send('start', {});
    await ia.next<LevelMessage>('level');
    await ib.next<LevelMessage>('level');
    const end = await playOnline([a, b], ia, ['DR', 'U.', 'L.', 'L.', 'R.', 'U.', 'U.']);
    expect(end.status).toBe('won');
    expect((await ia.next<LobbyMessage>('lobby')).levelId).toBe('main/002');

    // On s'en éloigne puis on y revient : accepté, sans « Niveau non débloqué ».
    a.send('chooseLevel', { levelId: 'coop/001' });
    await ia.next<LobbyMessage>('lobby', (m) => m.levelId === 'coop/001');
    a.send('chooseLevel', { levelId: 'main/002' });
    await ia.next<LobbyMessage>('lobby', (m) => m.levelId === 'main/002');
    expect(ia.has('error')).toBe(false);
    // Pas plus loin que le suivant.
    a.send('chooseLevel', { levelId: 'main/003' });
    expect(await ia.next<{ message: string }>('error')).toEqual({ message: ERRORS.levelLocked });
  });
});

describe('progressAfterGame', () => {
  const ids = ['main/001', 'main/002', 'main/003', 'coop/001', 'coop/002', 'coop/003'];

  it('victoire sur main/NNN : débloque et présélectionne main/NNN+1', () => {
    expect(progressAfterGame({ levelId: 'main/001', unlockedMain: 1 }, 'won', ids, 3)).toEqual({
      levelId: 'main/002',
      unlockedMain: 2,
    });
    expect(progressAfterGame({ levelId: 'main/002', unlockedMain: 0 }, 'won', ids, 3)).toEqual({
      levelId: 'main/003',
      unlockedMain: 3,
    });
  });

  it('victoire sur le dernier niveau de sa liste : même niveau, plafond respecté', () => {
    expect(progressAfterGame({ levelId: 'main/003', unlockedMain: 3 }, 'won', ids, 3)).toEqual({
      levelId: 'main/003',
      unlockedMain: 3,
    });
    expect(progressAfterGame({ levelId: 'coop/003', unlockedMain: 2 }, 'won', ids, 3)).toEqual({
      levelId: 'coop/003',
      unlockedMain: 2,
    });
  });

  it('victoire coop : niveau coop suivant, progression principale inchangée', () => {
    expect(progressAfterGame({ levelId: 'coop/001', unlockedMain: 2 }, 'won', ids, 3)).toEqual({
      levelId: 'coop/002',
      unlockedMain: 2,
    });
  });

  it('défaite : rien ne change (Recommencer rejoue le même niveau)', () => {
    expect(progressAfterGame({ levelId: 'main/001', unlockedMain: 1 }, 'lost', ids, 3)).toEqual({
      levelId: 'main/001',
      unlockedMain: 1,
    });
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
      avatars: [0, 1, 2].map((i) => AVATAR_PRESETS[i]!.avatar),
      powers: [],
    });

    // Coupure de C sans reconnexion automatique : on se reconnectera à la main plus tard.
    c.reconnection.enabled = false;
    const token = c.reconnectionToken;
    void c.leave(false);
    await ia.next<StateMessage>('state', (m) => m.state.tick >= 3);

    // A et B (seuls connectés) votent : redémarrage à deux, sans C.
    a.send('restartVote', {});
    b.send('restartVote', {});
    expect(await ia.next<LevelMessage>('level', (m) => m.playerCount === 2)).toEqual({
      levelId: 'coop/001',
      playerCount: 2,
      yourIndex: 0,
      names: ['Alice', 'Bob'],
      avatars: [0, 1].map((i) => AVATAR_PRESETS[i]!.avatar),
      powers: [],
    });
    await ib.next<LevelMessage>('level', (m) => m.playerCount === 2);

    const c2 = await colyseus.sdk.reconnect(token);
    const ic2 = inbox(c2);
    expect(await ic2.next<LevelMessage>('level')).toEqual({
      levelId: 'coop/001',
      playerCount: 2,
      yourIndex: -1,
      names: ['Alice', 'Bob'],
      avatars: [0, 1].map((i) => AVATAR_PRESETS[i]!.avatar),
      powers: [],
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
    await ia.next<StateMessage>('state', (m) => m.state.tick >= 3);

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

describe('cleanName', () => {
  it('retire retours à la ligne et caractères de contrôle, réduit les espaces', () => {
    expect(cleanName('Al\nice\r\n', 'X')).toBe('Al ice');
    expect(cleanName('  a \t\t  b\u0000c  ', 'X')).toBe('a b c');
    expect(cleanName('Bob Smith​', 'X')).toBe('Bob Smith');
  });
  it('retombe sur le défaut si rien ne reste ou si ce n’est pas du texte', () => {
    expect(cleanName(' \n\t ', 'Joueur 1')).toBe('Joueur 1');
    expect(cleanName(42, 'Joueur 1')).toBe('Joueur 1');
  });
});
