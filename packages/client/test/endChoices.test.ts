import { describe, expect, it } from 'vitest';
import { endChoices } from '../src/session/endChoices';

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
