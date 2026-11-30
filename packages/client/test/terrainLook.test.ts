import { describe, expect, it } from 'vitest';
import { createState, DEFAULT_RHYTHM, parseLevel, TURRET_TICKS } from '@sokoban/core';
import {
  animatedCells,
  cellsKey,
  conveyorFrame,
  forcedMovers,
  itemHidden,
  overlayAt,
  rhythmLook,
  turretLook,
  WARN_TICKS,
} from '../src/render/terrainLook';

const make = (rows: string[], header: string[] = []) =>
  parseLevel('test/look', ['name: L', 'world: canyon', ...header, '---', ...rows].join('\n'));

describe('rhythmLook', () => {
  const { off } = DEFAULT_RHYTHM;
  it('calme, puis avertissement juste avant la phase dangereuse, puis danger', () => {
    expect(rhythmLook(DEFAULT_RHYTHM, 'trap', 0)).toBe('calm');
    expect(rhythmLook(DEFAULT_RHYTHM, 'trap', off - WARN_TICKS - 1)).toBe('calm');
    expect(rhythmLook(DEFAULT_RHYTHM, 'trap', off - WARN_TICKS)).toBe('warn');
    expect(rhythmLook(DEFAULT_RHYTHM, 'spikes', off - 1)).toBe('warn');
    expect(rhythmLook(DEFAULT_RHYTHM, 'spikes', off)).toBe('danger');
  });

  it('contretemps : dangereux d’abord, avertissement avant la fin de la phase calme des autres', () => {
    expect(rhythmLook(DEFAULT_RHYTHM, 'trapOffbeat', 0)).toBe('danger');
    expect(rhythmLook(DEFAULT_RHYTHM, 'spikesOffbeat', off)).toBe('calm');
    const period = DEFAULT_RHYTHM.on + DEFAULT_RHYTHM.off;
    expect(rhythmLook(DEFAULT_RHYTHM, 'spikesOffbeat', period - 1)).toBe('warn');
  });

  it('terrain sans rythme : calme', () => {
    expect(rhythmLook(DEFAULT_RHYTHM, 'floor', 50)).toBe('calm');
  });
});

describe('turretLook', () => {
  it('se charge pendant WARN_TICKS avant chaque tir', () => {
    expect(turretLook(0)).toBe('idle');
    expect(turretLook(TURRET_TICKS - WARN_TICKS - 1)).toBe('idle');
    expect(turretLook(TURRET_TICKS - WARN_TICKS)).toBe('charge');
    expect(turretLook(TURRET_TICKS)).toBe('idle'); // le tir lui-même : effet à part
  });
});

describe('overlayAt et animatedCells', () => {
  const level = make(['#########', '#@_!o|~=#', '#%^&$. ,#', '#########']);
  const state = createState(level, 1, 60);
  const at = (x: number, y: number, tick = 0, doors = false) =>
    overlayAt(level, { ...state, tick }, x, y, doors);

  it('une image par élément animé, selon le moment', () => {
    expect(at(2, 1)).toBeNull(); // trappe fermée
    expect(at(2, 1, 30)).toBe('trapWarn');
    expect(at(2, 1, 40)).toBe('trapOpen');
    expect(at(3, 1, 40)).toBe('spikesOut');
    expect(at(3, 1, 35)).toBe('spikesWarn');
    expect(at(4, 1)).toBeNull(); // bouton, portes fermées
    expect(at(4, 1, 0, true)).toBe('buttonLit');
    expect(at(5, 1)).toBe('doorClosed');
    expect(at(5, 1, 0, true)).toBeNull();
    expect(at(6, 1)).toBe('lava');
    expect(at(7, 1)).toBeNull(); // glace : décor fixe
    expect(at(2, 2)).toBe('conveyor');
    expect(at(3, 2)).toBe('turret');
    expect(at(3, 2, TURRET_TICKS - 1)).toBe('turretCharge');
    expect(at(1, 2)).toBeNull(); // fissure : décor fixe
  });

  it('une case changée (trappe bouchée) n’a plus d’image', () => {
    const i = 1 * level.width + 2;
    expect(overlayAt(level, { ...state, tick: 40, cells: { [i]: 'floor' } }, 2, 1, false)).toBeNull();
  });

  it('animatedCells : les cases qui peuvent avoir une image', () => {
    const idx = (x: number, y: number) => y * level.width + x;
    expect(animatedCells(level)).toEqual([
      idx(2, 1),
      idx(3, 1),
      idx(4, 1),
      idx(5, 1),
      idx(6, 1),
      idx(2, 2),
      idx(3, 2),
      idx(7, 2),
    ]);
  });
});

describe('divers', () => {
  it('cellsKey : même clé pour les mêmes cases changées, quel que soit l’ordre', () => {
    expect(cellsKey({})).toBe('');
    expect(cellsKey({ 3: 'floor', 1: 'hole' })).toBe(cellsKey({ 1: 'hole', 3: 'floor' }));
    expect(cellsKey({ 1: 'hole' })).not.toBe(cellsKey({ 1: 'floor' }));
  });

  it('conveyorFrame : boucle sur `frames` images pendant une case de tapis', () => {
    expect(conveyorFrame(0, 8)).toBe(0);
    expect(conveyorFrame(100, 8)).toBe(4); // une case = 200 ms
    expect(conveyorFrame(200, 8)).toBe(0);
    expect(conveyorFrame(-25, 8)).toBe(7);
  });

  it('forcedMovers : glissades et tapis, joueurs et caisses à part', () => {
    const m = forcedMovers([
      { type: 'moved', player: 0 },
      { type: 'forcedMove', kind: 'player', id: 1, cause: 'ice' },
      { type: 'forcedMove', kind: 'box', id: 2, cause: 'conveyor' },
    ]);
    expect([...m.players]).toEqual([[1, 'ice']]);
    expect([...m.boxes]).toEqual([[2, 'conveyor']]);
  });

  it('itemHidden : un objet sous une caisse est caché', () => {
    const level = make(['#####', '#@$S.#', '#####']);
    const s = createState(level, 1, 60);
    expect(s.items).toHaveLength(1);
    expect(itemHidden(s, s.items[0]!)).toBe(true);
    expect(itemHidden({ ...s, boxes: [] }, s.items[0]!)).toBe(false);
  });
});
