import { describe, expect, it } from 'vitest';
import { createState, parseLevel, step } from '@sokoban/core';
import type { GameState } from '@sokoban/core';
import { estimateAheadTicks, predict, type PendingIntent } from '../src/session/prediction';

// Joueur 1 en (1,1), joueur 2 en (1,2) ; une caisse plus loin à droite.
const LEVEL = parseLevel(
  'test/prediction',
  ['name: Prediction', 'world: classique', '---', '#######', '#@  $.#', '#2    #', '#######'].join('\n'),
);

function start(): GameState {
  return createState(LEVEL, 2, 180);
}

/** Avance l'état de `n` ticks sans aucune entrée. */
function idle(state: GameState, n: number): GameState {
  let s = state;
  for (let i = 0; i < n; i++) s = step(LEVEL, s, [null, null]).state;
  return s;
}

/** Intention en attente ; `atTick` 0 : active dès le premier tick rejoué. */
const intent = (seq: number, dir: PendingIntent['dir'], atTick = 0): PendingIntent => ({ seq, dir, sentAt: 0, atTick });

describe('predict', () => {
  it('moves immediately under latency', () => {
    const server = start();
    const out = predict(LEVEL, server, 0, [intent(1, 'right')], [null, null], 3);
    expect(out.players[0]).toMatchObject({ x: 2, y: 1 });
    expect(out.tick).toBe(server.tick + 3);
    // Les autres joueurs ne bougent pas (intentions inconnues : null).
    expect(out.players[1]).toMatchObject({ x: 1, y: 2 });
    // L'état serveur n'est pas modifié.
    expect(server.players[0]).toMatchObject({ x: 1, y: 1 });
  });

  it('acked intents are not replayed twice', () => {
    // Le serveur a appliqué `right` (seq 1) : le joueur est en (2,1) et l'accusé couvre seq 1.
    const server = step(LEVEL, start(), ['right', null]).state;
    expect(server.players[0]).toMatchObject({ x: 2, y: 1 });
    // Plus aucune intention en attente : rien n'est rejoué.
    const out = predict(LEVEL, server, 0, [], [null, null], 3);
    expect(out).toEqual(idle(server, 3));
    expect(out.players[0]).toMatchObject({ x: 2, y: 1 });
  });

  it('keeps the acked held direction active (seq <= ack is held, not consumed)', () => {
    const server = step(LEVEL, start(), ['right', null]).state; // recharge 3
    const out = predict(LEVEL, server, 0, [], [null, null], 3, 'right');
    expect(out.players[0]).toMatchObject({ x: 3, y: 1 });
  });

  it('server disagreement wins', () => {
    // Prédiction précédente : le joueur 1 avançait d'une case.
    const before = predict(LEVEL, start(), 0, [intent(1, 'right')], [null, null], 3);
    expect(before.players[0]).toMatchObject({ x: 2, y: 1 });
    // Le serveur montre le joueur 2 arrivé en (2,1), une caisse juste derrière lui en (3,1) :
    // le joueur 1 ne peut ni passer ni le pousser, il est resté bloqué.
    const base = start();
    const server: GameState = {
      ...base,
      tick: 1,
      players: base.players.map((p) => (p.id === 1 ? { ...p, x: 2, y: 1 } : { ...p })),
      boxes: base.boxes.map((b) => ({ ...b, x: 3, y: 1 })),
    };
    for (const pending of [[], [intent(1, 'right')]]) {
      const out = predict(LEVEL, server, 0, pending, [null, null], 3, pending.length ? null : 'right');
      expect(out.players[0]).toMatchObject({ x: 1, y: 1 });
      expect(out.players[1]).toMatchObject({ x: 2, y: 1 });
    }
  });

  it('a quick tap (dir then null) still moves once (sticky intent)', () => {
    const server = start();
    const out = predict(LEVEL, server, 0, [intent(1, 'right'), intent(2, null)], [null, null], 8);
    expect(out.players[0]).toMatchObject({ x: 2, y: 1 });
  });

  it('a pending direction held back by cooldown is used as soon as the player can move', () => {
    // Le joueur vient de bouger (recharge 3) ; il tape `down` puis relâche pendant la recharge.
    const server = step(LEVEL, start(), ['right', null]).state;
    const out = predict(LEVEL, server, 0, [intent(2, 'down'), intent(3, null)], [null, null], 3, 'right');
    expect(out.players[0]).toMatchObject({ x: 2, y: 2 });
  });

  it('each intent becomes active at its own atTick, not at the first replayed tick', () => {
    // Le joueur marche à droite (accusé), relâche prévu au tick 5 : un pas de plus au tick 4.
    const server = step(LEVEL, start(), ['right', null]).state; // tick 1, (2,1), recharge 3
    const out = predict(LEVEL, server, 0, [intent(2, null, 5)], [null, null], 8, 'right');
    expect(out.players[0]).toMatchObject({ x: 3, y: 1 });
    // Relâche prévu dès le tick 2 : aucun pas de plus.
    const early = predict(LEVEL, server, 0, [intent(2, null, 2)], [null, null], 8, 'right');
    expect(early.players[0]).toMatchObject({ x: 2, y: 1 });
    // Une intention dont le tick est déjà passé côté serveur s'applique au premier tick rejoué.
    const late = predict(LEVEL, server, 0, [intent(2, 'down', 0), intent(3, null, 0)], [null, null], 3, 'right');
    expect(late.players[0]).toMatchObject({ x: 2, y: 2 });
  });

  it('an intent placed beyond the horizon is not replayed yet', () => {
    const server = start();
    const out = predict(LEVEL, server, 0, [intent(1, 'right', 4)], [null, null], 3);
    expect(out.players[0]).toMatchObject({ x: 1, y: 1 });
    expect(predict(LEVEL, server, 0, [intent(1, 'right', 4)], [null, null], 4).players[0]).toMatchObject({ x: 2, y: 1 });
  });

  it('spectator (-1): plain idle advance', () => {
    const server = start();
    expect(predict(LEVEL, server, -1, [intent(1, 'right')], [null, null], 2)).toEqual(idle(server, 2));
  });
});

