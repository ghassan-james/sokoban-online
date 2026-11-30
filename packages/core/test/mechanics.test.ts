import { describe, expect, it } from 'vitest';
import {
  allGoalsCovered,
  applyUndo,
  canStillWin,
  cellAt,
  createState,
  DEFAULT_RHYTHM,
  doorsOpen,
  HOURGLASS_TICKS,
  isBoxOnGoal,
  parseLevel,
  rhythmActive,
  step,
  terrainAt,
} from '@sokoban/core';
import type { Dir, GameState, LevelDef, PowerId } from '@sokoban/core';

const lvl = (grid: string, extra = ''): LevelDef => parseLevel('t', `name: t\nworld: classique\n${extra}---\n` + grid);

const pos = (s: GameState, i: number) => ({ x: s.players[i]!.x, y: s.players[i]!.y });

/** Tous les joueurs prêts (recharge terminée) et tournés vers `facing`. */
const ready = (s: GameState, facing?: Dir): GameState => ({
  ...s,
  players: s.players.map((p) => ({ ...p, cooldown: 0, ...(facing ? { facing } : {}) })),
});

/** Même état, à un autre tick (pour se placer dans une phase du rythme). */
const atTick = (s: GameState, tick: number): GameState => ({ ...s, tick });

/** Déplace un joueur à la main. */
const place = (s: GameState, i: number, x: number, y: number): GameState => ({
  ...s,
  players: s.players.map((p) => (p.id === i ? { ...p, x, y } : p)),
});

describe('format : nouveaux symboles et en-têtes', () => {
  it('lit terrains, objets (posés ou cachés) et couleurs', () => {
    const l = lvl('##########\n#@~_!o|  #\n#sUhmdt  #\n#Rr.$    #\n##########');
    expect([2, 3, 4, 5, 6].map((x) => terrainAt(l, x, 1))).toEqual(['lava', 'trap', 'spikes', 'button', 'door']);
    expect(l.items).toEqual([
      { x: 1, y: 2, kind: 'sablier' },
      { x: 2, y: 2, kind: 'retour' },
      { x: 3, y: 2, kind: 'coeur' },
      { x: 4, y: 2, kind: 'charge', power: 'aimant' },
      { x: 5, y: 2, kind: 'charge', power: 'double' },
      { x: 6, y: 2, kind: 'charge', power: 'teleport' },
    ]);
    // `U` : une caisse ordinaire cache le retour arrière.
    expect(l.boxes).toEqual([
      { x: 2, y: 2, weight: 1 },
      { x: 1, y: 3, weight: 1, color: 'rouge' },
      { x: 4, y: 3, weight: 1 },
    ]);
    expect(terrainAt(l, 2, 3)).toBe('goal');
    expect(l.goalColors).toEqual({ [3 * l.width + 2]: 'rouge' });
    expect(l.rhythm).toEqual(DEFAULT_RHYTHM);
    expect(l.buttonsNeeded).toEqual([1, 1, 1, 1]);
  });

  it('lit les quatre couleurs', () => {
    const l = lvl('###########\n#@RrVvLlJj#\n###########');
    expect(l.boxes.map((b) => b.color)).toEqual(['rouge', 'vert', 'bleu', 'jaune']);
    expect(Object.values(l.goalColors)).toEqual(['rouge', 'vert', 'bleu', 'jaune']);
  });

  it('en-têtes rhythm et buttons', () => {
    const g = '########\n#@oo|$.#\n########';
    expect(lvl(g, 'rhythm: 10,30\n').rhythm).toEqual({ on: 10, off: 30 });
    expect(lvl(g, 'buttons: 1,2,2,2\n').buttonsNeeded).toEqual([1, 2, 2, 2]);
    expect(lvl(g, 'buttons: 1\n').buttonsNeeded).toEqual([1, 1, 1, 1]);
    expect(lvl(g).buttonsNeeded).toEqual([2, 2, 2, 2]);
  });

  it('refuse les en-têtes et grilles invalides', () => {
    const g = '########\n#@oo|$.#\n########';
    expect(() => lvl(g, 'rhythm: 0,40\n')).toThrow(/rythme invalide/);
    expect(() => lvl(g, 'rhythm: 40\n')).toThrow(/rythme invalide/);
    expect(() => lvl(g, 'buttons: 1,2,3,3\n')).toThrow(/que 2 bouton/);
    expect(() => lvl(g, 'buttons: 1,2\n')).toThrow(/boutons requis invalides/);
    expect(() => lvl('#####\n#@|$.#\n#####')).toThrow(/porte sans bouton/);
    expect(() => lvl('#####\n#@o$.#\n#####')).toThrow(/bouton sans porte/);
    expect(() => lvl('#####\n#@$.#\n#####', 'buttons: 1\n')).toThrow(/sans bouton/);
    // Une caisse rouge ne remplit pas un objectif bleu.
    expect(() => lvl('#####\n#@Rl#\n#####')).toThrow(/bleu/);
  });

  it('accepte plus de caisses que d’objectifs (caisses pour la lave et les trappes)', () => {
    expect(() => lvl('######\n#@$$.#\n######')).not.toThrow();
  });
});

