import { describe, expect, it } from 'vitest';
import { canActNext, createState, emptyInput, parseLevel, receiveInput, takeInput, waitingSeq } from '@sokoban/core';
import type { PlayerState } from '@sokoban/core';

const LEVEL = parseLevel('t', 'name: t\nworld: classique\n---\n#####\n#@$.#\n#####');
const base = createState(LEVEL, 1, 60).players[0]!;
const player = (extra: Partial<PlayerState> = {}): PlayerState => ({ ...base, ...extra });

describe('canActNext', () => {
  it('vivant, recharge <= 1 et sans glissade', () => {
    expect(canActNext(player())).toBe(true);
    expect(canActNext(player({ cooldown: 1 }))).toBe(true);
    expect(canActNext(player({ cooldown: 2 }))).toBe(false);
    expect(canActNext(player({ alive: false }))).toBe(false);
    expect(canActNext(player({ slide: 'right' }))).toBe(false);
  });
});

describe('tampon d’entrées', () => {
  it('direction brève : collante jusqu’au tick où le joueur peut agir, puis la touche maintenue', () => {
    const b = emptyInput();
    receiveInput(b, 'right', null, 1);
    receiveInput(b, null, null, 2);
    expect(waitingSeq(b)).toBe(1);
    expect(takeInput(b, player({ cooldown: 3 }))).toEqual({ dir: 'right', power: null });
    expect(waitingSeq(b)).toBe(1); // recharge : gardée
    expect(takeInput(b, player())).toEqual({ dir: 'right', power: null });
    expect(waitingSeq(b)).toBeNull();
    expect(takeInput(b, player())).toEqual({ dir: null, power: null });
  });

  it('un pouvoir ne sert qu’une fois et ne change pas la direction maintenue', () => {
    const b = emptyInput();
    receiveInput(b, 'up', null, 1);
    takeInput(b, player()); // consomme la direction collante
    receiveInput(b, 'left', 'aimant', 2); // `dir` ignoré : action seule
    expect(b.held).toBe('up');
    expect(takeInput(b, player({ cooldown: 4 }))).toEqual({ dir: 'up', power: 'aimant' });
    expect(waitingSeq(b)).toBe(2);
    expect(takeInput(b, player())).toEqual({ dir: 'up', power: 'aimant' });
    expect(waitingSeq(b)).toBeNull();
    expect(takeInput(b, player())).toEqual({ dir: 'up', power: null });
  });

  it('direction et pouvoir en attente : le plus ancien passe d’abord', () => {
    const b = emptyInput();
    receiveInput(b, 'right', null, 1);
    receiveInput(b, null, 'double', 2);
    expect(takeInput(b, player())).toEqual({ dir: 'right', power: null });
    expect(waitingSeq(b)).toBe(2);
    expect(takeInput(b, player())).toEqual({ dir: 'right', power: 'double' });

    const c = emptyInput();
    receiveInput(c, null, 'teleport', 1);
    receiveInput(c, 'down', null, 2);
    expect(waitingSeq(c)).toBe(1);
    expect(takeInput(c, player())).toEqual({ dir: 'down', power: 'teleport' });
    expect(waitingSeq(c)).toBe(2);
    expect(takeInput(c, player())).toEqual({ dir: 'down', power: null });
  });

  it('un nouveau pouvoir remplace celui qui attend', () => {
    const b = emptyInput();
    receiveInput(b, null, 'aimant', 1);
    receiveInput(b, null, 'double', 2);
    expect(waitingSeq(b)).toBe(2);
    expect(takeInput(b, player()).power).toBe('double');
  });

  it('pendant une glissade, rien n’est consommé', () => {
    const b = emptyInput();
    receiveInput(b, 'up', null, 1);
    receiveInput(b, null, 'aimant', 2);
    takeInput(b, player({ slide: 'right' }));
    expect(waitingSeq(b)).toBe(1);
    expect(takeInput(b, player())).toEqual({ dir: 'up', power: null });
    expect(takeInput(b, player())).toEqual({ dir: 'up', power: 'aimant' });
  });

  it('un fantôme perd ses entrées en attente (rien ne part à la résurrection)', () => {
    const b = emptyInput();
    receiveInput(b, 'up', null, 1);
    receiveInput(b, null, 'aimant', 2);
    takeInput(b, player({ alive: false }));
    expect(waitingSeq(b)).toBeNull();
    // Seule la touche maintenue reste (c'est l'état du clavier, pas une entrée en attente).
    expect(takeInput(b, player())).toEqual({ dir: 'up', power: null });
  });
});
