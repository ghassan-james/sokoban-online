import { describe, expect, it } from 'vitest';
import { deathText, lostTitle } from '../src/gameTexts';

describe('textes de mort et de défaite', () => {
  it('une phrase par cause, à la deuxième personne', () => {
    expect(deathText('lava')).toBe('Tu es tombé dans la lave');
    expect(deathText('trap')).toBe('Tu es tombé dans une trappe');
    expect(deathText('hole')).toBe('Tu es tombé dans un trou');
    expect(deathText('spikes')).toBe('Tu as marché sur les piques');
    expect(deathText('shot')).toBe('Une tourelle t’a touché');
  });

  it('pour un coéquipier : son pseudo', () => {
    expect(deathText('lava', 'Léa')).toBe('Léa est tombé dans la lave');
    expect(deathText('spikes', 'Léa')).toBe('Léa a marché sur les piques');
    expect(deathText('shot', 'Léa')).toBe('Une tourelle a touché Léa');
  });

  it('titre de défaite : temps, ou la cause de la mort', () => {
    expect(lostTitle('time', null)).toBe('Temps écoulé');
    expect(lostTitle('death', 'lava')).toBe('Tu es tombé dans la lave');
    expect(lostTitle('death', null)).toBe('Perdu');
    expect(lostTitle('notEnoughPlayers', null)).toBe('Pas assez de joueurs');
  });
});