describe('rythme', () => {
  it('commence calme, puis alterne 2 s dangereuses et 2 s calmes', () => {
    expect(rhythmActive(DEFAULT_RHYTHM, 0)).toBe(false);
    expect(rhythmActive(DEFAULT_RHYTHM, 39)).toBe(false);
    expect(rhythmActive(DEFAULT_RHYTHM, 40)).toBe(true);
    expect(rhythmActive(DEFAULT_RHYTHM, 79)).toBe(true);
    expect(rhythmActive(DEFAULT_RHYTHM, 80)).toBe(false);
    expect(rhythmActive({ on: 10, off: 30 }, 30)).toBe(true);
    expect(rhythmActive({ on: 10, off: 30 }, 40)).toBe(false);
  });
});

describe('lave', () => {
  it('un joueur qui y entre meurt : en solo, la partie est perdue', () => {
    const l = lvl('#######\n#@~ $.#\n#######');
    const r = step(l, createState(l, 1, 60), ['right']);
    expect(r.state.players[0]!.alive).toBe(false);
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 1 });
    expect(r.state.status).toBe('lost');
    expect(r.events).toEqual([
      { type: 'moved', player: 0 },
      { type: 'died', player: 0, cause: 'lava' },
      { type: 'lost', reason: 'death' },
    ]);
  });

  it('une caisse y fond et la case devient du sol', () => {
    const l = lvl('########\n#@$~ $.#\n########');
    const r = step(l, ready(createState(l, 1, 60), 'right'), ['right']);
    expect(r.events).toEqual([
      { type: 'moved', player: 0 },
      { type: 'pushedBox', player: 0, box: 0 },
      { type: 'boxSunk', box: 0, x: 3, y: 1, cause: 'lava' },
    ]);
    expect(r.state.boxes.map((b) => b.id)).toEqual([1]);
    expect(cellAt(l, r.state, 3, 1)).toBe('floor');
    // Le pont se traverse sans danger.
    const r2 = step(l, ready(r.state), ['right']);
    expect(pos(r2.state, 0)).toEqual({ x: 3, y: 1 });
    expect(r2.state.players[0]!.alive).toBe(true);
  });

  it('en coop, un joueur poussé dedans devient fantôme et la partie continue', () => {
    const l = lvl('########\n#@2~ $.#\n########');
    const r = step(l, ready(createState(l, 2, 60), 'right'), ['right', null]);
    expect(r.events).toEqual([
      { type: 'moved', player: 0 },
      { type: 'pushedPlayer', player: 0, target: 1 },
      { type: 'died', player: 1, cause: 'lava' },
    ]);
    expect(r.state.players[1]!.alive).toBe(false);
    expect(r.state.status).toBe('playing');
    // Le fantôme ne bloque rien : J1 peut aller sur sa case (et y mourir aussi).
    const r2 = step(l, ready(r.state), ['right', null]);
    expect(pos(r2.state, 0)).toEqual({ x: 3, y: 1 });
  });

  it('en coop, pas assez de vivants pour une caisse lourde → défaite notEnoughPlayers', () => {
    const l = lvl('########\n#@2~ A.#\n########');
    const r = step(l, ready(createState(l, 2, 60), 'right'), ['right', null]);
    expect(r.state.status).toBe('lost');
    expect(r.events.at(-1)).toEqual({ type: 'lost', reason: 'notEnoughPlayers' });
  });

  it('en coop, tous morts → défaite notEnoughPlayers', () => {
    const l = lvl('#########\n#~@2~ $.#\n#########');
    const r = step(l, createState(l, 2, 60), ['left', 'right']);
    expect(r.state.players.every((p) => !p.alive)).toBe(true);
    expect(r.events.at(-1)).toEqual({ type: 'lost', reason: 'notEnoughPlayers' });
  });
});

