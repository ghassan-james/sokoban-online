import { describe, expect, it } from 'vitest';
import { ERRORS } from '@sokoban/core';
import { endChoices, ignoreOnlineError, keepEndError } from '../src/session/endChoices';

describe('endChoices', () => {
  it('victoire, hôte : Niveau suivant puis Choisir un niveau', () => {
    expect(endChoices({ result: 'won', isHost: true, isSpectator: false, isLastLevel: false })).toEqual({
      title: 'Victoire !',
      buttons: [
        { label: 'Niveau suivant', action: 'start' },
        { label: 'Choisir un niveau', action: 'lobby' },
      ],
    });
  });

  it('victoire sur le dernier niveau, hôte : Rejouer', () => {
    const c = endChoices({ result: 'won', isHost: true, isSpectator: false, isLastLevel: true });
    expect(c.buttons.map((b) => b.label)).toEqual(['Rejouer', 'Choisir un niveau']);
    expect(c.buttons[0]!.action).toBe('start');
  });

  it('défaite, hôte : Recommencer puis Choisir un niveau', () => {
    expect(endChoices({ result: 'lost', isHost: true, isSpectator: false, isLastLevel: false })).toEqual({
      title: 'Temps écoulé',
      buttons: [
        { label: 'Recommencer', action: 'start' },
        { label: 'Choisir un niveau', action: 'lobby' },
      ],
    });
  });

  it('non-hôte : attente de l’hôte et Voir la salle', () => {
    for (const result of ['won', 'lost'] as const) {
      const c = endChoices({ result, isHost: false, isSpectator: false, isLastLevel: false });
      expect(c.title).toBe(result === 'won' ? 'Victoire !' : 'Temps écoulé');
      expect(c.message).toBe("En attente de l'hôte…");
      expect(c.buttons).toEqual([{ label: 'Voir la salle', action: 'lobby' }]);
    }
  });

  it('spectateur : variante non-hôte, même s’il est hôte de la salle', () => {
    const c = endChoices({ result: 'won', isHost: true, isSpectator: true, isLastLevel: false });
    expect(c.message).toBe("En attente de l'hôte…");
    expect(c.buttons).toEqual([{ label: 'Voir la salle', action: 'lobby' }]);
  });
});

describe('ignoreOnlineError', () => {
  it('ignore « Partie déjà en cours » une fois la nouvelle partie lancée (double clic)', () => {
    expect(ignoreOnlineError(ERRORS.gameInProgress, false)).toBe(true);
  });

  it('garde les autres erreurs, et toutes celles reçues sur la boîte de fin', () => {
    expect(ignoreOnlineError(ERRORS.notEnoughToStart, false)).toBe(false);
    expect(ignoreOnlineError(ERRORS.gameInProgress, true)).toBe(false);
  });
});

describe('keepEndError', () => {
  it('garde le refus tant que le nombre de joueurs connectés est le même', () => {
    expect(keepEndError(1, 1)).toBe(true);
  });

  it('efface le refus quand un joueur arrive ou part, ou sans refus', () => {
    expect(keepEndError(1, 2)).toBe(false);
    expect(keepEndError(2, 1)).toBe(false);
    expect(keepEndError(null, 2)).toBe(false);
  });
});
