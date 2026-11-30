import { describe, expect, it, vi } from 'vitest';
import { parseLevel, TICK_MS, WALK_TICKS } from '@sokoban/core';
import { LocalSession } from '../src/session/LocalSession';

// Couloir : le joueur part à gauche, une caisse plus loin, l'objectif au bout.
const level = parseLevel(
  'test/couloir',
  ['name: Couloir', 'world: classique', '---', '#######', '#@  $.#', '#######'].join('\n'),
);

describe('LocalSession', () => {
  it('exécute un tick toutes les TICK_MS', () => {
    const s = new LocalSession(level, 180);
    s.update(TICK_MS * 2.5);
    expect(s.state.tick).toBe(2);
    s.update(TICK_MS / 2); // 3 ticks pile au total
    expect(s.state.tick).toBe(3);
  });

  it("date chaque tick de l'instant où il tombait (nowMs moins le reste accumulé)", () => {
    const s = new LocalSession(level, 180);
    const at: (number | undefined)[] = [];
    s.onChange((_st, _ev, t) => at.push(t));
    s.update(30, 1000); // aucun tick
    s.update(90, 1090); // 120 ms cumulés : ticks à 50 et 100 ms, reste 20 ms
    expect(at).toEqual([1090 - 20 - TICK_MS, 1090 - 20]);
    s.update(TICK_MS); // sans horloge : pas de date
    expect(at[2]).toBeUndefined();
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
    s.update(TICK_MS); // bouge : x = 2, recharge de WALK_TICKS
    s.setIntent(null);
    s.setIntent('right');
    s.setIntent(null);
    s.update(TICK_MS * (WALK_TICKS - 1)); // en recharge : pas de déplacement
    expect(s.state.players[0]!.x).toBe(2);
    s.update(TICK_MS); // recharge finie : l'intention mémorisée est utilisée
    expect(s.state.players[0]!.x).toBe(3);
  });

  it('suit la touche maintenue', () => {
    const s = new LocalSession(level, 180);
    s.setIntent('right');
    s.update(TICK_MS); // x = 2
    s.update(TICK_MS * WALK_TICKS); // recharge puis x = 3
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

  it('le temps choisi par le joueur passe avant celui du niveau', () => {
    expect(new LocalSession(level, 300).state.ticksLeft).toBe((300 * 1000) / TICK_MS);
    const timed = parseLevel(
      'test/chrono',
      ['name: C', 'world: classique', 'time: 60', '---', '#####', '#@$.#', '#####'].join('\n'),
    );
    expect(new LocalSession(timed, 180).state.ticksLeft).toBe((180 * 1000) / TICK_MS);
    expect(new LocalSession(timed, null).state.ticksLeft).toBeNull();
  });

  it('sans limite : pas de chrono, jamais de défaite au temps, sablier sans effet, victoire normale', () => {
    const l = parseLevel(
      'test/sans-limite',
      ['name: S', 'world: classique', 'time: 60', '---', '#######', '#@s $.#', '#######'].join('\n'),
    );
    const s = new LocalSession(l, null);
    s.update(TICK_MS * 2000); // bien plus que 60 s, par tranches limitées à 5 ticks
    for (let i = 0; i < 2000; i++) s.update(TICK_MS);
    expect(s.state.status).toBe('playing');
    expect(s.state.ticksLeft).toBeNull();
    s.setIntent('right');
    for (let i = 0; i < 60 && s.state.status === 'playing'; i++) s.update(TICK_MS);
    expect(s.state.items).toEqual([]); // sablier ramassé
    expect(s.state.ticksLeft).toBeNull();
    expect(s.state.status).toBe('won');
    s.restart();
    expect(s.state.ticksLeft).toBeNull();
  });

  it('appelle onChange une fois par tick, plus du tout après désabonnement', () => {
    const s = new LocalSession(level, 180);
    const cb = vi.fn();
    const off = s.onChange(cb);
    s.update(TICK_MS * 2.5);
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
    for (let i = 0; i < 20; i++) s.update(TICK_MS * 2); // pousse la caisse sur l'objectif
    expect(s.state.status).toBe('won');
    const tick = s.state.tick;
    s.update(1000);
    expect(s.state.tick).toBe(tick);
  });

  it('reçoit les charges des pouvoirs débloqués (aucune par défaut)', () => {
    const l = parseLevel('test/p', ['name: P', 'world: classique', 'powers: aimant=2', '---', '#######', '#@ $.#', '#######'].join('\n'));
    expect(new LocalSession(l, 180).state.players[0]!.charges.aimant).toBe(0);
    expect(new LocalSession(l, 180, ['aimant']).state.players[0]!.charges.aimant).toBe(2);
  });

  it('usePower : le pouvoir sert une seule fois, dès que le joueur peut agir', () => {
    const l = parseLevel('test/p', ['name: P', 'world: classique', 'powers: aimant=2', '---', '########', '#  @$.#', '########'].join('\n'));
    const s = new LocalSession(l, 180, ['aimant']);
    s.setIntent('right'); // caisse devant : il se tourne seulement
    s.setIntent(null);
    s.update(TICK_MS);
    expect(s.state.players[0]).toMatchObject({ x: 3, facing: 'right' });
    s.usePower('aimant'); // en recharge : gardé
    s.update(TICK_MS * 12);
    expect(s.state.players[0]).toMatchObject({ x: 2 });
    expect(s.state.boxes[0]).toMatchObject({ x: 3 });
    expect(s.state.players[0]!.charges.aimant).toBe(1);
  });

  it('un appui pendant une glissade est gardé jusqu’à la fin de la glissade', () => {
    const l = parseLevel('test/glace', ['name: G', 'world: classique', '---', '########', '#@===  #', '#  $.  #', '########'].join('\n'));
    const s = new LocalSession(l, 180);
    s.setIntent('right');
    s.setIntent(null);
    s.update(TICK_MS * 2); // en pleine glissade
    expect(s.state.players[0]!.slide).toBe('right');
    s.setIntent('down');
    s.setIntent(null);
    s.update(TICK_MS * 10);
    expect(s.state.players[0]).toMatchObject({ x: 5, y: 2 });
  });

  it('undo : annule le dernier pas avec un retour arrière ramassé, sinon ne fait rien', () => {
    // Le joueur ramasse le retour arrière (u), puis pousse la caisse : undo la ramène.
    const l = parseLevel('test/u', ['name: U', 'world: classique', '---', '########', '#@u $ .#', '########'].join('\n'));
    const s = new LocalSession(l, 180);
    expect(s.undo()).toBe(false); // rien à annuler
    const stepRight = (): void => {
      s.setIntent('right');
      s.setIntent(null);
      s.update(TICK_MS * (WALK_TICKS + 1));
    };
    stepRight(); // x = 2, ramasse le retour
    expect(s.state.players[0]!.undos).toBe(1);
    stepRight(); // x = 3
    expect(s.state.players[0]!.x).toBe(3);
    const cb = vi.fn();
    s.onChange(cb);
    expect(s.undo()).toBe(true);
    expect(s.state.players[0]).toMatchObject({ x: 2, undos: 0 });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(s.undo()).toBe(false); // plus de retour arrière
    expect(s.state.players[0]!.x).toBe(2);
  });

  it('restart oublie l’historique des pas', () => {
    const l = parseLevel('test/u', ['name: U', 'world: classique', '---', '########', '#@u $ .#', '########'].join('\n'));
    const s = new LocalSession(l, 180);
    s.setIntent('right');
    s.update(TICK_MS);
    s.restart();
    expect(s.undo()).toBe(false);
  });
});
