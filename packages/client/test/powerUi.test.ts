import { describe, expect, it } from 'vitest';
import { createState, parseLevel } from '@sokoban/core';
import { POWER_NAMES, powerForKey, powerSlots, powersToAnnounce } from '../src/powerUi';

const level = parseLevel(
  'test/pouvoirs',
  ['name: P', 'world: prairie', 'powers: aimant=2 double=0 teleport=1', '---', '#####', '#@$.#', '#####'].join('\n'),
);

describe('powerSlots', () => {
  it('seulement les pouvoirs débloqués, dans l’ordre, grisés à 0 charge', () => {
    const s = createState(level, 1, 60, ['aimant', 'double']);
    expect(powerSlots(s, 0)).toEqual([
      { power: 'aimant', charges: 2, enabled: true },
      { power: 'double', charges: 0, enabled: false },
    ]);
  });

  it('aucun pouvoir débloqué : rien à afficher ; joueur absent : rien', () => {
    expect(powerSlots(createState(level, 1, 60, []), 0)).toEqual([]);
    expect(powerSlots(createState(level, 1, 60, ['aimant']), -1)).toEqual([]);
  });

  it('un fantôme ne peut rien utiliser', () => {
    const s = createState(level, 1, 60, ['aimant']);
    s.players[0]!.alive = false;
    expect(powerSlots(s, 0)[0]!.enabled).toBe(false);
  });
});

describe('powerForKey', () => {
  it('chiffres du haut (position physique, donc aussi en AZERTY) et pavé numérique', () => {
    expect(powerForKey({ key: '&', code: 'Digit1' })).toBe('aimant');
    expect(powerForKey({ key: '2', code: 'Digit2' })).toBe('double');
    expect(powerForKey({ key: '3', code: 'Numpad3' })).toBe('teleport');
    expect(powerForKey({ key: '1', code: '' })).toBe('aimant');
    expect(powerForKey({ key: 'a', code: 'KeyQ' })).toBeNull();
    expect(powerForKey({ key: '4', code: 'Digit4' })).toBeNull();
  });
});

describe('powersToAnnounce', () => {
  it('pouvoirs débloqués, avec des charges dans ce niveau, pas encore annoncés', () => {
    const s = createState(level, 1, 60, ['aimant', 'double', 'teleport']);
    expect(powersToAnnounce([], s, 0)).toEqual(['aimant', 'teleport']); // double : 0 charge ici
    expect(powersToAnnounce(['aimant'], s, 0)).toEqual(['teleport']);
    expect(powersToAnnounce(['aimant', 'teleport'], s, 0)).toEqual([]);
    expect(powersToAnnounce([], s, -1)).toEqual([]);
  });

  it('noms en français', () => {
    expect(POWER_NAMES).toEqual({ aimant: 'gant aimant', double: 'poussée double', teleport: 'téléporteur' });
  });
});
