// Règles du jeu : moteur pur et déterministe.
// Aucune dépendance (pas de DOM, pas de Node, pas de hasard) : le client solo,
// le serveur multijoueur et le futur solveur exécutent exactement ce code.

import { afterMoves, breakCracks, forcedMoves, setSlide } from './mechanics';
import type { TickWork } from './mechanics';
import { cellKey, entityKey, resolveConflicts } from './moves';
import type { Move, MoveGroup } from './moves';
import { levelCharges } from './powers';
import {
  allGoalsCovered,
  buttonsNeeded,
  cellAt,
  doorsOpen,
  hasDoors,
  isBoxOnGoal,
  isSpikes,
  rhythmDanger,
} from './terrain';
import { DIAGONAL_TICKS, isDiagonal, PUSH_TICKS, TICK_MS, TURN_TICKS, WALK_TICKS } from './types';
import type {
  BoxState,
  Dir,
  GameEvent,
  GameState,
  GameStatus,
  LevelDef,
  MoveKind,
  PlayerState,
  PowerId,
} from './types';

const DELTA: Record<Dir, { dx: number; dy: number }> = {
  up: { dx: 0, dy: -1 },
  down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
  upLeft: { dx: -1, dy: -1 },
  upRight: { dx: 1, dy: -1 },
  downLeft: { dx: -1, dy: 1 },
  downRight: { dx: 1, dy: 1 },
};

const COOLDOWN: Record<MoveKind, number> = { walk: WALK_TICKS, diagonal: DIAGONAL_TICKS, push: PUSH_TICKS };

/**
 * État initial du niveau. `powers` = pouvoirs débloqués (voir `unlockedPowers`) : chaque joueur
 * reçoit les charges du niveau pour ceux-là, et 0 pour les autres.
 */
export function createState(
  level: LevelDef,
  playerCount: 1 | 2 | 3 | 4,
  timeLimitSec: number | null,
  powers: readonly PowerId[] = [],
): GameState {
  if (playerCount > level.starts.length) {
    throw new Error(
      `Niveau ${level.id} : ${playerCount} joueur(s) demandé(s), ${level.starts.length} départ(s) disponible(s)`,
    );
  }
  const charges = levelCharges(level);
  for (const p of Object.keys(charges) as PowerId[]) if (!powers.includes(p)) charges[p] = 0;
  return {
    tick: 0,
    ticksLeft: timeLimitSec === null ? null : (timeLimitSec * 1000) / TICK_MS,
    status: 'playing',
    playerCount,
    boxes: level.boxes.map((b, id) => ({
      id,
      x: b.x,
      y: b.y,
      weight: b.weight,
      ...(b.color ? { color: b.color } : {}),
    })),
    // Le retour arrière n'existe qu'en solo : ses objets n'apparaissent pas en coop.
    items: level.items.flatMap((it, id) => (playerCount > 1 && it.kind === 'retour' ? [] : [{ ...it, id }])),
    cells: {},
    powers: [...powers],
    players: level.starts.slice(0, playerCount).map((p, id) => ({
      id,
      x: p.x,
      y: p.y,
      alive: true,
      facing: 'down' as Dir,
      cooldown: 0,
      lastMove: null,
      charges: { ...charges },
      hearts: 0,
      undos: 0,
    })),
  };
}

/** Une caisse lourde trop lourde pour l'équipe se comporte comme une caisse normale. */
export function effectiveWeight(box: BoxState, playerCount: number): number {
  return box.weight > playerCount ? 1 : box.weight;
}

/**
 * Faux s'il ne reste pas assez de joueurs vivants pour finir (règle 6.7) : il faut au moins
 * un vivant, autant que le plus grand poids actif des caisses lourdes hors objectif, et autant
 * que les boutons que les caisses restantes ne peuvent pas tenir à elles seules.
 */
export function canStillWin(level: LevelDef, state: GameState): boolean {
  const alive = state.players.filter((p) => p.alive).length;
  let needed = 1;
  for (const b of state.boxes) {
    if (!isBoxOnGoal(level, b)) needed = Math.max(needed, effectiveWeight(b, state.playerCount));
  }
  if (hasDoors(level)) {
    needed = Math.max(needed, buttonsNeeded(level, state.playerCount) - state.boxes.length);
  }
  return alive >= needed;
}

