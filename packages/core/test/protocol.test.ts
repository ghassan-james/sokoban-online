import { describe, expect, it } from 'vitest';
import { applyTick, createState, ERRORS, joinErrorMessage, onlyClockChanged, parseLevel, step } from '@sokoban/core';

describe('joinErrorMessage', () => {
  it('salle inexistante → « Salle introuvable »', () => {
    expect(joinErrorMessage('room "ZZZZZ" not found')).toBe('Salle introuvable');
  });

  it('salle verrouillée (pleine ou en partie) → « Salle pleine ou partie déjà en cours »', () => {
    expect(joinErrorMessage('room "ABCDE" is locked')).toBe('Salle pleine ou partie déjà en cours');
  });

  it('réservation impossible → « Salle pleine »', () => {
    expect(joinErrorMessage('ABCDE is already full.')).toBe('Salle pleine');
  });

  it('reprend tels quels les refus français de la salle', () => {
    expect(joinErrorMessage(ERRORS.gameInProgress)).toBe('Partie déjà en cours');
    expect(joinErrorMessage(ERRORS.roomFull)).toBe('Salle pleine');
  });

  it('toute autre erreur → « Connexion au serveur impossible »', () => {
    for (const m of ['fetch failed', 'connect ECONNREFUSED 127.0.0.1:2567', '', 'Unexpected error']) {
      expect(joinErrorMessage(m)).toBe('Connexion au serveur impossible');
    }
  });
});

describe('TickMessage', () => {
  const level = parseLevel('test/t', ['name: T', 'world: classique', '---', '#######', '#@ $.2#', '#######'].join('\n'));

  it('onlyClockChanged : vrai si seuls tick et ticksLeft changent', () => {
    const s0 = createState(level, 2, 60);
    const idle = step(level, s0, [null, null]).state;
    expect(onlyClockChanged(s0, idle)).toBe(true);
    const moved = step(level, s0, ['right', null]).state;
    expect(onlyClockChanged(s0, moved)).toBe(false);
  });

  it('applyTick redonne exactement l’état du serveur', () => {
    const s0 = createState(level, 2, 60);
    const idle = step(level, step(level, s0, [null, null]).state, [null, null]).state;
    expect(applyTick(s0, { tick: idle.tick, ticksLeft: idle.ticksLeft, acks: [0, 0] })).toEqual(idle);
  });
});
