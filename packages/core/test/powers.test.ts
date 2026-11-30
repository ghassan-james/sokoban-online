import { describe, expect, it } from 'vitest';
import {
  createState,
  isPowerId,
  levelCharges,
  parseLevel,
  parsePowers,
  POWER_IDS,
  PUSH_TICKS,
  step,
  unlockedPowers,
} from '@sokoban/core';
import type { Dir, GameState, LevelDef, PowerId, WorldId } from '@sokoban/core';

const ALL: PowerId[] = ['aimant', 'double', 'teleport'];

const lvl = (grid: string, world: WorldId = 'classique', extra = ''): LevelDef =>
  parseLevel('t', `name: t\nworld: ${world}\n${extra}---\n` + grid);

/** État avec tous les pouvoirs débloqués et des charges fixées pour chaque joueur. */
const withCharges = (s: GameState, charges: Partial<Record<PowerId, number>>): GameState => ({
  ...s,
  players: s.players.map((p) => ({ ...p, charges: { ...p.charges, ...charges } })),
});

const facing = (s: GameState, d: Dir, ids?: number[]): GameState => ({
  ...s,
  players: s.players.map((p) => (ids === undefined || ids.includes(p.id) ? { ...p, facing: d } : p)),
});

/** Solo prêt à utiliser un pouvoir : 1 charge de chaque, regard vers la droite. */
const solo = (grid: string): { l: LevelDef; s: GameState } => {
  const l = lvl(grid);
  const s = facing(withCharges(createState(l, 1, 60, ALL), { aimant: 1, double: 1, teleport: 1 }), 'right');
  return { l, s };
};

const pos = (s: GameState, i: number) => ({ x: s.players[i]!.x, y: s.players[i]!.y });
const boxPos = (s: GameState, i: number) => ({ x: s.boxes[i]!.x, y: s.boxes[i]!.y });

describe('pouvoirs : déblocage et charges', () => {
  it('se débloquent en atteignant la Prairie, le Volcan et le Ciel', () => {
    expect(POWER_IDS).toEqual(['aimant', 'double', 'teleport']);
    expect(unlockedPowers(1)).toEqual([]);
    expect(unlockedPowers(20)).toEqual([]);
    expect(unlockedPowers(21)).toEqual(['aimant']);
    expect(unlockedPowers(60)).toEqual(['aimant']);
    expect(unlockedPowers(61)).toEqual(['aimant', 'double']);
    expect(unlockedPowers(100)).toEqual(['aimant', 'double']);
    expect(unlockedPowers(101)).toEqual(['aimant', 'double', 'teleport']);
    expect(unlockedPowers(140)).toEqual(['aimant', 'double', 'teleport']);
  });

  it('charges par défaut selon le monde du niveau', () => {
    const g = '#####\n#@$.#\n#####';
    expect(levelCharges(lvl(g, 'classique'))).toEqual({ aimant: 0, double: 0, teleport: 0 });
    expect(levelCharges(lvl(g, 'prairie'))).toEqual({ aimant: 2, double: 0, teleport: 0 });
    expect(levelCharges(lvl(g, 'canyon'))).toEqual({ aimant: 2, double: 0, teleport: 0 });
    expect(levelCharges(lvl(g, 'volcan'))).toEqual({ aimant: 2, double: 1, teleport: 0 });
    expect(levelCharges(lvl(g, 'glace'))).toEqual({ aimant: 2, double: 1, teleport: 0 });
    expect(levelCharges(lvl(g, 'ciel'))).toEqual({ aimant: 2, double: 1, teleport: 1 });
    expect(levelCharges(lvl(g, 'espace'))).toEqual({ aimant: 2, double: 1, teleport: 1 });
  });

  it("l'en-tête powers: remplace les charges par défaut", () => {
    const l = lvl('#####\n#@$.#\n#####', 'ciel', 'powers: aimant=3 double=0\n');
    expect(l.powers).toEqual({ aimant: 3, double: 0 });
    expect(levelCharges(l)).toEqual({ aimant: 3, double: 0, teleport: 1 });
    const c = lvl('#####\n#@$.#\n#####', 'classique', 'powers: teleport=2\n');
    expect(levelCharges(c)).toEqual({ aimant: 0, double: 0, teleport: 2 });
  });

  it("l'en-tête powers: refuse les valeurs invalides", () => {
    const g = '#####\n#@$.#\n#####';
    expect(() => lvl(g, 'prairie', 'powers: aimant\n')).toThrow();
    expect(() => lvl(g, 'prairie', 'powers: vol=1\n')).toThrow();
    expect(() => lvl(g, 'prairie', 'powers: aimant=-1\n')).toThrow();
    expect(() => lvl(g, 'prairie', 'powers: aimant=x\n')).toThrow();
    expect(() => lvl(g, 'prairie', 'powers: aimant=1 aimant=2\n')).toThrow();
  });

  it('createState donne à chaque joueur les charges des pouvoirs débloqués seulement', () => {
    const l = lvl('######\n#@2$.#\n######', 'ciel');
    const s = createState(l, 2, 60, ['aimant', 'double']);
    for (const p of s.players) expect(p.charges).toEqual({ aimant: 2, double: 1, teleport: 0 });
    expect(s.players[0]!.charges).not.toBe(s.players[1]!.charges);
    const none = createState(l, 1, 60);
    expect(none.players[0]!.charges).toEqual({ aimant: 0, double: 0, teleport: 0 });
  });
});

