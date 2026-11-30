import { describe, expect, it } from 'vitest';
import {
  cellAt,
  CONVEYOR_TICKS,
  createState,
  hazardAt,
  parseLevel,
  SLIDE_TICKS,
  step,
  terrainAt,
  TURRET_TICKS,
  turretFires,
  turretShots,
} from '@sokoban/core';
import type { Dir, GameEvent, GameState, LevelDef } from '@sokoban/core';

const lvl = (grid: string, extra = ''): LevelDef => parseLevel('t', `name: t\nworld: classique\n${extra}---\n` + grid);

const pos = (s: GameState, i: number) => ({ x: s.players[i]!.x, y: s.players[i]!.y });

/** Tous les joueurs prêts (recharge terminée) et tournés vers `facing`. */
const ready = (s: GameState, facing?: Dir): GameState => ({
  ...s,
  players: s.players.map((p) => ({ ...p, cooldown: 0, ...(facing ? { facing } : {}) })),
});

const atTick = (s: GameState, tick: number): GameState => ({ ...s, tick });

/** `n` ticks avec les mêmes intentions ; renvoie l'état final et tous les événements. */
const run = (l: LevelDef, s: GameState, n: number, intents: (Dir | null)[] = s.players.map(() => null)) => {
  const events: GameEvent[] = [];
  for (let i = 0; i < n && s.status === 'playing'; i++) {
    const r = step(l, s, intents);
    s = r.state;
    events.push(...r.events);
  }
  return { state: s, events };
};

describe('format : glace, fissures, tapis, tourelles, contretemps', () => {
  it('lit les nouveaux symboles', () => {
    const l = lvl('############\n#@=%&^>,<:?#\n#$.        #\n############');
    expect([2, 3, 4, 5, 6, 7, 8, 9, 10].map((x) => terrainAt(l, x, 1))).toEqual([
      'ice',
      'crack',
      'turret',
      'conveyorUp',
      'conveyorRight',
      'conveyorDown',
      'conveyorLeft',
      'trapOffbeat',
      'spikesOffbeat',
    ]);
  });
});

describe('glace', () => {
  const extra = '#$.    #\n########';

  it('le joueur glisse jusqu’au mur et ne peut pas se diriger pendant la glissade', () => {
    const l = lvl('########\n#@==== #\n' + extra);
    let r = step(l, createState(l, 1, 60), ['right']);
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 1 });
    expect(r.state.players[0]!.slide).toBe('right');
    // Pendant la glissade, les intentions sont ignorées.
    const s = ready(r.state);
    r = step(l, s, ['up']);
    expect(r.events.some((e) => e.type === 'moved' || e.type === 'blocked')).toBe(false);
    const end = run(l, r.state, 20);
    expect(pos(end.state, 0)).toEqual({ x: 6, y: 1 }); // sort de la glace sur le sol et s'arrête
    expect(end.state.players[0]!.slide).toBeUndefined();
    expect(end.events).toContainEqual({ type: 'forcedMove', kind: 'player', id: 0, cause: 'ice' });
  });

  it('une case tous les SLIDE_TICKS ticks', () => {
    const l = lvl('########\n#@=====#\n' + extra);
    const s = step(l, createState(l, 1, 60), ['right']).state; // tick 1, en (2,1)
    const later = run(l, s, SLIDE_TICKS * 2).state;
    expect(pos(later, 0).x - 2).toBe(2);
  });

  it('s’arrête contre un mur, sur la glace', () => {
    const l = lvl('########\n#@=====#\n' + extra);
    const end = run(l, step(l, createState(l, 1, 60), ['right']).state, 20).state;
    expect(pos(end, 0)).toEqual({ x: 6, y: 1 });
    expect(end.players[0]!.slide).toBeUndefined();
    // Arrêté, il peut repartir.
    const back = step(l, ready(end), ['left']).state;
    expect(pos(back, 0)).toEqual({ x: 5, y: 1 });
    expect(back.players[0]!.slide).toBe('left');
  });

  it('s’arrête contre une caisse sans la pousser', () => {
    const l = lvl('########\n#@==$  #\n' + extra);
    const end = run(l, step(l, createState(l, 1, 60), ['right']).state, 20).state;
    expect(pos(end, 0)).toEqual({ x: 3, y: 1 });
    expect(end.boxes[0]).toMatchObject({ x: 4, y: 1 });
  });

  it('une caisse poussée sur la glace glisse jusqu’à un obstacle', () => {
    const l = lvl('########\n#@$===#\n' + extra);
    const r = step(l, ready(createState(l, 1, 60), 'right'), ['right']);
    expect(r.state.boxes[0]).toMatchObject({ x: 3, y: 1, slide: 'right' });
    expect(r.state.players[0]!.slide).toBeUndefined(); // le pousseur est sur du sol
    const end = run(l, r.state, 20);
    expect(end.state.boxes[0]).toMatchObject({ x: 5, y: 1 });
    expect(end.state.boxes[0]!.slide).toBeUndefined();
    expect(end.events).toContainEqual({ type: 'forcedMove', kind: 'box', id: 0, cause: 'ice' });
  });

  it('glisser dans la lave tue', () => {
    const l = lvl('########\n#@==~  #\n' + extra);
    const end = run(l, step(l, createState(l, 1, 60), ['right']).state, 20);
    expect(end.state.status).toBe('lost');
    expect(end.events).toContainEqual({ type: 'died', player: 0, cause: 'lava' });
  });

  it('deux glissades vers la même case s’arrêtent toutes les deux', () => {
    const l = lvl('#########\n#@=====2#\n#$.     #\n#########');
    const s = step(l, createState(l, 2, 60), ['right', 'left']).state;
    const end = run(l, s, 20).state;
    expect([pos(end, 0), pos(end, 1)]).toEqual([
      { x: 3, y: 1 },
      { x: 5, y: 1 },
    ]);
  });

  it('glisse aussi en diagonale', () => {
    const l = lvl('########\n#@     #\n# ===  #\n# ===  #\n# ===  #\n#$.    #\n########');
    const s = step(l, createState(l, 1, 60), ['downRight']).state;
    expect(s.players[0]!.slide).toBe('downRight');
    expect(pos(run(l, s, 20).state, 0)).toEqual({ x: 5, y: 5 });
  });

  it('deux glissades face à face ne se traversent pas', () => {
    const l = lvl('########\n#@====2#\n#$.    #\n########');
    const s = step(l, createState(l, 2, 60), ['right', 'left']).state;
    const end = run(l, s, 20).state;
    expect([pos(end, 0), pos(end, 1)]).toEqual([
      { x: 3, y: 1 },
      { x: 4, y: 1 },
    ]);
  });
});

