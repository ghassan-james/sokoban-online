import { describe, expect, it } from 'vitest';
import { ERRORS, joinErrorMessage } from '@sokoban/core';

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
