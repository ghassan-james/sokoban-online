import { describe, expect, it } from 'vitest';
import {
  canStillWin,
  createState,
  effectiveWeight,
  isBoxOnGoal,
  parseLevel,
  step,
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

describe('createState', () => {
  it('builds initial state', () => {
    const l = lvl('######\n#@2$.#\n######');
    const s = createState(l, 2, 60);
    expect(s.tick).toBe(0);
    expect(s.ticksLeft).toBe(600);
    expect(s.status).toBe('playing');
    expect(s.playerCount).toBe(2);
    expect(s.boxes).toEqual([{ id: 0, x: 3, y: 1, weight: 1 }]);
    expect(s.players).toEqual([
      { id: 0, x: 1, y: 1, alive: true, facing: 'down', cooldown: 0 },
      { id: 1, x: 2, y: 1, alive: true, facing: 'down', cooldown: 0 },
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
    r = step(l, r.state, ['right']);
    expect(r.state.players[0]!.x).toBe(2);
    expect(r.events).toEqual([]);
    r = step(l, r.state, ['right']);
    expect(r.state.players[0]!.x).toBe(3);
    expect(r.state.tick).toBe(3);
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
    const r = step(l, createState(l, 1, 60), ['right']);
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 1 });
    expect(r.state.boxes[0]).toMatchObject({ x: 3, y: 1 });
    expect(r.events).toEqual([
      { type: 'moved', player: 0 },
      { type: 'pushedBox', player: 0, box: 0 },
    ]);
  });

  it('box against wall does not move', () => {
    const l = lvl('#####\n#.@$#\n#####');
    const r = step(l, createState(l, 1, 60), ['right']);
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 1 });
    expect(r.state.boxes[0]).toMatchObject({ x: 3, y: 1 });
    expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
  });

  it('box against box does not move', () => {
    const l = lvl('######\n#@$$.#\n#.   #\n######');
    const r = step(l, createState(l, 1, 60), ['right']);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(r.state.boxes[0]).toMatchObject({ x: 2, y: 1 });
    expect(r.state.boxes[1]).toMatchObject({ x: 3, y: 1 });
    expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
  });

  it('winning', () => {
    const l = lvl('#####\n#@$.#\n#####');
    const r = step(l, createState(l, 1, 60), ['right']);
    expect(r.state.status).toBe('won');
    expect(isBoxOnGoal(l, r.state.boxes[0]!)).toBe(true);
    expect(r.events.map((e) => e.type)).toEqual(['moved', 'pushedBox', 'boxOnGoal', 'won']);
    expect(r.events[2]).toEqual({ type: 'boxOnGoal', box: 0 });
    const r2 = step(l, r.state, ['left']);
    expect(r2.state).toEqual(r.state);
    expect(r2.events).toEqual([]);
  });

  it('timer', () => {
    const l = lvl('######\n#@$ .#\n######');
    const s = createState(l, 1, 1);
    expect(s.ticksLeft).toBe(10);
    const nine = run(l, s, [null], 9);
    expect(nine.state.status).toBe('playing');
    expect(nine.state.ticksLeft).toBe(1);
    const ten = step(l, nine.state, [null]);
    expect(ten.state.status).toBe('lost');
    expect(ten.state.ticksLeft).toBe(0);
    expect(ten.events).toEqual([{ type: 'lost', reason: 'time' }]);

    // Victoire au tick où ticksLeft atteindrait 0 : gagné.
    const l2 = lvl('#####\n#@$.#\n#####');
    const before = run(l2, createState(l2, 1, 1), [null], 9).state;
    expect(before.ticksLeft).toBe(1);
    const win = step(l2, before, ['right']);
    expect(win.state.status).toBe('won');
    expect(win.events.map((e) => e.type)).not.toContain('lost');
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
    const r = step(l, createState(l, 1, 60), ['right']);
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
    const r = step(l, createState(l, 2, 60), ['right', 'right']);
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 1 });
    expect(pos(r.state, 1)).toEqual({ x: 3, y: 1 });
    expect(r.events).toEqual([
      { type: 'moved', player: 0 },
      { type: 'moved', player: 1 },
    ]);
  });

  it('pushes idle teammate', () => {
    const l = lvl(open);
    const r = step(l, createState(l, 2, 60), ['right', null]);
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 1 });
    expect(pos(r.state, 1)).toEqual({ x: 3, y: 1 });
    expect(r.state.players[1]!.cooldown).toBe(2);
    expect(r.state.players[1]!.facing).toBe('down');
    expect(r.events).toEqual([
      { type: 'moved', player: 0 },
      { type: 'pushedPlayer', player: 0, target: 1 },
    ]);
  });

  it('cannot push teammate into wall', () => {
    const l = lvl('####\n#@2#\n#$.#\n####');
    const r = step(l, createState(l, 2, 60), ['right', null]);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(pos(r.state, 1)).toEqual({ x: 2, y: 1 });
    expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
  });

  it('cannot push teammate into box', () => {
    const l = lvl('#####\n#@2$#\n#.  #\n#####');
    const r = step(l, createState(l, 2, 60), ['right', null]);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(pos(r.state, 1)).toEqual({ x: 2, y: 1 });
    expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
  });

  it('cannot push two things', () => {
    // La caisse pourrait avancer si on la poussait directement.
    const l = lvl('#######\n#@2$ .#\n#######');
    const r = step(l, createState(l, 2, 60), ['right', null]);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(pos(r.state, 1)).toEqual({ x: 2, y: 1 });
    expect(r.state.boxes[0]).toMatchObject({ x: 3, y: 1 });
    expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
  });

  it('teammate moving another way blocks', () => {
    const l = lvl('######\n#    #\n#@2  #\n#$.  #\n######');
    const r = step(l, createState(l, 2, 60), ['right', 'up']);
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
    const r = step(l, createState(l, 2, 60), ['right', 'down']);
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
    const r1 = step(l, createState(l, 2, 60), ['right', null]);
    expect(r1.state.boxes[0]).toMatchObject({ x: 2, y: 2 });
    expect(r1.events).toEqual([{ type: 'blocked', player: 0 }]);

    const l2 = lvl('########\n#@2A  .#\n########');
    const r2 = step(l2, createState(l2, 2, 60), ['right', 'right']);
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
    const s = createState(l, 2, 60);
    expect(effectiveWeight(s.boxes[0]!, 2)).toBe(1);
    const r = step(l, s, ['right', null]);
    expect(r.state.boxes[0]).toMatchObject({ x: 3, y: 2 });
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 2 });
  });

  it('player order does not matter', () => {
    // Mêmes scènes, rôles de J1 et J2 échangés.
    const a = lvl('#######\n#@2   #\n#$.   #\n#######');
    const b = lvl('#######\n#2@   #\n#$.   #\n#######');
    const ra = step(a, createState(a, 2, 60), ['right', null]);
    const rb = step(b, createState(b, 2, 60), [null, 'right']);
    expect(pos(rb.state, 1)).toEqual(pos(ra.state, 0));
    expect(pos(rb.state, 0)).toEqual(pos(ra.state, 1));
    expect(rb.events).toEqual([
      { type: 'moved', player: 1 },
      { type: 'pushedPlayer', player: 1, target: 0 },
    ]);

    const c = lvl('########\n#@2A  .#\n########');
    const d = lvl('########\n#2@A  .#\n########');
    const rc = step(c, createState(c, 2, 60), ['right', 'right']);
    const rd = step(d, createState(d, 2, 60), ['right', 'right']);
    expect(rd.state.boxes).toEqual(rc.state.boxes);
    expect(pos(rd.state, 0)).toEqual(pos(rc.state, 1));
    expect(pos(rd.state, 1)).toEqual(pos(rc.state, 0));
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
