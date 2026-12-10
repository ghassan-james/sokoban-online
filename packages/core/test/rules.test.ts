import { describe, expect, it } from 'vitest';
import {
  canStillWin,
  createState,
  DIAGONAL_TICKS,
  DIRS,
  effectiveWeight,
  isBoxOnGoal,
  isDiagonal,
  parseLevel,
  PUSH_TICKS,
  step,
  TICK_MS,
  TURN_TICKS,
  WALK_TICKS,
} from '@sokoban/core';
import type { Dir, GameEvent, GameState, LevelDef } from '@sokoban/core';

const lvl = (grid: string): LevelDef => parseLevel('t', 'name: t\nworld: classique\n---\n' + grid);

/** Plusieurs ticks d'affilée avec les mêmes intentions. */
function run(l: LevelDef, s: GameState, intents: (Dir | null)[], n: number) {
  let events: GameEvent[] = [];
  for (let i = 0; i < n; i++) {
    const r = step(l, s, intents);
    s = r.state;
    events = r.events;
  }
  return { state: s, events };
}

const pos = (s: GameState, i: number) => ({ x: s.players[i]!.x, y: s.players[i]!.y });

/** Oriente des joueurs (tous par défaut) dans l'état initial, pour pousser dès le premier tick. */
const facing = (s: GameState, d: Dir, ids?: number[]): GameState => ({
  ...s,
  players: s.players.map((p) => (ids === undefined || ids.includes(p.id) ? { ...p, facing: d } : p)),
});

const NO_CHARGES = { aimant: 0, double: 0, teleport: 0 };

describe('createState', () => {
  it('builds initial state', () => {
    const l = lvl('######\n#@2$.#\n######');
    const s = createState(l, 2, 60);
    expect(s.tick).toBe(0);
    expect(s.ticksLeft).toBe(1200);
    expect(s.status).toBe('playing');
    expect(s.playerCount).toBe(2);
    expect(s.boxes).toEqual([{ id: 0, x: 3, y: 1, weight: 1 }]);
    expect(s.players).toEqual([
      { id: 0, x: 1, y: 1, alive: true, facing: 'down', cooldown: 0, lastMove: null, charges: NO_CHARGES, hearts: 0, undos: 0 },
      { id: 1, x: 2, y: 1, alive: true, facing: 'down', cooldown: 0, lastMove: null, charges: NO_CHARGES, hearts: 0, undos: 0 },
    ]);
  });

  it('throws when too many players for the level', () => {
    const l = lvl('#####\n#@$.#\n#####');
    expect(() => createState(l, 2, 60)).toThrow();
  });
});

