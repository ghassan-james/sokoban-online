import { describe, expect, it, vi } from 'vitest';
import { AVATAR_PRESETS, type AvatarConfig, type LobbyMessage } from '@sokoban/core';
import { gamePlayerAvatars, gamePlayerNames, lobbyOrder, RoomLink, type RoomLike } from '../src/session/RoomLink';

type LeaveCb = (code: number, reason?: string) => void;

function fakeRoom() {
  const handlers = new Map<string, (payload: unknown) => void>();
  const leaves: LeaveCb[] = [];
  const drops: LeaveCb[] = [];
  const reconnects: (() => void)[] = [];
  const onLeave = Object.assign((cb: LeaveCb) => void leaves.push(cb), {
    remove: (cb: LeaveCb) => void leaves.splice(leaves.indexOf(cb), 1),
  });
  const room: RoomLike = {
    roomId: 'ABC2D',
    send: vi.fn(),
    onMessage: (type: string, cb: (payload: unknown) => void) => {
      handlers.set(type, cb);
      return () => handlers.delete(type);
    },
    leave: vi.fn(async () => 4000),
    onLeave,
    onDrop: Object.assign((cb: LeaveCb) => void drops.push(cb), { remove: () => {} }),
    onReconnect: Object.assign((cb: () => void) => void reconnects.push(cb), { remove: () => {} }),
  };
  return {
    room,
    emit: (type: string, payload: unknown) => handlers.get(type)?.(payload),
    drop: (code: number) => [...leaves].forEach((cb) => cb(code)),
    registered: () => [...handlers.keys()],
    blip: () => {
      drops.forEach((cb) => cb(1006));
      reconnects.forEach((cb) => cb());
    },
  };
}

const AV_ALICE: AvatarConfig = { skin: 5, hair: 5, hairColor: 5, outfit: 2, outfitColor: 5, accessory: 4 };
const AV_DAN: AvatarConfig = { skin: 0, hair: 1, hairColor: 2, outfit: 1, outfitColor: 4, accessory: 0 };

const LOBBY: LobbyMessage = {
  code: 'ABC2D',
  size: 4,
  hostIndex: 0,
  players: [
    { index: 0, name: 'Alice', connected: true, avatar: AV_ALICE },
    { index: 2, name: 'Carol', connected: false, avatar: AV_DAN },
    { index: 3, name: 'Dan', connected: true, avatar: AV_DAN },
  ],
  levelId: 'coop/001',
  timeLimitSec: 600,
  yourIndex: 3,
};

describe('RoomLink', () => {
  it("écoute tous les messages du serveur dès sa création et garde le dernier 'lobby'", () => {
    const f = fakeRoom();
    const link = new RoomLink(f.room);
    expect(f.registered().sort()).toEqual(['error', 'level', 'lobby', 'notEnoughPlayers', 'state', 'tick', 'votes']);
    f.emit('lobby', LOBBY);
    expect(link.lobby).toEqual(LOBBY);
    expect(link.code).toBe('ABC2D');
    expect(link.phase).toBe('lobby');
    const level = { levelId: 'coop/001', playerCount: 2, yourIndex: 1, names: ['Alice', 'Dan'] };
    f.emit('level', level);
    expect(link.phase).toBe('playing');
    expect(link.level).toEqual(level);
    f.emit('lobby', LOBBY);
    expect(link.phase).toBe('lobby');
  });

  it('redistribue les messages aux abonnés, qui peuvent se désabonner', () => {
    const f = fakeRoom();
    const link = new RoomLink(f.room);
    const cb = vi.fn();
    const off = link.onMessage('votes', cb);
    f.emit('votes', { count: 1, needed: 2 });
    expect(cb).toHaveBeenCalledWith({ count: 1, needed: 2 });
    off();
    f.emit('votes', { count: 2, needed: 2 });
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('signale la fin de la salle, sauf quand on la quitte soi-même', async () => {
    const f = fakeRoom();
    const link = new RoomLink(f.room);
    const lost = vi.fn();
    link.onClosed(lost);
    f.drop(1006);
    expect(lost).toHaveBeenCalledWith(1006);
    expect(link.closed).toBe(true);

    const g = fakeRoom();
    const link2 = new RoomLink(g.room);
    const lost2 = vi.fn();
    link2.onClosed(lost2);
    await link2.leave();
    g.drop(4000);
    expect(lost2).not.toHaveBeenCalled();
    expect(g.room.leave).toHaveBeenCalled();
  });

  it('signale coupure puis reconnexion', () => {
    const f = fakeRoom();
    const link = new RoomLink(f.room);
    const seen: boolean[] = [];
    link.onConnection((up) => seen.push(up));
    f.blip();
    expect(seen).toEqual([false, true]);
  });

  it("n'envoie plus rien une fois fermée", () => {
    const f = fakeRoom();
    const link = new RoomLink(f.room);
    link.send('start', {});
    f.drop(1006);
    link.send('start', {});
    expect(f.room.send).toHaveBeenCalledTimes(1);
  });
});

describe('ordre des joueurs', () => {
  it('lobbyOrder : joueurs connectés par emplacement croissant (ordre de la partie)', () => {
    expect(lobbyOrder(LOBBY).map((p) => p.name)).toEqual(['Alice', 'Dan']);
  });

  it('gamePlayerNames : noms envoyés par le serveur, sinon déduits de la salle', () => {
    expect(gamePlayerNames({ levelId: 'coop/001', playerCount: 2, yourIndex: 0, names: ['X', 'Y'] }, LOBBY)).toEqual([
      'X',
      'Y',
    ]);
    expect(gamePlayerNames({ levelId: 'coop/001', playerCount: 2, yourIndex: 0 }, LOBBY)).toEqual(['Alice', 'Dan']);
    expect(gamePlayerNames({ levelId: 'coop/001', playerCount: 3, yourIndex: 0 }, null)).toEqual([
      'Joueur 1',
      'Joueur 2',
      'Joueur 3',
    ]);
  });

  it('gamePlayerAvatars : avatars du serveur, sinon de la salle, sinon tout faits ; toujours validés', () => {
    const level = { playerCount: 2 };
    expect(gamePlayerAvatars({ ...level, avatars: [AV_DAN, AV_ALICE] }, LOBBY)).toEqual([AV_DAN, AV_ALICE]);
    expect(gamePlayerAvatars(level, LOBBY)).toEqual([AV_ALICE, AV_DAN]);
    expect(gamePlayerAvatars({ playerCount: 3 }, null)).toEqual([0, 1, 2].map((i) => AVATAR_PRESETS[i]!.avatar));
    expect(gamePlayerAvatars({ ...level, avatars: [{ skin: 42 }, 'x'] }, null)).toEqual([
      AVATAR_PRESETS[0]!.avatar,
      AVATAR_PRESETS[1]!.avatar,
    ]);
  });
});