/**
 * Une file d'acteurs alignés qui avancent ensemble (members[0] = queue, dernier = tête).
 * Un acteur en diagonale forme toujours une chaîne à lui seul, qui ne pousse jamais rien.
 */
interface Chain extends MoveGroup {
  dir: Dir;
  /** Pouvoir utilisé (chaîne d'un seul joueur, qui ne pousse rien au sens habituel). */
  power?: PowerId;
  members: number[];
  /** Ce que la tête pousse, s'il y a lieu. */
  pushed: { kind: 'player' | 'box'; id: number } | null;
  moves: Move[];
}

/**
 * Un tick de jeu. `intents[i]` = direction du joueur i ; `actions[i]` = pouvoir qu'il utilise.
 * Un pouvoir se consomme comme une intention (joueur vivant et prêt) et passe avant la direction.
 */
export function step(
  level: LevelDef,
  state: GameState,
  intents: (Dir | null)[],
  actions: (PowerId | null)[] = [],
): { state: GameState; events: GameEvent[] } {
  if (state.status !== 'playing') return { state, events: [] };

  // Copie profonde : l'état reçu n'est jamais modifié.
  const players: PlayerState[] = state.players.map((p) => ({ ...p }));
  const boxes: BoxState[] = state.boxes.map((b) => ({ ...b }));
  // Les caisses sont repérées par leur id (une caisse engloutie quitte le tableau).
  const boxById = new Map<number, BoxState>(boxes.map((b) => [b.id, b]));

  // Terrain au début du tick : portes et rythme sont lus sur cet instantané.
  const doorsAreOpen = doorsOpen(level, state);
  /** Case où un objet de ce genre ne peut pas entrer, quoi qu'il y ait dessus. */
  const blocked = (kind: 'player' | 'box', x: number, y: number): boolean => {
    const t = cellAt(level, state, x, y);
    return (
      t === 'wall' ||
      t === 'turret' ||
      (t === 'door' && !doorsAreOpen) ||
      (kind === 'box' && isSpikes(t) && rhythmDanger(level.rhythm, t, state.tick))
    );
  };

  // --- 1. Avance du temps de recharge -------------------------------------
  for (const p of players) p.cooldown = Math.max(0, p.cooldown - 1);

  // --- 2. Acteurs : vivants, prêts, avec une intention ---------------------
  // Un pouvoir remplace la direction du même tick. Un joueur qui glisse ne fait rien d'autre.
  const canAct = (p: PlayerState): boolean => p.alive && p.cooldown === 0 && !p.slide;
  const actorPower: (PowerId | null)[] = players.map((p) => (canAct(p) ? (actions[p.id] ?? null) : null));
  const actorDir: (Dir | null)[] = players.map((p) => {
    const d = intents[p.id] ?? null;
    return canAct(p) && actorPower[p.id] === null ? d : null;
  });

  // Occupation des cases au début du tick (les fantômes n'occupent rien).
  const boxAt = new Map<string, number>();
  for (const b of boxes) boxAt.set(cellKey(b.x, b.y), b.id);
  const playerAt = new Map<string, number>();
  for (const p of players) if (p.alive) playerAt.set(cellKey(p.x, p.y), p.id);

  // --- 2 bis. Se tourner avant de pousser ----------------------------------
  // Un acteur orthogonal qui ferait pousser (caisse ou joueur vivant devant lui)
  // sans déjà regarder dans cette direction se contente de se tourner : il ne
  // bouge pas, ne forme aucune chaîne et reste un obstacle immobile ce tick.
  // Le test ne regarde que l'instantané du début du tick : indépendant de l'ordre.
  const turned = new Set<number>();
  for (const p of players) {
    const d = actorDir[p.id];
    if (!d || isDiagonal(d) || p.facing === d) continue;
    const { dx, dy } = DELTA[d];
    const key = cellKey(p.x + dx, p.y + dy);
    if (boxAt.has(key) || playerAt.has(key)) turned.add(p.id);
  }
  for (const id of turned) {
    const p = players[id]!;
    p.facing = actorDir[id]!;
    p.cooldown = TURN_TICKS;
    actorDir[id] = null;
  }
  for (const p of players) {
    const d = actorDir[p.id];
    if (d) p.facing = d;
  }

  /**
   * Case libre pour recevoir un objet de ce genre : pas bloquée (mur, porte fermée, piques
   * sorties pour une caisse), ni caisse, ni joueur. Lave et trappes restent accessibles.
   */
  const isFree = (kind: 'player' | 'box', x: number, y: number): boolean =>
    !blocked(kind, x, y) && !boxAt.has(cellKey(x, y)) && !playerAt.has(cellKey(x, y));

  /** Acteur allant dans la direction d sur la case (x, y), ou undefined. */
  const actorOn = (x: number, y: number, d: Dir): number | undefined => {
    const id = playerAt.get(cellKey(x, y));
    return id !== undefined && actorDir[id] === d ? id : undefined;
  };

  // --- 3. Chaînes : acteurs de même direction sur des cases consécutives ---
  // Une tête est un acteur sans acteur de même direction juste devant lui ;
  // on remonte ensuite vers l'arrière pour collecter le reste de la chaîne.
  // Les acteurs en diagonale restent seuls.
  const chains: Chain[] = [];
  const chainOf = new Map<number, Chain>(); // id joueur → sa chaîne
  for (const head of players) {
    const d = actorDir[head.id];
    if (!d) continue;
    if (isDiagonal(d)) {
      const chain: Chain = { dir: d, members: [head.id], pushed: null, moves: [], ok: false };
      chains.push(chain);
      chainOf.set(head.id, chain);
      continue;
    }
    const { dx, dy } = DELTA[d];
    if (actorOn(head.x + dx, head.y + dy, d) !== undefined) continue; // pas la tête
    const members = [head.id];
    let x = head.x - dx;
    let y = head.y - dy;
    for (let id = actorOn(x, y, d); id !== undefined; id = actorOn(x, y, d)) {
      members.unshift(id);
      x -= dx;
      y -= dy;
    }
    const chain: Chain = { dir: d, members, pushed: null, moves: [], ok: false };
    chains.push(chain);
    for (const id of members) chainOf.set(id, chain);
  }

  // --- 4. Chaque chaîne regarde la case T devant sa tête -------------------
  for (const chain of chains) {
    const { dx, dy } = DELTA[chain.dir];
    const head = players[chain.members[chain.members.length - 1]!]!;
    const tx = head.x + dx;
    const ty = head.y + dy;
    const boxId = boxAt.get(cellKey(tx, ty));
    const playerId = playerAt.get(cellKey(tx, ty));

    if (isDiagonal(chain.dir)) {
      // Diagonale : la case visée et ses deux voisines orthogonales (pas de coin coupé)
      // doivent être libres dans l'instantané du début du tick. Jamais de poussée.
      chain.ok = isFree('player', tx, ty) && isFree('player', tx, head.y) && isFree('player', head.x, ty);
    } else if (blocked('player', tx, ty)) {
      chain.ok = false;
    } else if (boxId !== undefined) {
      // Caisse : assez de pousseurs alignés, et place libre derrière.
      const box = boxById.get(boxId)!;
      chain.ok =
        chain.members.length >= effectiveWeight(box, state.playerCount) && isFree('box', tx + dx, ty + dy);
      if (chain.ok) chain.pushed = { kind: 'box', id: boxId };
    } else if (playerId !== undefined) {
      // Coéquipier : poussable seulement s'il ne bouge pas lui-même et ne se tourne pas.
      chain.ok =
        actorDir[playerId] === null &&
        actorPower[playerId] === null &&
        !turned.has(playerId) &&
        isFree('player', tx + dx, ty + dy);
      if (chain.ok) chain.pushed = { kind: 'player', id: playerId };
    } else {
      chain.ok = true; // case vide
    }

    if (chain.ok) {
      for (const id of chain.members) {
        const p = players[id]!;
        chain.moves.push({ kind: 'player', id, toX: p.x + dx, toY: p.y + dy });
      }
      if (chain.pushed) {
        chain.moves.push({ ...chain.pushed, toX: tx + dx, toY: ty + dy });
      }
    }
  }

  // --- 4 bis. Pouvoirs : un joueur seul, dans la direction où il regarde ---
  // Toutes les cases d'arrivée sont vérifiées sur l'instantané du début du tick ;
  // les conflits avec les autres chaînes sont ensuite traités comme pour les pas.
  const isHeavy = (boxId: number): boolean => effectiveWeight(boxById.get(boxId)!, state.playerCount) > 1;
  for (const p of players) {
    const power = actorPower[p.id];
    if (!power) continue;
    const chain: Chain = { dir: p.facing, power, members: [p.id], pushed: null, moves: [], ok: false };
    chains.push(chain);
    chainOf.set(p.id, chain);
    if (p.charges[power] <= 0 || isDiagonal(p.facing)) continue;
    const { dx, dy } = DELTA[p.facing];
    const box1 = boxAt.get(cellKey(p.x + dx, p.y + dy));
    if (power === 'aimant') {
      // Caisse devant, case libre derrière : le joueur recule, la caisse prend sa place.
      // Une caisse lourde active (poids effectif > 1) ne se tire pas.
      if (box1 === undefined || isHeavy(box1) || !isFree('player', p.x - dx, p.y - dy)) continue;
      if (blocked('box', p.x, p.y)) continue;
      chain.moves.push({ kind: 'player', id: p.id, toX: p.x - dx, toY: p.y - dy });
      chain.moves.push({ kind: 'box', id: box1, toX: p.x, toY: p.y });
    } else if (power === 'double') {
      // Deux caisses alignées (lourdes ou non) et une case libre après : tout avance d'une case.
      const box2 = boxAt.get(cellKey(p.x + 2 * dx, p.y + 2 * dy));
      if (box1 === undefined || box2 === undefined || !isFree('box', p.x + 3 * dx, p.y + 3 * dy)) continue;
      if (blocked('player', p.x + dx, p.y + dy) || blocked('box', p.x + 2 * dx, p.y + 2 * dy)) continue;
      chain.moves.push({ kind: 'player', id: p.id, toX: p.x + dx, toY: p.y + dy });
      chain.moves.push({ kind: 'box', id: box1, toX: p.x + 2 * dx, toY: p.y + 2 * dy });
      chain.moves.push({ kind: 'box', id: box2, toX: p.x + 3 * dx, toY: p.y + 3 * dy });
    } else {
      // Téléporteur : première caisse en ligne droite ; murs et portes fermées arrêtent la vue,
      // pas les joueurs.
      let x = p.x + dx;
      let y = p.y + dy;
      while (!blocked('player', x, y) && !boxAt.has(cellKey(x, y))) {
        x += dx;
        y += dy;
      }
      const target = boxAt.get(cellKey(x, y));
      // Une caisse lourde active arrête la vue mais ne s'échange pas.
      if (target === undefined || isHeavy(target)) continue;
      if (blocked('player', x, y) || blocked('box', p.x, p.y)) continue;
      chain.moves.push({ kind: 'player', id: p.id, toX: x, toY: y });
      chain.moves.push({ kind: 'box', id: target, toX: p.x, toY: p.y });
    }
    chain.ok = true;
  }

  // --- 5. Conflits (voir resolveConflicts) --------------------------------
  const occupants = new Map<string, string>();
  for (const [ck, id] of boxAt) occupants.set(ck, entityKey('box', id));
  for (const [ck, id] of playerAt) occupants.set(ck, entityKey('player', id));
  resolveConflicts(chains, occupants);

  // --- 6. Application des mouvements réussis -------------------------------
  const movedBoxes = new Set<number>();
  /** Objets déplacés (`entityKey`) et cases qu'ils ont quittées. */
  const moved = new Set<string>();
  const left: { x: number; y: number }[] = [];
  for (const c of chains) {
    if (!c.ok) continue;
    // Toute la chaîne (et le joueur poussé) prend le délai de la poussée.
    const kind: MoveKind = c.power ? 'push' : isDiagonal(c.dir) ? 'diagonal' : c.pushed ? 'push' : 'walk';
    if (c.power) {
      const p = players[c.members[0]!]!;
      p.charges = { ...p.charges, [c.power]: p.charges[c.power] - 1 };
    }
    for (const m of c.moves) {
      const e = m.kind === 'player' ? players[m.id]! : boxById.get(m.id)!;
      left.push({ x: e.x, y: e.y });
      moved.add(entityKey(m.kind, m.id));
      e.x = m.toX;
      e.y = m.toY;
      if (m.kind === 'player') {
        const p = players[m.id]!;
        p.cooldown = COOLDOWN[kind];
        p.lastMove = kind;
      } else {
        movedBoxes.add(m.id);
      }
    }
  }
  // Élan : ce qui arrive sur la glace glisse dans le sens de son déplacement.
  const cells = { ...state.cells };
  for (const before of state.players) {
    if (moved.has(entityKey('player', before.id))) setSlide(level, cells, players[before.id]!, before.x, before.y);
  }
  for (const before of state.boxes) {
    if (movedBoxes.has(before.id)) setSlide(level, cells, boxById.get(before.id)!, before.x, before.y);
  }

  // Événements : par joueur (id croissant), puis caisses (id croissant), puis fin de partie.
  const events: GameEvent[] = [];
  for (const p of players) {
    if (turned.has(p.id)) {
      events.push({ type: 'turned', player: p.id });
      continue;
    }
    const chain = chainOf.get(p.id);
    if (!chain) continue;
    if (!chain.ok) {
      events.push({ type: 'blocked', player: p.id });
      continue;
    }
    if (chain.power) {
      events.push({ type: 'powerUsed', player: p.id, power: chain.power });
      continue;
    }
    events.push({ type: 'moved', player: p.id });
    const isHead = chain.members[chain.members.length - 1] === p.id;
    if (isHead && chain.pushed?.kind === 'box') {
      events.push({ type: 'pushedBox', player: p.id, box: chain.pushed.id });
    } else if (isHead && chain.pushed?.kind === 'player') {
      events.push({ type: 'pushedPlayer', player: p.id, target: chain.pushed.id });
    }
  }

  // --- 6 bis. Glace et tapis roulants, puis fissures (voir mechanics.ts) ----
  for (const f of forcedMoves({ level, tick: state.tick + 1, players, boxes, cells, moved, blocked, events })) {
    left.push({ x: f.fromX, y: f.fromY });
    if (f.kind === 'box') movedBoxes.add(f.id);
  }
  breakCracks(level, cells, left, players, boxes, events);

  for (const b of boxes) {
    if (!movedBoxes.has(b.id) || !isBoxOnGoal(level, b)) continue;
    const before = state.boxes.find((o) => o.id === b.id);
    if (before && isBoxOnGoal(level, before)) continue; // déjà sur un objectif
    events.push({ type: 'boxOnGoal', box: b.id });
  }

  // --- 7. Terrain, morts, objets, résurrections (voir mechanics.ts) --------
  const work: TickWork = {
    level,
    playerCount: state.playerCount,
    tick: state.tick + 1,
    players,
    boxes,
    items: state.items.map((it) => ({ ...it })),
    cells,
    ticksLeft: state.ticksLeft,
    powers: state.powers,
    events,
  };
  afterMoves(work);
  const next: GameState = {
    ...state,
    tick: work.tick,
    ticksLeft: work.ticksLeft,
    boxes: work.boxes,
    players: work.players,
    items: work.items,
    cells: work.cells,
  };
  if (hasDoors(level)) {
    const open = doorsOpen(level, next);
    if (open !== doorsAreOpen) events.push({ type: 'doors', open });
  }

  // --- 8. Victoire (prioritaire), mort en solo, pas assez de joueurs, temps --
  let status: GameStatus = 'playing';
  if (allGoalsCovered(level, next.boxes)) {
    status = 'won';
    events.push({ type: 'won' });
  } else if (state.playerCount === 1 && !next.players[0]!.alive) {
    status = 'lost';
    events.push({ type: 'lost', reason: 'death' });
  } else if (state.playerCount > 1 && !canStillWin(level, next)) {
    status = 'lost';
    events.push({ type: 'lost', reason: 'notEnoughPlayers' });
  } else {
    if (next.ticksLeft !== null) next.ticksLeft -= 1;
    if (next.ticksLeft !== null && next.ticksLeft <= 0) {
      status = 'lost';
      events.push({ type: 'lost', reason: 'time' });
    }
  }

  return { state: { ...next, status }, events };
}