describe('pouvoirs : gant aimant', () => {
  it('tire la caisse en reculant d’une case', () => {
    const { l, s } = solo('#######\n# @$ .#\n#######');
    const r = step(l, s, [null], ['aimant']);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(boxPos(r.state, 0)).toEqual({ x: 2, y: 1 });
    expect(r.state.players[0]!.facing).toBe('right');
    expect(r.state.players[0]!.charges.aimant).toBe(0);
    expect(r.state.players[0]!.cooldown).toBe(PUSH_TICKS);
    expect(r.events).toEqual([{ type: 'powerUsed', player: 0, power: 'aimant' }]);
  });

  it('échoue sans caisse devant, ou sans place derrière, sans consommer de charge', () => {
    for (const grid of ['#######\n# @ $.#\n#######', '#######\n#@$  .#\n#######', '#######\n#$@$..#\n#######']) {
      const { l, s } = solo(grid);
      const r = step(l, s, [null], ['aimant']);
      expect(pos(r.state, 0)).toEqual(pos(s, 0));
      expect(r.state.boxes).toEqual(s.boxes);
      expect(r.state.players[0]!.charges.aimant).toBe(1);
      expect(r.state.players[0]!.cooldown).toBe(0);
      expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
    }
  });

  it('pose la caisse sur un objectif et gagne', () => {
    const { l, s } = solo('######\n# +$#\n######');
    const r = step(l, s, [null], ['aimant']);
    expect(r.state.status).toBe('won');
    expect(r.events).toEqual([
      { type: 'powerUsed', player: 0, power: 'aimant' },
      { type: 'boxOnGoal', box: 0 },
      { type: 'won' },
    ]);
  });
});

describe('pouvoirs : poussée double', () => {
  it('pousse deux caisses alignées, le joueur avance', () => {
    const { l, s } = solo('########\n#@$$ ..#\n########');
    const r = step(l, s, [null], ['double']);
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 1 });
    expect(boxPos(r.state, 0)).toEqual({ x: 3, y: 1 });
    expect(boxPos(r.state, 1)).toEqual({ x: 4, y: 1 });
    expect(r.state.players[0]!.charges.double).toBe(0);
    expect(r.events).toEqual([{ type: 'powerUsed', player: 0, power: 'double' }]);
  });

  it('les caisses lourdes comptent comme normales', () => {
    const l = lvl('########\n#@2AA..#\n########');
    const s0 = facing(withCharges(createState(l, 2, 60, ALL), { double: 1 }), 'right');
    // Le joueur 2 est devant les caisses : il agit seul.
    const r = step(l, s0, [null, null], [null, 'double']);
    expect(pos(r.state, 1)).toEqual({ x: 3, y: 1 });
    expect(boxPos(r.state, 0)).toEqual({ x: 4, y: 1 });
    expect(boxPos(r.state, 1)).toEqual({ x: 5, y: 1 });
  });

  it('échoue avec une seule caisse, ou sans place après la seconde', () => {
    const grids = ['########\n#@$   .#\n########', '########\n#@$$#..#\n########', '#########\n#@$$$...#\n#########'];
    for (const grid of grids) {
      const { l, s } = solo(grid);
      const r = step(l, s, [null], ['double']);
      expect(r.state.boxes).toEqual(s.boxes);
      expect(r.state.players[0]!.charges.double).toBe(1);
      expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
    }
  });
});