describe('trappes', () => {
  const g = '#######\n#@_ $.#\n#######';

  it('fermée, elle se traverse ; elle tue le joueur qui est dessus quand elle s’ouvre', () => {
    const l = lvl(g);
    const r = step(l, createState(l, 1, 60), ['right']);
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 1 });
    expect(r.state.players[0]!.alive).toBe(true);
    const r2 = step(l, atTick(ready(r.state), 38), [null]); // tick 39 : encore fermée
    expect(r2.state.players[0]!.alive).toBe(true);
    const r3 = step(l, r2.state, [null]); // tick 40 : ouverte
    expect(r3.events).toEqual([
      { type: 'died', player: 0, cause: 'trap' },
      { type: 'lost', reason: 'death' },
    ]);
  });

  it('une caisse poussée dans une trappe ouverte la bouche', () => {
    const l = lvl('########\n#@$_ $.#\n########');
    const r = step(l, atTick(ready(createState(l, 1, 60), 'right'), 40), ['right']);
    expect(r.events).toContainEqual({ type: 'boxSunk', box: 0, x: 3, y: 1, cause: 'trap' });
    expect(cellAt(l, r.state, 3, 1)).toBe('floor');
  });

  it('une caisse posée sur une trappe fermée tombe quand elle s’ouvre', () => {
    const l = lvl('########\n#@$_ $.#\n########');
    let s = step(l, ready(createState(l, 1, 60), 'right'), ['right']).state;
    expect(s.boxes[0]).toMatchObject({ id: 0, x: 3, y: 1 });
    s = atTick(s, 39);
    const r = step(l, s, [null]);
    expect(r.events).toEqual([{ type: 'boxSunk', box: 0, x: 3, y: 1, cause: 'trap' }]);
  });
});

describe('piques', () => {
  it('sorties, elles tuent ; rentrées, elles se traversent', () => {
    const l = lvl('#######\n#@! $.#\n#######');
    const out = step(l, atTick(createState(l, 1, 60), 40), ['right']);
    expect(out.events).toContainEqual({ type: 'died', player: 0, cause: 'spikes' });
    const inside = step(l, createState(l, 1, 60), ['right']);
    expect(inside.state.players[0]!.alive).toBe(true);
  });

  it('une caisse ne peut pas entrer sur des piques sorties, mais peut y rester', () => {
    const l = lvl('########\n#@$! $.#\n########');
    const s = ready(createState(l, 1, 60), 'right');
    const blocked = step(l, atTick(s, 40), ['right']);
    expect(blocked.events).toEqual([{ type: 'blocked', player: 0 }]);
    const pushed = step(l, s, ['right']);
    expect(pushed.state.boxes[0]).toMatchObject({ x: 3, y: 1 });
    const later = step(l, atTick(pushed.state, 45), [null]);
    expect(later.state.boxes[0]).toMatchObject({ x: 3, y: 1 });
    expect(later.events).toEqual([]);
  });
});