describe('step - solo', () => {
  it('moves one cell then waits for cooldown', () => {
    const l = lvl('#######\n#@   $.#\n#######');
    let r = step(l, createState(l, 1, 60), ['right']);
    expect(r.state.players[0]!.x).toBe(2);
    expect(r.events).toEqual([{ type: 'moved', player: 0 }]);
    for (let i = 0; i < WALK_TICKS - 1; i++) {
      r = step(l, r.state, ['right']);
      expect(r.state.players[0]!.x).toBe(2);
      expect(r.events).toEqual([]);
    }
    r = step(l, r.state, ['right']);
    expect(r.state.players[0]!.x).toBe(3);
    expect(r.state.tick).toBe(WALK_TICKS + 1);
  });

  it('wall blocks and turns player', () => {
    const l = lvl('#####\n#@$.#\n#####');
    const r = step(l, createState(l, 1, 60), ['left']);
    const p = r.state.players[0]!;
    expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
    expect(p.facing).toBe('left');
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(p.cooldown).toBe(0);
  });

  it('pushes a box', () => {
    const l = lvl('######\n#@$ .#\n######');
    const r = step(l, facing(createState(l, 1, 60), 'right'), ['right']);
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 1 });
    expect(r.state.boxes[0]).toMatchObject({ x: 3, y: 1 });
    expect(r.events).toEqual([
      { type: 'moved', player: 0 },
      { type: 'pushedBox', player: 0, box: 0 },
    ]);
  });

  it('box against wall does not move', () => {
    const l = lvl('#####\n#.@$#\n#####');
    const r = step(l, facing(createState(l, 1, 60), 'right'), ['right']);
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 1 });
    expect(r.state.boxes[0]).toMatchObject({ x: 3, y: 1 });
    expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
  });

  it('box against box does not move', () => {
    const l = lvl('######\n#@$$.#\n#.   #\n######');
    const r = step(l, facing(createState(l, 1, 60), 'right'), ['right']);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(r.state.boxes[0]).toMatchObject({ x: 2, y: 1 });
    expect(r.state.boxes[1]).toMatchObject({ x: 3, y: 1 });
    expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
  });

  it('boxOnGoal is not emitted when a box slides from one goal to another', () => {
    const l = lvl('#######\n#@*.$ #\n#######');
    const r = step(l, facing(createState(l, 1, 60), 'right'), ['right']);
    expect(r.state.boxes[0]).toMatchObject({ x: 3, y: 1 });
    expect(r.events.map((e) => e.type)).not.toContain('boxOnGoal');
  });

  it('boxOnGoal is emitted when a box reaches a goal from a normal cell', () => {
    const l = lvl('######\n#@$.##\n######');
    const r = step(l, facing(createState(l, 1, 60), 'right'), ['right']);
    expect(r.events).toContainEqual({ type: 'boxOnGoal', box: 0 });
  });

  it('winning', () => {
    const l = lvl('#####\n#@$.#\n#####');
    const r = step(l, facing(createState(l, 1, 60), 'right'), ['right']);
    expect(r.state.status).toBe('won');
    expect(isBoxOnGoal(l, r.state.boxes[0]!)).toBe(true);
    expect(r.events.map((e) => e.type)).toEqual(['moved', 'pushedBox', 'boxOnGoal', 'won']);
    expect(r.events[2]).toEqual({ type: 'boxOnGoal', box: 0 });
    const r2 = step(l, r.state, ['left']);
    expect(r2.state).toEqual(r.state);
    expect(r2.events).toEqual([]);
  });

  it('timer at 20 ticks per second', () => {
    expect(TICK_MS).toBe(50);
    const l = lvl('######\n#@$ .#\n######');
    const s = facing(createState(l, 1, 1), 'right');
    expect(s.ticksLeft).toBe(20);
    const nine = run(l, s, [null], 19);
    expect(nine.state.status).toBe('playing');
    expect(nine.state.ticksLeft).toBe(1);
    const ten = step(l, nine.state, [null]);
    expect(ten.state.status).toBe('lost');
    expect(ten.state.ticksLeft).toBe(0);
    expect(ten.events).toEqual([{ type: 'lost', reason: 'time' }]);

    // Victoire au tick où ticksLeft atteindrait 0 : gagné.
    const l2 = lvl('#####\n#@$.#\n#####');
    const before = run(l2, facing(createState(l2, 1, 1), 'right'), [null], 19).state;
    expect(before.ticksLeft).toBe(1);
    const win = step(l2, before, ['right']);
    expect(win.state.status).toBe('won');
    expect(win.events.map((e) => e.type)).not.toContain('lost');
  });

  it('sans limite : ticksLeft reste null et la partie n’est jamais perdue au temps', () => {
    const l = lvl('######\n#@$ .#\n######');
    const s = createState(l, 1, null);
    expect(s.ticksLeft).toBeNull();
    const r = run(l, s, [null], 5000);
    expect(r.state.status).toBe('playing');
    expect(r.state.ticksLeft).toBeNull();
  });

  it('does not mutate input', () => {
    const l = lvl('######\n#@$ .#\n######');
    const s = createState(l, 1, 60);
    const copy = JSON.parse(JSON.stringify(s)) as GameState;
    step(l, s, ['right']);
    expect(s).toEqual(copy);
  });

  it('heavy box acts normal when not enough players (solo, A)', () => {
    const l = lvl('######\n#@A .#\n######');
    const r = step(l, facing(createState(l, 1, 60), 'right'), ['right']);
    expect(r.state.boxes[0]).toMatchObject({ x: 3, y: 1 });
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 1 });
  });

  it('missing intents are null', () => {
    const l = lvl('######\n#@2$.#\n######');
    const r = step(l, createState(l, 2, 60), []);
    expect(r.events).toEqual([]);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
  });
});