describe('estimateAheadTicks', () => {
  it('ceil(rtt / TICK_MS), bounded to [0, 16]', () => {
    expect(estimateAheadTicks(0)).toBe(0);
    expect(estimateAheadTicks(100)).toBe(2);
    expect(estimateAheadTicks(150)).toBe(3);
    expect(estimateAheadTicks(151)).toBe(4);
    expect(estimateAheadTicks(2000)).toBe(16);
    expect(estimateAheadTicks(-5)).toBe(0);
    expect(estimateAheadTicks(Number.NaN)).toBe(0);
  });
});

describe('predict : pouvoirs et glissades', () => {
  // Joueur 1 en (3,1) devant une caisse (4,1) ; assez de place derrière lui pour tirer deux fois.
  const POWERS = parseLevel(
    'test/pouvoirs',
    ['name: P', 'world: classique', 'powers: aimant=2', '---', '########', '#  @$ .#', '#2     #', '########'].join('\n'),
  );
  const facingRight = (s: GameState): GameState => ({
    ...s,
    players: s.players.map((p) => (p.id === 0 ? { ...p, facing: 'right' as const } : p)),
  });
  const power = (seq: number, atTick = 0): PendingIntent => ({ seq, dir: null, power: 'aimant', sentAt: 0, atTick });

  it('rejoue un pouvoir une seule fois (pas collant)', () => {
    const server = facingRight(createState(POWERS, 2, 180, ['aimant']));
    const out = predict(POWERS, server, 0, [power(1)], [null, null], 12);
    expect(out.players[0]).toMatchObject({ x: 2, y: 1 });
    expect(out.boxes[0]).toMatchObject({ x: 3, y: 1 });
    expect(out.players[0]!.charges.aimant).toBe(1);
  });

  it('un pouvoir demandé pendant la recharge part dès que le joueur peut agir', () => {
    const server = facingRight(createState(POWERS, 2, 180, ['aimant']));
    const busy: GameState = { ...server, players: server.players.map((p) => (p.id === 0 ? { ...p, cooldown: 4 } : p)) };
    expect(predict(POWERS, busy, 0, [power(1)], [null, null], 3).players[0]).toMatchObject({ x: 3, y: 1 });
    expect(predict(POWERS, busy, 0, [power(1)], [null, null], 4).players[0]).toMatchObject({ x: 2, y: 1 });
  });

  it('un appui pendant une glissade est gardé jusqu’à la fin de la glissade', () => {
    const ICE = parseLevel(
      'test/glace',
      ['name: G', 'world: classique', '---', '########', '#@===  #', '#  $.  #', '########'].join('\n'),
    );
    const server = createState(ICE, 1, 180);
    // Pas à droite (glissade jusqu'en (5,1)), puis `bas` tapé en pleine glissade (tick 3).
    const pending = [intent(1, 'right'), intent(2, null, 2), intent(3, 'down', 3), intent(4, null, 3)];
    const out = predict(ICE, server, 0, pending, [null], 12);
    expect(out.players[0]).toMatchObject({ x: 5, y: 2 });
  });
});