describe('interrupteurs et portes', () => {
  it('une caisse sur le bouton ouvre la porte ; une porte fermée bloque caisses et joueurs', () => {
    const l = lvl('#########\n#@$o| $.#\n#########');
    const s = ready(createState(l, 1, 60), 'right');
    expect(doorsOpen(l, s)).toBe(false);
    const r = step(l, s, ['right']);
    expect(r.events).toContainEqual({ type: 'doors', open: true });
    expect(doorsOpen(l, r.state)).toBe(true);

    const l2 = lvl('#########\n#@$|o $.#\n#########');
    const r2 = step(l2, ready(createState(l2, 1, 60), 'right'), ['right']);
    expect(r2.events).toEqual([{ type: 'blocked', player: 0 }]);
    const l3 = lvl('#########\n#@|o  $.#\n#########');
    expect(step(l3, createState(l3, 1, 60), ['right']).events).toEqual([{ type: 'blocked', player: 0 }]);
  });

  it('un joueur sur une porte qui se ferme peut en sortir, pas y revenir', () => {
    const l = lvl('#########\n#@|  o2 #\n#$.     #\n#########');
    let r = step(l, createState(l, 2, 60), [null, 'left']); // J2 sur le bouton
    expect(r.events).toContainEqual({ type: 'doors', open: true });
    r = step(l, ready(r.state), ['right', null]); // J1 dans la porte
    expect(pos(r.state, 0)).toEqual({ x: 2, y: 1 });
    r = step(l, ready(r.state), [null, 'right']); // J2 quitte le bouton
    expect(r.events).toContainEqual({ type: 'doors', open: false });
    r = step(l, ready(r.state), ['right', null]); // J1 sort de la porte
    expect(pos(r.state, 0)).toEqual({ x: 3, y: 1 });
    r = step(l, ready(r.state), ['left', null]); // et ne peut plus y revenir
    expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
  });

  it('le nombre de boutons dépend du nombre de joueurs ; les fantômes ne pressent rien', () => {
    const l = lvl('##########\n#@2oo|$. #\n##########', 'buttons: 1,2,2,2\n');
    let s = place(place(createState(l, 2, 60), 0, 3, 1), 1, 4, 1);
    expect(doorsOpen(l, s)).toBe(true);
    expect(doorsOpen(l, place(s, 1, 2, 1))).toBe(false);
    s = { ...s, players: s.players.map((p) => (p.id === 1 ? { ...p, alive: false } : p)) };
    expect(doorsOpen(l, s)).toBe(false);
    expect(doorsOpen(l, place(createState(l, 1, 60), 0, 3, 1))).toBe(true);
  });

  it('pas assez de vivants pour les boutons que les caisses ne tiennent pas', () => {
    const l = lvl('###########\n#@2ooo|$.#\n###########', 'buttons: 3\n');
    const s = createState(l, 2, 60);
    expect(canStillWin(l, s)).toBe(true); // 3 boutons - 1 caisse = 2 joueurs
    const dead = { ...s, players: s.players.map((p) => (p.id === 1 ? { ...p, alive: false } : p)) };
    expect(canStillWin(l, dead)).toBe(false);
  });

  it('une porte fermée arrête la vue du téléporteur', () => {
    const l = lvl('#########\n#@ |$ .o#\n#########', 'powers: teleport=1\n');
    const s = ready(createState(l, 1, 60, ['teleport']), 'right');
    const r = step(l, s, [null], ['teleport']);
    expect(r.events).toEqual([{ type: 'blocked', player: 0 }]);
  });
});

describe('caisses de couleur', () => {
  it('ne comptent que sur un objectif de leur couleur', () => {
    const l = lvl('########\n#@Rr Ll#\n########');
    expect(isBoxOnGoal(l, { id: 0, x: 3, y: 1, weight: 1, color: 'rouge' })).toBe(true);
    expect(isBoxOnGoal(l, { id: 0, x: 3, y: 1, weight: 1 })).toBe(false);
    expect(isBoxOnGoal(l, { id: 0, x: 6, y: 1, weight: 1, color: 'rouge' })).toBe(false);
    const swapped = [
      { id: 0, x: 6, y: 1, weight: 1 as const, color: 'rouge' as const },
      { id: 1, x: 3, y: 1, weight: 1 as const, color: 'bleu' as const },
    ];
    expect(allGoalsCovered(l, swapped)).toBe(false);
    const r = step(l, ready(createState(l, 1, 60), 'right'), ['right']);
    expect(r.events).toContainEqual({ type: 'boxOnGoal', box: 0 });
    expect(r.state.status).toBe('playing'); // la caisse bleue n'est pas placée
    expect(r.state.boxes[0]!.color).toBe('rouge');
  });

  it('victoire quand tous les objectifs sont couverts, même avec des caisses en trop', () => {
    const l = lvl('#######\n#@$.$ #\n#######');
    const r = step(l, ready(createState(l, 1, 60), 'right'), ['right']);
    expect(r.state.status).toBe('won');
  });
});