describe('step - coop', () => {
  const open = '#######\n#@2   #\n#$.   #\n#######';

  it('chain moves together', () => {
    const l = lvl(open);
    const r = step(l, facing(createState(l, 2, 60), 'right'), ['right', 'right']);
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 1 });
    expect(pos(r.state, 1)).toEqual({ x: 3, y: 1 });
    expect(r.events).toEqual([
      { type: 'moved', player: 0 },
      { type: 'moved', player: 1 },
    ]);
  });

  it('pushes idle teammate', () => {
    const l = lvl(open);
    const r = step(l, facing(createState(l, 2, 60), 'right', [0]), ['right', null]);
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 1 });
    expect(pos(r.state, 1)).toEqual({ x: 3, y: 1 });
    expect(r.state.players[1]!.cooldown).toBe(4);
    expect(r.state.players[1]!.lastMove).toBe('push');
    expect(r.state.players[1]!.facing).toBe('down');
    expect(r.events).toEqual([
      { type: 'moved', player: 0 },
      { type: 'pushedPlayer', player: 0, target: 1 },
    ]);
  });

  it('cannot push teammate into wall', () => {
    const l = lvl('####\n#@2#\n#$.#\n####');
    const r = step(l, facing(createState(l, 2, 60), 'right'), ['right', null]);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(pos(r.state, 1)).toEqual({ x: 2, y: 1 });
    expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
  });

  it('cannot push teammate into box', () => {
    const l = lvl('#####\n#@2$#\n#.  #\n#####');
    const r = step(l, facing(createState(l, 2, 60), 'right'), ['right', null]);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(pos(r.state, 1)).toEqual({ x: 2, y: 1 });
    expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
  });

  it('cannot push two things', () => {
    // La caisse pourrait avancer si on la poussait directement.
    const l = lvl('#######\n#@2$ .#\n#######');
    const r = step(l, facing(createState(l, 2, 60), 'right'), ['right', null]);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(pos(r.state, 1)).toEqual({ x: 2, y: 1 });
    expect(r.state.boxes[0]).toMatchObject({ x: 3, y: 1 });
    expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
  });

  it('teammate moving another way blocks', () => {
    const l = lvl('######\n#    #\n#@2  #\n#$.  #\n######');
    const r = step(l, facing(createState(l, 2, 60), 'right'), ['right', 'up']);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 2 });
    expect(pos(r.state, 1)).toEqual({ x: 2, y: 1 });
    expect(r.events).toEqual([
      { type: 'blocked', player: 0 },
      { type: 'moved', player: 1 },
    ]);
  });

  it('same target cell cancels both', () => {
    const l = lvl('#######\n#@ 2  #\n#$.   #\n#######');
    const r = step(l, createState(l, 2, 60), ['right', 'left']);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(pos(r.state, 1)).toEqual({ x: 3, y: 1 });
    expect(r.events).toEqual([
      { type: 'blocked', player: 0 },
      { type: 'blocked', player: 1 },
    ]);
  });

  it('facing swap cancels', () => {
    const l = lvl(open);
    const r = step(l, createState(l, 2, 60), ['right', 'left']);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(pos(r.state, 1)).toEqual({ x: 2, y: 1 });
    expect(r.state.players[0]!.facing).toBe('right');
    expect(r.state.players[1]!.facing).toBe('left');
  });

  it('pushed box and player cannot land on the same cell', () => {
    // J1 pousse la caisse vers (3,2) ; J2 descend vers (3,2).
    const l = lvl('#######\n#  2  #\n#@$  .#\n#     #\n#######');
    const r = step(l, facing(createState(l, 2, 60), 'right'), ['right', 'down']);
    expect(r.state.boxes[0]).toMatchObject({ x: 2, y: 2 });
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 2 });
    expect(pos(r.state, 1)).toEqual({ x: 3, y: 1 });
  });

  it('two chains pushing the same idle player both fail', () => {
    // J3 immobile en (2,2) ; J1 le pousse vers la droite, J2 vers le haut.
    const l = lvl('######\n#    #\n#@3  #\n# 2  #\n#$.  #\n######');
    const r = step(l, createState(l, 3, 60), ['right', 'up', null]);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 2 });
    expect(pos(r.state, 1)).toEqual({ x: 2, y: 3 });
    expect(pos(r.state, 2)).toEqual({ x: 2, y: 2 });
  });

  it('dead players are ghosts', () => {
    const l = lvl(open);
    const s = createState(l, 2, 60);
    s.players[1]!.alive = false;
    const r = step(l, s, ['right', 'right']);
    // J1 traverse la case du fantôme ; le fantôme ne bouge pas (intention ignorée).
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 1 });
    expect(pos(r.state, 1)).toEqual({ x: 2, y: 1 });
    expect(r.events).toEqual([{ type: 'moved', player: 0 }]);
  });

  it('heavy box needs two aligned players', () => {
    const l = lvl('########\n#2     #\n#@A   .#\n########');
    const r1 = step(l, facing(createState(l, 2, 60), 'right'), ['right', null]);
    expect(r1.state.boxes[0]).toMatchObject({ x: 2, y: 2 });
    expect(r1.events).toEqual([{ type: 'blocked', player: 0 }]);

    const l2 = lvl('########\n#@2A  .#\n########');
    const r2 = step(l2, facing(createState(l2, 2, 60), 'right'), ['right', 'right']);
    expect(r2.state.boxes[0]).toMatchObject({ x: 4, y: 1 });
    expect(pos(r2.state, 0)).toEqual({ x: 2, y: 1 });
    expect(pos(r2.state, 1)).toEqual({ x: 3, y: 1 });
    expect(r2.events).toEqual([
      { type: 'moved', player: 0 },
      { type: 'moved', player: 1 },
      { type: 'pushedBox', player: 1, box: 0 },
    ]);
  });

  it('heavy box acts normal when not enough players (B with 2 players)', () => {
    const l = lvl('#######\n#2    #\n#@B  .#\n#######');
    const s = facing(createState(l, 2, 60), 'right');
    expect(effectiveWeight(s.boxes[0]!, 2)).toBe(1);
    const r = step(l, s, ['right', null]);
    expect(r.state.boxes[0]).toMatchObject({ x: 3, y: 2 });
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 2 });
  });

  it('player order does not matter', () => {
    // Mêmes scènes, rôles de J1 et J2 échangés.
    const a = lvl('#######\n#@2   #\n#$.   #\n#######');
    const b = lvl('#######\n#2@   #\n#$.   #\n#######');
    const ra = step(a, facing(createState(a, 2, 60), 'right'), ['right', null]);
    const rb = step(b, facing(createState(b, 2, 60), 'right'), [null, 'right']);
    expect(pos(rb.state, 1)).toEqual(pos(ra.state, 0));
    expect(pos(rb.state, 0)).toEqual(pos(ra.state, 1));
    expect(rb.events).toEqual([
      { type: 'moved', player: 1 },
      { type: 'pushedPlayer', player: 1, target: 0 },
    ]);

    const c = lvl('########\n#@2A  .#\n########');
    const d = lvl('########\n#2@A  .#\n########');
    const rc = step(c, facing(createState(c, 2, 60), 'right'), ['right', 'right']);
    const rd = step(d, facing(createState(d, 2, 60), 'right'), ['right', 'right']);
    expect(rd.state.boxes).toEqual(rc.state.boxes);
    expect(pos(rd.state, 0)).toEqual(pos(rc.state, 1));
    expect(pos(rd.state, 1)).toEqual(pos(rc.state, 0));
  });
});