describe('sol fissuré', () => {
  it('casse quand on le quitte ; y revenir tue', () => {
    const l = lvl('#######\n#@%   #\n#$.   #\n#######');
    let r = step(l, createState(l, 1, 60), ['right']);
    expect(cellAt(l, r.state, 2, 1)).toBe('crack');
    r = step(l, ready(r.state), ['right']);
    expect(r.events).toContainEqual({ type: 'cracked', x: 2, y: 1 });
    expect(cellAt(l, r.state, 2, 1)).toBe('hole');
    r = step(l, ready(r.state), ['left']);
    expect(r.events).toContainEqual({ type: 'died', player: 0, cause: 'hole' });
    expect(hazardAt(l, r.state, 2, 1, 0)).toBe('hole');
  });

  it('tient tant que quelqu’un arrive dessus au même moment (poussée)', () => {
    const l = lvl('########\n#@$%   #\n#$.    #\n########');
    let r = step(l, ready(createState(l, 1, 60), 'right'), ['right']); // caisse sur la fissure
    r = step(l, ready(r.state), ['right']); // la caisse part, le pousseur arrive
    expect(cellAt(l, r.state, 3, 1)).toBe('crack');
    expect(r.state.players[0]!.alive).toBe(true);
    r = step(l, ready(r.state), ['down']); // il s'en va
    expect(cellAt(l, r.state, 3, 1)).toBe('hole');
  });

  it('une caisse poussée dans le trou le bouche', () => {
    const l = lvl('########\n# %$@  #\n#$.    #\n########');
    // La fissure est déjà cassée : la caisse poussée dedans bouche le trou.
    let s = createState(l, 1, 60);
    s = { ...s, cells: { [1 * l.width + 2]: 'hole' } };
    const r = step(l, ready(s, 'left'), ['left']);
    expect(r.events).toContainEqual({ type: 'boxSunk', box: 0, x: 2, y: 1, cause: 'hole' });
    expect(cellAt(l, r.state, 2, 1)).toBe('floor');
  });
});

describe('tapis roulants', () => {
  it('emportent un joueur d’une case tous les CONVEYOR_TICKS ticks', () => {
    const l = lvl('#######\n#@>>> #\n#$.   #\n#######');
    const s = step(l, createState(l, 1, 60), ['right']).state; // tick 1, en (2,1)
    let r = run(l, s, CONVEYOR_TICKS - 2); // jusqu'au tick CONVEYOR_TICKS - 1
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 1 });
    r = run(l, r.state, 1);
    expect(pos(r.state, 0)).toEqual({ x: 3, y: 1 });
    expect(r.events).toEqual([{ type: 'forcedMove', kind: 'player', id: 0, cause: 'conveyor' }]);
    const end = run(l, r.state, CONVEYOR_TICKS * 5).state;
    expect(pos(end, 0)).toEqual({ x: 5, y: 1 }); // déposé sur le sol
  });

  it('emportent une caisse jusqu’à l’objectif', () => {
    const l = lvl('######\n#@$>.#\n######');
    const r = step(l, ready(createState(l, 1, 60), 'right'), ['right']);
    expect(r.state.boxes[0]).toMatchObject({ x: 3, y: 1 });
    const end = run(l, r.state, CONVEYOR_TICKS);
    expect(end.events).toContainEqual({ type: 'boxOnGoal', box: 0 });
    expect(end.state.status).toBe('won');
  });

  it('n’emportent pas les fantômes', () => {
    const l = lvl('########\n#@ >>  #\n#2$.   #\n########');
    let s = place(createState(l, 2, 60), 1, 3, 1);
    s = { ...s, players: s.players.map((p) => (p.id === 1 ? { ...p, alive: false } : p)) };
    const end = run(l, s, CONVEYOR_TICKS * 2);
    expect(pos(end.state, 1)).toEqual({ x: 3, y: 1 });
    expect(end.events).toEqual([]);
  });

  it('un joueur qui marche n’est pas emporté au même tick ; un mur arrête le tapis', () => {
    const l = lvl('#######\n#  @  #\n#<<   #\n#$.   #\n#######');
    let s = place(createState(l, 1, 60), 0, 2, 2);
    s = atTick(ready(s), CONVEYOR_TICKS - 1);
    const walk = step(l, s, ['up']); // tick CONVEYOR_TICKS : le pas passe avant le tapis
    expect(pos(walk.state, 0)).toEqual({ x: 2, y: 1 });
    const carried = step(l, s, [null]);
    expect(pos(carried.state, 0)).toEqual({ x: 1, y: 2 });
    const wall = run(l, carried.state, CONVEYOR_TICKS * 3).state;
    expect(pos(wall, 0)).toEqual({ x: 1, y: 2 });
  });
});