describe('pouvoirs : téléporteur', () => {
  it('échange sa place avec la première caisse vue en ligne droite', () => {
    const { l, s } = solo('########\n#@   $.#\n########');
    const r = step(l, s, [null], ['teleport']);
    expect(pos(r.state, 0)).toEqual({ x: 5, y: 1 });
    expect(boxPos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(r.state.players[0]!.charges.teleport).toBe(0);
    expect(r.events).toEqual([{ type: 'powerUsed', player: 0, power: 'teleport' }]);
  });

  it('voit à travers les joueurs, pas à travers les murs', () => {
    const l = lvl('#########\n#@ 2 $ .#\n#########');
    const s = facing(withCharges(createState(l, 2, 60, ALL), { teleport: 1 }), 'right');
    const r = step(l, s, [null, null], ['teleport', null]);
    expect(pos(r.state, 0)).toEqual({ x: 5, y: 1 });
    expect(boxPos(r.state, 0)).toEqual({ x: 1, y: 1 });

    const w = solo('#########\n#@ # $ .#\n#########');
    const rw = step(w.l, w.s, [null], ['teleport']);
    expect(pos(rw.state, 0)).toEqual({ x: 1, y: 1 });
    expect(rw.events).toEqual([{ type: 'blocked', player: 0 }]);
  });

  it('ne prend que la première caisse', () => {
    const { l, s } = solo('#########\n#@ $ $..#\n#########');
    const r = step(l, s, [null], ['teleport']);
    expect(pos(r.state, 0)).toEqual({ x: 3, y: 1 });
    expect(boxPos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(boxPos(r.state, 1)).toEqual({ x: 5, y: 1 });
  });
});

describe('pouvoirs : règles communes', () => {
  it('sans charge, rien ne se passe', () => {
    const { l, s } = solo('#######\n# @$ .#\n#######');
    const empty = withCharges(s, { aimant: 0 });
    const r = step(l, empty, [null], ['aimant']);
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 1 });
    expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
  });

  it('pendant la recharge, le pouvoir est ignoré (pas consommé)', () => {
    const { l, s } = solo('#######\n# @$ .#\n#######');
    const busy = { ...s, players: s.players.map((p) => ({ ...p, cooldown: 2 })) };
    const r = step(l, busy, [null], ['aimant']);
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 1 });
    expect(r.state.players[0]!.charges.aimant).toBe(1);
    expect(r.events).toEqual([]);
  });

  it('le pouvoir passe avant la direction du même tick', () => {
    const { l, s } = solo('#######\n# @$ .#\n#######');
    const r = step(l, s, ['right'], ['aimant']);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(boxPos(r.state, 0)).toEqual({ x: 2, y: 1 });
  });

  it('échoue si le joueur regarde en diagonale', () => {
    const { l, s } = solo('#######\n# @$ .#\n#######');
    const r = step(l, facing(s, 'downRight'), [null], ['aimant']);
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 1 });
    expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
  });

  it('un fantôme ne peut pas utiliser de pouvoir', () => {
    const { l, s } = solo('#######\n# @$ .#\n#######');
    const dead = { ...s, players: s.players.map((p) => ({ ...p, alive: false })) };
    const r = step(l, dead, [null], ['aimant']);
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 1 });
    // En solo, un joueur mort fait perdre la partie : aucun autre événement.
    expect(r.events).toEqual([{ type: 'lost', reason: 'death' }]);
    expect(r.state.players[0]!.charges.aimant).toBe(1);
  });

  it("ne modifie pas l'état reçu", () => {
    const { l, s } = solo('#######\n# @$ .#\n#######');
    const copy = JSON.parse(JSON.stringify(s)) as GameState;
    step(l, s, [null], ['aimant']);
    expect(s).toEqual(copy);
  });
});

