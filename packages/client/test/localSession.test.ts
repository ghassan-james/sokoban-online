import { describe, expect, it, vi } from 'vitest';
import { parseLevel } from '@sokoban/core';
import { LocalSession } from '../src/session/LocalSession';

// Couloir : le joueur part à gauche, une caisse plus loin, l'objectif au bout.
const level = parseLevel(
  'test/couloir',
  ['name: Couloir', 'world: classique', '---', '#######', '#@  $.#', '#######'].join('\n'),
);

describe('LocalSession', () => {
  it('exécute un tick toutes les TICK_MS', () => {
    const s = new LocalSession(level, 180);
    s.update(250);
    expect(s.state.tick).toBe(2);
    s.update(50); // 300 ms au total
    expect(s.state.tick).toBe(3);
  });

  it('exécute au plus 5 ticks par update et jette le surplus', () => {
    const s = new LocalSession(level, 180);
    s.update(10_000);
    expect(s.state.tick).toBe(5);
    s.update(0);
    expect(s.state.tick).toBe(5);
  });

  it('garde une intention brève jusqu’au prochain tick (intention collante)', () => {
    const s = new LocalSession(level, 180);
    s.setIntent('right');
    s.setIntent(null);
    s.update(100);
    expect(s.state.players[0]!.x).toBe(2);
    expect(s.state.players[0]!.facing).toBe('right');
    // L'intention est consommée : sans touche maintenue, plus de déplacement.
    s.update(500);
    expect(s.state.players[0]!.x).toBe(2);
  });

  it('garde l’intention collante pendant le temps de recharge', () => {
    const s = new LocalSession(level, 180);
    s.setIntent('right');
    s.update(100); // bouge : x = 2, recharge
    s.setIntent(null);
    s.setIntent('right');
    s.setIntent(null);
    s.update(100); // en recharge : pas de déplacement
    expect(s.state.players[0]!.x).toBe(2);
    s.update(100); // recharge finie : l'intention mémorisée est utilisée
    expect(s.state.players[0]!.x).toBe(3);
  });

  it('suit la touche maintenue', () => {
    const s = new LocalSession(level, 180);
    s.setIntent('right');
    s.update(100); // x = 2
    s.update(200); // recharge de 2 ticks puis x = 3
    expect(s.state.players[0]!.x).toBe(3);
  });

  it('restart remet le tick à 0 et la position de départ', () => {
    const s = new LocalSession(level, 180);
    s.setIntent('right');
    s.update(400);
    expect(s.state.players[0]!.x).toBeGreaterThan(1);
    s.restart();
    expect(s.state.tick).toBe(0);
    expect(s.state.players[0]).toMatchObject({ x: 1, y: 1 });
    expect(s.state.boxes[0]).toMatchObject({ x: 4, y: 1 });
  });

  it('utilise la durée passée quand le niveau n’en impose pas', () => {
    expect(new LocalSession(level, 30).state.ticksLeft).toBe(300);
    const timed = parseLevel(
      'test/chrono',
      ['name: C', 'world: classique', 'time: 60', '---', '#####', '#@$.#', '#####'].join('\n'),
    );
    expect(new LocalSession(timed, 30).state.ticksLeft).toBe(600);
  });

  it('appelle onChange une fois par tick, plus du tout après désabonnement', () => {
    const s = new LocalSession(level, 180);
    const cb = vi.fn();
    const off = s.onChange(cb);
    s.update(250);
    expect(cb).toHaveBeenCalledTimes(2);
    expect(cb.mock.calls[1]![0]).toBe(s.state);
    expect(Array.isArray(cb.mock.calls[1]![1])).toBe(true);
    off();
    s.update(1000);
    expect(cb).toHaveBeenCalledTimes(2);
  });

  it('ne fait plus avancer le temps une fois la partie finie', () => {
    const s = new LocalSession(level, 180);
    s.setIntent('right');
    for (let i = 0; i < 10; i++) s.update(100); // pousse la caisse sur l'objectif
    expect(s.state.status).toBe('won');
    const tick = s.state.tick;
    s.update(1000);
    expect(s.state.tick).toBe(tick);
  });
});
