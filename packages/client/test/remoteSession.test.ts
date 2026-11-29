import { describe, expect, it, vi } from 'vitest';
import { createState, parseLevel } from '@sokoban/core';
import { step, TICK_MS } from '@sokoban/core';
import type { GameState, StateMessage } from '@sokoban/core';
import { RemoteSession, type MessageChannel } from '../src/session/RemoteSession';

const LEVEL = parseLevel('test/coop', ['name: Test', 'world: classique', '---', '#######', '#@ $.2#', '#######'].join('\n'));

/** Faux Room : `send` espionné, `onMessage` mémorise les rappels. */
function fakeRoom() {
  const handlers = new Map<string, Set<(payload: unknown) => void>>();
  const room = {
    send: vi.fn<(type: string, payload?: unknown) => void>(),
    onMessage(type: string, cb: (payload: unknown) => void): () => void {
      let set = handlers.get(type);
      if (!set) handlers.set(type, (set = new Set()));
      set.add(cb);
      return () => set.delete(cb);
    },
  } satisfies MessageChannel;
  const emit = (type: string, payload: unknown): void => {
    for (const cb of handlers.get(type) ?? []) cb(payload);
  };
  const count = (type: string): number => handlers.get(type)?.size ?? 0;
  return { room, emit, count };
}

function laterState(base: GameState): GameState {
  return { ...base, tick: 7, ticksLeft: base.ticksLeft - 7, players: base.players.map((p) => ({ ...p, x: p.x + 1 })) };
}