describe('objets', () => {
  it('sablier : +30 s (sans effet sans limite de temps)', () => {
    const l = lvl('#######\n#@s $.#\n#######');
    const r = step(l, createState(l, 1, 60), ['right']);
    expect(r.events).toContainEqual({ type: 'itemTaken', player: 0, item: 0, kind: 'sablier' });
    expect(r.state.ticksLeft).toBe(1200 + HOURGLASS_TICKS - 1);
    expect(r.state.items).toEqual([]);
    expect(step(l, createState(l, 1, null), ['right']).state.ticksLeft).toBeNull();
  });

  it('charge : +1 pour un pouvoir débloqué, rien sinon', () => {
    const l = lvl('#######\n#@m $.#\n#######');
    const yes = step(l, createState(l, 1, 60, ['aimant'] as PowerId[]), ['right']);
    expect(yes.state.players[0]!.charges.aimant).toBe(1);
    const no = step(l, createState(l, 1, 60), ['right']);
    expect(no.state.players[0]!.charges.aimant).toBe(0);
    expect(no.state.items).toEqual([]);
  });

  it('un objet caché sous une caisse apparaît quand elle bouge', () => {
    const l = lvl('########\n# @S $.#\n########', 'powers: aimant=1\n');
    const s = ready(createState(l, 1, 60, ['aimant']), 'right');
    expect(s.items).toEqual([{ id: 0, x: 3, y: 1, kind: 'sablier' }]);
    // Gant aimant : la caisse vient vers le joueur, l'objet reste à découvert.
    const pulled = step(l, s, [null], ['aimant']);
    expect(pulled.state.items).toHaveLength(1);
    // Poussée : le pousseur prend la place de la caisse, donc l'objet.
    const pushed = step(l, s, ['right']);
    expect(pushed.events).toContainEqual({ type: 'itemTaken', player: 0, item: 0, kind: 'sablier' });
  });

  it('cœur : ramène un fantôme à côté du porteur', () => {
    const l = lvl('#########\n#@h2~ $.#\n#########');
    const r = step(l, createState(l, 2, 60), ['right', 'right']);
    expect(r.events).toEqual([
      { type: 'moved', player: 0 },
      { type: 'moved', player: 1 },
      { type: 'died', player: 1, cause: 'lava' },
      { type: 'itemTaken', player: 0, item: 0, kind: 'coeur' },
      { type: 'revived', player: 1, by: 0 },
    ]);
    expect(r.state.players[1]).toMatchObject({ alive: true, x: 1, y: 1 });
    expect(r.state.players[0]!.hearts).toBe(0);
    expect(r.state.status).toBe('playing');
  });

  it('cœur : ne ramène pas un joueur parti (déconnecté), le garde pour un autre', () => {
    const l = lvl('##########\n#@h2  3$.#\n##########');
    const s = createState(l, 3, 60);
    const gone: GameState = {
      ...s,
      players: s.players.map((p) => (p.id === 1 ? { ...p, alive: false, gone: true } : p)),
    };
    const r = step(l, gone, ['right', null, null]);
    expect(r.events.some((e) => e.type === 'revived')).toBe(false);
    expect(r.state.players[1]).toMatchObject({ alive: false, gone: true });
    expect(r.state.players[0]!.hearts).toBe(1);
    // Le cœur sert ensuite au premier vrai fantôme.
    const dead: GameState = {
      ...r.state,
      players: r.state.players.map((p) => (p.id === 2 ? { ...p, alive: false } : p)),
    };
    const r2 = step(l, dead, [null, null, null]);
    expect(r2.events).toContainEqual({ type: 'revived', player: 2, by: 0 });
    expect(r2.state.players[1]!.alive).toBe(false);
  });

  it('cœur : gardé tant que personne n’est mort', () => {
    const l = lvl('#########\n#@h2  $.#\n#########');
    const r = step(l, createState(l, 2, 60), ['right', null]);
    expect(r.state.players[0]!.hearts).toBe(1);
  });

  it('retour arrière : ramassé en solo, absent en coop', () => {
    const l = lvl('########\n#@u2 $.#\n########');
    expect(createState(l, 2, 60).items).toEqual([]);
    const r = step(l, createState(l, 1, 60), ['right']);
    expect(r.state.players[0]!.undos).toBe(1);
  });

  it('applyUndo annule le dernier pas (positions), garde le temps et les objets', () => {
    const l = lvl('########\n#@u$ .#\n########');
    const s1 = step(l, createState(l, 1, 60), ['right']).state; // ramasse le retour arrière
    const s2 = step(l, ready(s1), ['right']).state; // pousse la caisse
    expect(s2.boxes[0]).toMatchObject({ x: 4, y: 1 });
    const u = applyUndo(s1, s2)!;
    expect(pos(u, 0)).toEqual({ x: 2, y: 1 });
    expect(u.boxes[0]).toMatchObject({ x: 3, y: 1 });
    expect(u.players[0]!.undos).toBe(0);
    expect(u.tick).toBe(s2.tick);
    expect(u.ticksLeft).toBe(s2.ticksLeft);
    expect(u.items).toEqual([]);
    expect(applyUndo(s1, u)).toBeNull(); // plus de retour arrière
    const coop = lvl('#######\n#@2 $.#\n#######');
    const c = createState(coop, 2, 60);
    expect(applyUndo(c, { ...c, players: c.players.map((p) => ({ ...p, undos: 1 })) })).toBeNull();
  });
});