describe('step - 8 directions', () => {
  const open5 = '#######\n#@    #\n#     #\n#     #\n#$.   #\n#######';

  it('exposes the 8 directions and the delays', () => {
    expect(DIRS).toEqual(['up', 'down', 'left', 'right', 'upLeft', 'upRight', 'downLeft', 'downRight']);
    expect(DIRS.filter(isDiagonal)).toEqual(['upLeft', 'upRight', 'downLeft', 'downRight']);
    expect(WALK_TICKS).toBe(3);
    expect(DIAGONAL_TICKS).toBe(4);
    expect(PUSH_TICKS).toBe(4);
  });

  it('diagonal walk', () => {
    const l = lvl(open5);
    const r = step(l, createState(l, 1, 60), ['downRight']);
    const p = r.state.players[0]!;
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 2 });
    expect(p.lastMove).toBe('diagonal');
    expect(p.cooldown).toBe(4);
    expect(p.facing).toBe('downRight');
    expect(r.events).toEqual([{ type: 'moved', player: 0 }]);
  });

  it('every diagonal moves by one cell on each axis', () => {
    const l = lvl('#######\n#     #\n#  @  #\n#     #\n#$.   #\n#######');
    const expected: Record<string, { x: number; y: number }> = {
      upLeft: { x: 2, y: 1 },
      upRight: { x: 4, y: 1 },
      downLeft: { x: 2, y: 3 },
      downRight: { x: 4, y: 3 },
    };
    for (const d of DIRS.filter(isDiagonal)) {
      const r = step(l, createState(l, 1, 60), [d]);
      expect(pos(r.state, 0), d).toEqual(expected[d]);
    }
  });

  it('diagonal refused when cutting a corner', () => {
    // Mur en (2,1), à droite du joueur.
    const wall = lvl('######\n#@#  #\n#    #\n#$.  #\n######');
    const r1 = step(wall, createState(wall, 1, 60), ['downRight']);
    expect(r1.events).toEqual([{ type: 'blocked', player: 0 }]);
    expect(pos(r1.state, 0)).toEqual({ x: 1, y: 1 });
    expect(r1.state.players[0]!.cooldown).toBe(0);
    expect(r1.state.players[0]!.lastMove).toBeNull();
    expect(r1.state.players[0]!.facing).toBe('downRight');
    // Caisse en (1,2), sous le joueur.
    const box = lvl('######\n#@   #\n#$   #\n#  . #\n######');
    const r2 = step(box, createState(box, 1, 60), ['downRight']);
    expect(r2.events).toEqual([{ type: 'blocked', player: 0 }]);
    expect(pos(r2.state, 0)).toEqual({ x: 1, y: 1 });
    expect(r2.state.boxes[0]).toMatchObject({ x: 1, y: 2 });
  });

  it('diagonal refused when an orthogonal neighbour holds a player at tick start', () => {
    const l = lvl('######\n#@2  #\n#    #\n#$.  #\n######');
    // J2 s'en va pendant ce tick, mais la vérification porte sur l'instantané du début.
    const r = step(l, createState(l, 2, 60), ['downRight', 'right']);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(pos(r.state, 1)).toEqual({ x: 3, y: 1 });
  });

  it('diagonal never pushes', () => {
    const l = lvl('######\n#@   #\n# $  #\n#   .#\n######');
    const r = step(l, createState(l, 1, 60), ['downRight']);
    expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(r.state.boxes[0]).toMatchObject({ x: 2, y: 2 });
  });

  it('diagonal never pushes an idle teammate', () => {
    const l = lvl('######\n#@   #\n# 2  #\n#$.  #\n######');
    const r = step(l, createState(l, 2, 60), ['downRight', null]);
    expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(pos(r.state, 1)).toEqual({ x: 2, y: 2 });
  });

  it('diagonal between two diagonal boxes refused', () => {
    const l = lvl('######\n#@$  #\n#$   #\n#  ..#\n######');
    const r = step(l, createState(l, 1, 60), ['downRight']);
    expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
  });

  it('walk vs push delays', () => {
    const walk = lvl(open5);
    const w = step(walk, facing(createState(walk, 1, 60), 'right'), ['right']).state.players[0]!;
    expect(w.cooldown).toBe(3);
    expect(w.lastMove).toBe('walk');

    const push = lvl('######\n#@$ .#\n######');
    const p = step(push, facing(createState(push, 1, 60), 'right'), ['right']).state.players[0]!;
    expect(p.cooldown).toBe(4);
    expect(p.lastMove).toBe('push');

    // Chaîne J1→J2 dont la tête pousse J3 immobile : tous en « push ».
    const team = lvl('#######\n#@23  #\n#$.   #\n#######');
    const t = step(team, facing(createState(team, 3, 60), 'right'), ['right', 'right', null]).state;
    expect(t.players.map((pl) => pl.x)).toEqual([2, 3, 4]);
    for (const pl of t.players) {
      expect(pl.cooldown).toBe(4);
      expect(pl.lastMove).toBe('push');
    }

    // Chaîne de deux qui pousse une caisse lourde : tous les membres en « push ».
    const heavy = lvl('########\n#@2A  .#\n########');
    const h = step(heavy, facing(createState(heavy, 2, 60), 'right'), ['right', 'right']).state;
    for (const pl of h.players) {
      expect(pl.cooldown).toBe(4);
      expect(pl.lastMove).toBe('push');
    }
  });

  it('blocked actor keeps its lastMove', () => {
    const l = lvl('####\n#@ #\n#$.#\n####');
    let s = step(l, createState(l, 1, 60), ['right']).state;
    expect(s.players[0]!.lastMove).toBe('walk');
    while (s.players[0]!.cooldown > 0) s = step(l, s, [null]).state;
    const r = step(l, s, ['right']);
    expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
    expect(r.state.players[0]!.lastMove).toBe('walk');
  });

  it('diagonal conflicts', () => {
    // J1 (1,1) en downRight → (2,2) ; J2 (2,3) en up → (2,2).
    const l = lvl('######\n#@   #\n#    #\n# 2  #\n#$.  #\n######');
    const r = step(l, createState(l, 2, 60), ['downRight', 'up']);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(pos(r.state, 1)).toEqual({ x: 2, y: 3 });
    expect(r.events).toEqual([
      { type: 'blocked', player: 0 },
      { type: 'blocked', player: 1 },
    ]);
  });

  it('diagonal and a pushed box aiming at the same cell both fail', () => {
    // J2 pousse la caisse de (3,2) vers (2,2) ; J1 vise (2,2) en diagonale.
    const l = lvl('######\n#@   #\n#  $2#\n#.   #\n######');
    const r = step(l, facing(createState(l, 2, 60), 'left'), ['downRight', 'left']);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(r.state.boxes[0]).toMatchObject({ x: 3, y: 2 });
    expect(pos(r.state, 1)).toEqual({ x: 4, y: 2 });
  });

  it('diagonal into a cell occupied at tick start fails even if its occupant leaves', () => {
    // J2 (2,2) part à droite ; J1 (1,1) vise (2,2) en diagonale : refusé (instantané).
    const l = lvl('######\n#@   #\n# 2  #\n#$.  #\n######');
    const r = step(l, createState(l, 2, 60), ['downRight', 'right']);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(pos(r.state, 1)).toEqual({ x: 3, y: 2 });
  });

  it('orthogonal mover is still blocked by a teammate leaving diagonally', () => {
    // J2 (2,2) part en diagonale vers (3,3) ; J1 (1,2) avance vers la droite : refusé
    // (même règle que « teammate moving another way blocks »).
    const l = lvl('######\n#    #\n#@2  #\n#    #\n#$.  #\n######');
    const r = step(l, facing(createState(l, 2, 60), 'right'), ['right', 'downRight']);
    expect(pos(r.state, 1)).toEqual({ x: 3, y: 3 });
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 2 });
    expect(r.events).toEqual([
      { type: 'blocked', player: 0 },
      { type: 'moved', player: 1 },
    ]);
  });
});