describe('pouvoirs : caisses lourdes', () => {
  /** Joueur 1 face à droite, joueur 2 garé dans un coin ; 1 charge de chaque. */
  const duo = (grid: string) => {
    const l = lvl(grid);
    const s = facing(withCharges(createState(l, 2, 60, ALL), { aimant: 1, teleport: 1 }), 'right', [0]);
    return { l, s };
  };
  const unchanged = (r: ReturnType<typeof step>, s: GameState) => {
    expect(pos(r.state, 0)).toEqual(pos(s, 0));
    expect(r.state.boxes).toEqual(s.boxes);
    expect(r.state.players[0]!.charges).toEqual(s.players[0]!.charges);
    expect(r.state.players[0]!.cooldown).toBe(0);
    expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
  };

  it('le gant aimant ne tire pas une caisse lourde active', () => {
    const { l, s } = duo('#######\n# @A .#\n#2    #\n#######');
    unchanged(step(l, s, [null, null], ['aimant', null]), s);
  });

  it('le téléporteur ne s’échange pas avec une caisse lourde active, qui arrête la vue', () => {
    const { l, s } = duo('#########\n#@ A $..#\n#2      #\n#########');
    unchanged(step(l, s, [null, null], ['teleport', null]), s);
  });

  it('une caisse lourde trop lourde pour l’équipe se comporte comme une normale', () => {
    // Poids 3 avec 2 joueurs : poids effectif 1.
    const { l, s } = duo('#######\n# @B .#\n#2    #\n#######');
    const r = step(l, s, [null, null], ['aimant', null]);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(boxPos(r.state, 0)).toEqual({ x: 2, y: 1 });
    const t = duo('########\n#@  B .#\n#2     #\n########');
    const rt = step(t.l, t.s, [null, null], ['teleport', null]);
    expect(pos(rt.state, 0)).toEqual({ x: 4, y: 1 });
    expect(boxPos(rt.state, 0)).toEqual({ x: 1, y: 1 });
  });

  it('en solo, toute caisse lourde est normale pour les pouvoirs', () => {
    const { l, s } = solo('#######\n# @A .#\n#######');
    const r = step(l, s, [null], ['aimant']);
    expect(boxPos(r.state, 0)).toEqual({ x: 2, y: 1 });
  });
});