describe('tourelles', () => {
  it('tirent toutes les TURRET_TICKS ticks', () => {
    expect(turretFires(TURRET_TICKS)).toBe(true);
    expect(turretFires(TURRET_TICKS - 1)).toBe(false);
    expect(turretFires(TURRET_TICKS + 1)).toBe(false);
    expect(turretFires(0)).toBe(false);
  });

  it('le tir tue sur la ligne, jusqu’au premier mur ou caisse', () => {
    const l = lvl('########\n#&  @  #\n#$.    #\n########');
    const r = step(l, atTick(createState(l, 1, 60), TURRET_TICKS - 1), [null]);
    expect(r.events).toEqual([
      { type: 'shot', x: 1, y: 1 },
      { type: 'died', player: 0, cause: 'shot' },
      { type: 'lost', reason: 'death' },
    ]);
    expect(step(l, atTick(createState(l, 1, 60), TURRET_TICKS - 2), [null]).events).toEqual([]);
  });

  it('une caisse protège', () => {
    const l = lvl('########\n#&$ @ .#\n########');
    const r = step(l, atTick(createState(l, 1, 60), TURRET_TICKS - 1), [null]);
    expect(r.events).toEqual([{ type: 'shot', x: 1, y: 1 }]);
    expect(turretShots(l, createState(l, 1, 60))).toEqual([{ x: 1, y: 1, cells: [] }]);
  });

  it('lignes du tir dans les quatre directions ; la tourelle bloque comme un mur', () => {
    const l = lvl('#####\n# @ #\n# & #\n#$. #\n#####');
    const s = createState(l, 1, 60);
    expect(turretShots(l, s)).toEqual([
      {
        x: 2,
        y: 2,
        cells: [
          { x: 2, y: 1 },
          { x: 2, y: 3 },
          { x: 1, y: 2 },
          { x: 3, y: 2 },
        ],
      },
    ]);
    expect(step(l, s, ['down']).events).toEqual([{ type: 'blocked', player: 0 }]);
  });
});

describe('trappes et piques en contretemps', () => {
  it('dangereuses quand les autres sont calmes', () => {
    const l = lvl('#######\n#@:?  #\n#$.   #\n#######');
    expect(hazardAt(l, { cells: {} }, 2, 1, 0)).toBe('trap');
    expect(hazardAt(l, { cells: {} }, 3, 1, 0)).toBe('spikes');
    expect(hazardAt(l, { cells: {} }, 2, 1, 40)).toBeNull();
    expect(hazardAt(l, { cells: {} }, 3, 1, 40)).toBeNull();
    const r = step(l, createState(l, 1, 60), ['right']);
    expect(r.events).toContainEqual({ type: 'died', player: 0, cause: 'trap' });
  });

  it('une caisse tombe dans une trappe en contretemps ouverte et ne peut pas entrer sur des piques sorties', () => {
    const l = lvl('########\n#@$:   #\n#$.    #\n########');
    const r = step(l, ready(createState(l, 1, 60), 'right'), ['right']);
    expect(r.events).toContainEqual({ type: 'boxSunk', box: 0, x: 3, y: 1, cause: 'trap' });
    const l2 = lvl('########\n#@$?   #\n#$.    #\n########');
    const r2 = step(l2, ready(createState(l2, 1, 60), 'right'), ['right']);
    expect(r2.events).toEqual([{ type: 'blocked', player: 0 }]);
    const r3 = step(l2, atTick(ready(createState(l2, 1, 60), 'right'), 40), ['right']);
    expect(r3.state.boxes[0]).toMatchObject({ x: 3, y: 1 });
  });
});

/** Déplace un joueur à la main. */
function place(s: GameState, i: number, x: number, y: number): GameState {
  return { ...s, players: s.players.map((p) => (p.id === i ? { ...p, x, y } : p)) };
}