describe('step - se tourner avant de pousser', () => {
  it('un appui unique vers une caisse tourne sans bouger', () => {
    expect(TURN_TICKS).toBe(3);
    const l = lvl('######\n#@$ .#\n######');
    const r = step(l, createState(l, 1, 60), ['right']);
    const p = r.state.players[0]!;
    expect(r.events).toEqual([{ type: 'turned', player: 0 }]);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(r.state.boxes[0]).toMatchObject({ x: 2, y: 1 });
    expect(p.facing).toBe('right');
    expect(p.cooldown).toBe(TURN_TICKS);
    expect(p.lastMove).toBeNull();
    // Touche relâchée : rien ne bouge ensuite.
    const after = run(l, r.state, [null], 10).state;
    expect(pos(after, 0)).toEqual({ x: 1, y: 1 });
    expect(after.boxes[0]).toMatchObject({ x: 2, y: 1 });
  });

  it('une touche maintenue pousse après TURN_TICKS', () => {
    const l = lvl('######\n#@$ .#\n######');
    let r = step(l, createState(l, 1, 60), ['right']);
    for (let i = 0; i < TURN_TICKS - 1; i++) {
      r = step(l, r.state, ['right']);
      expect(r.events).toEqual([]);
      expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    }
    r = step(l, r.state, ['right']);
    expect(r.events).toEqual([
      { type: 'moved', player: 0 },
      { type: 'pushedBox', player: 0, box: 0 },
    ]);
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 1 });
    expect(r.state.boxes[0]).toMatchObject({ x: 3, y: 1 });
    expect(r.state.tick).toBe(TURN_TICKS + 1);
  });

  it('déjà tourné : pousse tout de suite', () => {
    const l = lvl('######\n#@$ .#\n######');
    const r = step(l, facing(createState(l, 1, 60), 'right'), ['right']);
    expect(r.events.map((e) => e.type)).toEqual(['moved', 'pushedBox']);
    expect(r.state.boxes[0]).toMatchObject({ x: 3, y: 1 });
  });

  it("vers un coéquipier : tourne d'abord, puis pousse", () => {
    const l = lvl('#######\n#@2   #\n#$.   #\n#######');
    const r = step(l, createState(l, 2, 60), ['right', null]);
    expect(r.events).toEqual([{ type: 'turned', player: 0 }]);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(pos(r.state, 1)).toEqual({ x: 2, y: 1 });
    const r2 = run(l, r.state, ['right', null], TURN_TICKS);
    expect(r2.events).toEqual([
      { type: 'moved', player: 0 },
      { type: 'pushedPlayer', player: 0, target: 1 },
    ]);
    expect(pos(r2.state, 1)).toEqual({ x: 3, y: 1 });
  });

  it('la marche vers une case libre et le blocage contre un mur ne changent pas', () => {
    const l = lvl('######\n#@   #\n#$.  #\n######');
    const walk = step(l, createState(l, 1, 60), ['right']);
    expect(walk.events).toEqual([{ type: 'moved', player: 0 }]);
    expect(walk.state.players[0]!.cooldown).toBe(WALK_TICKS);
    const wall = step(l, createState(l, 1, 60), ['up']);
    expect(wall.events).toEqual([{ type: 'blocked', player: 0 }]);
    expect(wall.state.players[0]!.cooldown).toBe(0);
    expect(wall.state.players[0]!.facing).toBe('up');
  });

  it('la diagonale ne tourne jamais', () => {
    const l = lvl('######\n#@   #\n# $  #\n#   .#\n######');
    const r = step(l, createState(l, 1, 60), ['downRight']);
    expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
    expect(r.state.players[0]!.cooldown).toBe(0);
  });

  it('caisse lourde : deux joueurs déjà tournés poussent', () => {
    const l = lvl('########\n#@2A  .#\n########');
    const r = step(l, facing(createState(l, 2, 60), 'right'), ['right', 'right']);
    expect(r.state.boxes[0]).toMatchObject({ x: 4, y: 1 });
    expect(r.events.map((e) => e.type)).toEqual(['moved', 'moved', 'pushedBox']);
  });

  it('caisse lourde : la tête non tournée se tourne, la queue est bloquée derrière elle', () => {
    const l = lvl('########\n#@2A  .#\n########');
    const s = facing(createState(l, 2, 60), 'right', [0]);
    const r = step(l, s, ['right', 'right']);
    expect(r.state.boxes[0]).toMatchObject({ x: 3, y: 1 });
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(pos(r.state, 1)).toEqual({ x: 2, y: 1 });
    expect(r.events).toEqual([
      { type: 'blocked', player: 0 },
      { type: 'turned', player: 1 },
    ]);
  });

  it('un joueur qui se tourne ne peut pas être poussé', () => {
    // J1 (déjà tourné) pousse vers la droite ; J2 se tourne vers la caisse au-dessus de lui.
    const l = lvl('#######\n# $   #\n#@2   #\n#.    #\n#######');
    const s = facing(createState(l, 2, 60), 'right', [0]);
    const r = step(l, s, ['right', 'up']);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 2 });
    expect(pos(r.state, 1)).toEqual({ x: 2, y: 2 });
    expect(r.events).toEqual([
      { type: 'blocked', player: 0 },
      { type: 'turned', player: 1 },
    ]);
  });

  it("le résultat ne dépend pas de l'ordre des joueurs", () => {
    const a = lvl('########\n#@2A  .#\n########');
    const b = lvl('########\n#2@A  .#\n########');
    const ra = step(a, facing(createState(a, 2, 60), 'right', [0]), ['right', 'right']);
    const rb = step(b, facing(createState(b, 2, 60), 'right', [1]), ['right', 'right']);
    expect(pos(rb.state, 1)).toEqual(pos(ra.state, 0));
    expect(pos(rb.state, 0)).toEqual(pos(ra.state, 1));
    expect(rb.state.boxes).toEqual(ra.state.boxes);
    expect(rb.events).toEqual([
      { type: 'turned', player: 0 },
      { type: 'blocked', player: 1 },
    ]);
  });
});

describe('canStillWin', () => {
  it('false when not enough living players for a heavy box', () => {
    const l = lvl('######\n#@2A.#\n######');
    const s = createState(l, 2, 60);
    expect(canStillWin(l, s)).toBe(true);
    s.players[1]!.alive = false;
    expect(canStillWin(l, s)).toBe(false);
  });

  it('true when the heavy box is already on a goal', () => {
    const l = lvl('#####\n#@2a#\n#####');
    const s = createState(l, 2, 60);
    s.players[1]!.alive = false;
    expect(canStillWin(l, s)).toBe(true);
  });
});