describe('RemoteSession', () => {
  it("part de l'état initial du niveau pour tous les joueurs", () => {
    const { room } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 1, 2);
    expect(s.localPlayer).toBe(1);
    expect(s.state).toEqual(createState(LEVEL, 2, 180));
  });

  it("un message 'state' met à jour l'état et appelle onChange", () => {
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2);
    const cb = vi.fn();
    s.onChange(cb);
    const next = laterState(s.state);
    const msg: StateMessage = { state: next, events: [{ type: 'moved', player: 0 }], acks: [0, 0] };
    emit('state', msg);
    // RTT initial 100 ms → 1 tick d'avance, sans intention locale : simple avance sans entrée.
    const expected = step(LEVEL, next, [null, null]).state;
    expect(s.state).toEqual(expected);
    expect(cb).toHaveBeenCalledWith(expected, msg.events);
  });

  it("spectateur : l'état serveur est montré tel quel (aucune prédiction)", () => {
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, -1, 2);
    const next = laterState(s.state);
    emit('state', { state: next, events: [], acks: [0, 0] });
    expect(s.state).toBe(next);
  });

  it("setIntent n'envoie 'intent' que quand la direction change", () => {
    const { room } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2);
    s.setIntent('up');
    s.setIntent('up');
    expect(room.send).toHaveBeenCalledTimes(1);
    expect(room.send).toHaveBeenCalledWith('intent', { dir: 'up', seq: 1 });
    s.setIntent(null);
    expect(room.send).toHaveBeenLastCalledWith('intent', { dir: null, seq: 2 });
    s.setIntent(null);
    expect(room.send).toHaveBeenCalledTimes(2);
  });

  it("les intentions envoyées portent des seq croissants", () => {
    const { room } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2);
    s.setIntent('left');
    s.setIntent('downRight');
    s.setIntent(null);
    const seqs = room.send.mock.calls.map((c) => (c[1] as { seq: number }).seq);
    expect(seqs).toEqual([1, 2, 3]);
  });

  it("restart() envoie 'restartVote'", () => {
    const { room } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2);
    s.restart();
    expect(room.send).toHaveBeenCalledWith('restartVote', {});
  });

  it("une intention envoyée modifie session.state avant toute réponse du serveur", () => {
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2, () => 0);
    emit('state', { state: createState(LEVEL, 2, 180), events: [], acks: [0, 0] });
    const cb = vi.fn();
    s.onChange(cb);
    expect(s.state.players[0]).toMatchObject({ x: 1, y: 1 });
    s.setIntent('right');
    expect(s.state.players[0]).toMatchObject({ x: 2, y: 1 });
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('update() avance la prédiction d’un tick toutes les TICK_MS (5 au plus par appel)', () => {
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2, () => 0);
    const t0 = s.state.tick;
    // Avant le premier état serveur : aucune prédiction.
    s.update(TICK_MS * 3);
    expect(s.state.tick).toBe(t0);
    emit('state', { state: createState(LEVEL, 2, 180), events: [], acks: [0, 0] });
    expect(s.state.tick).toBe(t0 + 1); // RTT initial 100 ms : 1 tick d'avance
    s.update(TICK_MS * 2.5);
    expect(s.state.tick).toBe(t0 + 3);
    s.update(TICK_MS / 2);
    expect(s.state.tick).toBe(t0 + 4);
    s.update(10_000);
    expect(s.state.tick).toBe(t0 + 9);
    // Le prochain état serveur ramène l'avance à l'estimation.
    emit('state', { state: createState(LEVEL, 2, 180), events: [], acks: [0, 0] });
    expect(s.state.tick).toBe(t0 + 1);
  });

  it("un nouvel état serveur recale la prédiction (le serveur l'emporte)", () => {
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2, () => 0);
    emit('state', { state: createState(LEVEL, 2, 180), events: [], acks: [0, 0] });
    s.setIntent('right');
    expect(s.state.players[0]).toMatchObject({ x: 2, y: 1 });
    // Le serveur refuse le pas (joueur bloqué) et l'accuse : la prédiction repart de sa position.
    const base = createState(LEVEL, 2, 180);
    const server: GameState = { ...base, tick: 1, players: base.players.map((p) => ({ ...p })) };
    // Le joueur 2 s'est placé en (2,1), devant la caisse (3,1) : impossible de le pousser.
    server.players[1] = { ...server.players[1]!, x: 2, y: 1 };
    emit('state', { state: server, events: [], acks: [1, 0] });
    expect(s.state.players[0]).toMatchObject({ x: 1, y: 1 });
  });

  it('les intentions accusées ne sont plus rejouées et mesurent le RTT', () => {
    let now = 0;
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2, () => now);
    s.setIntent('right'); // seq 1 à t=0
    s.setIntent(null); // seq 2 à t=0
    now = 300;
    // Le serveur a appliqué le pas (seq 1 et 2 accusés).
    const moved = step(LEVEL, createState(LEVEL, 2, 180), ['right', null]).state;
    emit('state', { state: moved, events: [], acks: [2, 0] });
    expect(s.pendingCount).toBe(0);
    // RTT : 0.8 * 100 + 0.2 * 300 = 140 ms.
    expect(s.rttMs).toBeCloseTo(140);
    // Pas rejoué une seconde fois : le joueur reste à (2,1).
    expect(s.state.players[0]).toMatchObject({ x: 2, y: 1 });
  });

  it("othersView interpole les autres joueurs avec 100 ms de retard", () => {
    let now = 0;
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2, () => now);
    const base = createState(LEVEL, 2, 180);
    const at = (x: number): GameState => ({
      ...base,
      players: base.players.map((p) => (p.id === 1 ? { ...p, x } : p)),
    });
    now = 1000;
    emit('state', { state: at(5), events: [], acks: [0, 0] });
    now = 1050;
    emit('state', { state: at(4), events: [], acks: [0, 0] });
    const p2 = base.players[1]!;
    expect(s.othersView(1100)).toEqual([{ id: 1, x: 5, y: p2.y }]);
    expect(s.othersView(1125)).toEqual([{ id: 1, x: 4.5, y: p2.y }]);
    expect(s.othersView(1150)).toEqual([{ id: 1, x: 4, y: p2.y }]);
    expect(s.othersView(5000)).toEqual([{ id: 1, x: 4, y: p2.y }]);
    expect(s.othersView(0)).toEqual([{ id: 1, x: 5, y: p2.y }]);
  });

  it('othersView en spectateur : tous les joueurs', () => {
    const { room } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, -1, 2, () => 0);
    expect(s.othersView(0).map((p) => p.id)).toEqual([0, 1]);
  });

  it("spectateur (-1) : aucune intention n'est envoyée", () => {
    const { room } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, -1, 2);
    expect(s.spectator).toBe(true);
    s.setIntent('left');
    expect(room.send).not.toHaveBeenCalled();
  });

  it('dispose() se désabonne de la salle et des écouteurs', () => {
    const { room, emit, count } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2);
    const cb = vi.fn();
    s.onChange(cb);
    s.dispose();
    expect(count('state')).toBe(0);
    emit('state', { state: laterState(s.state), events: [] });
    expect(cb).not.toHaveBeenCalled();
  });

  it("ignore un 'state' dont le nombre de joueurs ne correspond pas", () => {
    const { room, emit } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2);
    const before = s.state;
    emit('state', { state: createState(LEVEL, 1, 180), events: [] });
    expect(s.state).toBe(before);
  });
});
