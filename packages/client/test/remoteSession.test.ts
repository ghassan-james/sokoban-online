import { describe, expect, it, vi } from 'vitest';
import { createState, parseLevel } from '@sokoban/core';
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
    expect(s.state).toBe(next);
    expect(cb).toHaveBeenCalledWith(next, msg.events);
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

  it('update() ne fait avancer aucun tick local', () => {
    const { room } = fakeRoom();
    const s = new RemoteSession(room, LEVEL, 0, 2);
    const before = s.state;
    s.setIntent('right');
    s.update(1000);
    expect(s.state).toBe(before);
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