describe('pouvoirs : coop', () => {
  it('chaque joueur a ses propres charges', () => {
    const l = lvl('########\n# @$2$.#\n# .    #\n########');
    const s = facing(withCharges(createState(l, 2, 60, ALL), { aimant: 1 }), 'right');
    const r = step(l, s, [null, null], ['aimant', null]);
    expect(pos(r.state, 0)).toEqual({ x: 1, y: 1 });
    expect(r.state.players[0]!.charges.aimant).toBe(0);
    expect(r.state.players[1]!.charges.aimant).toBe(1);
  });

  it('deux joueurs qui tirent la même caisse échouent tous les deux', () => {
    const l = lvl('#######\n# @$2 #\n#  .  #\n#######');
    let s = withCharges(createState(l, 2, 60, ALL), { aimant: 1 });
    s = facing(facing(s, 'right', [0]), 'left', [1]);
    const r = step(l, s, [null, null], ['aimant', 'aimant']);
    expect(r.state.boxes).toEqual(s.boxes);
    expect(pos(r.state, 0)).toEqual(pos(s, 0));
    expect(pos(r.state, 1)).toEqual(pos(s, 1));
    expect(r.state.players.map((p) => p.charges.aimant)).toEqual([1, 1]);
    expect(r.events).toEqual([
      { type: 'blocked', player: 0 },
      { type: 'blocked', player: 1 },
    ]);
  });

  it('un pouvoir et une marche vers la même case échouent tous les deux', () => {
    // Le joueur 1 (2,2) recule vers (1,2) avec le gant ; le joueur 2 (1,1) descend vers (1,2).
    const l = lvl('#######\n#2    #\n# @$  #\n#    .#\n#######');
    const s = facing(withCharges(createState(l, 2, 60, ALL), { aimant: 1 }), 'right', [0]);
    const r = step(l, s, [null, 'down'], ['aimant', null]);
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 2 });
    expect(pos(r.state, 1)).toEqual({ x: 1, y: 1 });
    expect(r.state.boxes).toEqual(s.boxes);
    expect(r.state.players[0]!.charges.aimant).toBe(1);
    expect(r.events).toEqual([
      { type: 'blocked', player: 0 },
      { type: 'blocked', player: 1 },
    ]);
    // Sans conflit (le joueur 2 va à droite), le gant réussit.
    const ok = step(l, s, [null, 'right'], ['aimant', null]);
    expect(pos(ok.state, 0)).toEqual({ x: 1, y: 2 });
    expect(pos(ok.state, 1)).toEqual({ x: 2, y: 1 });
  });

  it('un joueur qui utilise un pouvoir ne peut pas être poussé', () => {
    // Le joueur 2 pousse le joueur 1, qui se téléporte : la poussée échoue, la téléportation réussit.
    const l = lvl('########\n#2@$  .#\n########');
    const s = facing(withCharges(createState(l, 2, 60, ALL), { teleport: 1 }), 'right');
    const r = step(l, s, [null, 'right'], ['teleport', null]);
    expect(pos(r.state, 0)).toEqual({ x: 3, y: 1 });
    expect(pos(r.state, 1)).toEqual({ x: 1, y: 1 });
    expect(boxPos(r.state, 0)).toEqual({ x: 2, y: 1 });
    expect(r.events).toEqual([
      { type: 'powerUsed', player: 0, power: 'teleport' },
      { type: 'blocked', player: 1 },
    ]);
  });

  it("le résultat ne dépend pas de l'ordre des joueurs", () => {
    const a = lvl('#######\n# @$2 #\n#  .  #\n#######');
    const b = lvl('#######\n# 2$@ #\n#  .  #\n#######');
    let sa = withCharges(createState(a, 2, 60, ALL), { aimant: 1 });
    sa = facing(facing(sa, 'right', [0]), 'left', [1]);
    let sb = withCharges(createState(b, 2, 60, ALL), { aimant: 1 });
    sb = facing(facing(sb, 'left', [0]), 'right', [1]);
    const ra = step(a, sa, [null, null], [null, 'aimant']);
    const rb = step(b, sb, [null, null], ['aimant', null]);
    expect(boxPos(ra.state, 0)).toEqual({ x: 4, y: 1 });
    expect(boxPos(rb.state, 0)).toEqual({ x: 4, y: 1 });
    expect(pos(ra.state, 1)).toEqual(pos(rb.state, 0));
  });
});

describe('isPowerId / parsePowers', () => {
  it('reconnaît les trois pouvoirs, rien d’autre', () => {
    for (const p of ALL) expect(isPowerId(p)).toBe(true);
    for (const v of ['gant', '', null, undefined, 1, {}]) expect(isPowerId(v)).toBe(false);
  });

  it('parsePowers garde les pouvoirs connus, sans doublon, dans l’ordre de POWER_IDS', () => {
    expect(parsePowers(['teleport', 'x', 'aimant', 'teleport', 3])).toEqual(['aimant', 'teleport']);
    expect(parsePowers(undefined)).toEqual([]);
    expect(parsePowers('aimant')).toEqual([]);
  });
});
