// Ce qui se passe après les pas des joueurs d'un tick : déplacements forcés (glace, tapis),
// fissures qui cassent, caisses englouties, tirs, morts, objets ramassés, résurrections.
// Plus le retour arrière du solo. Fonctions pures et déterministes.
//
// Pour ajouter un terrain : un mouvement forcé se place dans `forcedMoves` ; un nouveau danger
// s'ajoute dans `hazardAt` (terrain.ts) ; un changement de case s'écrit dans `work.cells`.

import { cellKey, entityKey, resolveConflicts } from './moves';
import type { Move, MoveGroup } from './moves';
import { cellAt, conveyorDir, hazardAt, isTrap, rhythmDanger, turretFires, turretShots } from './terrain';
import { CONVEYOR_TICKS, HOURGLASS_TICKS, isDiagonal, SLIDE_TICKS, TURN_TICKS } from './types';
import type {
  BoxState,
  Dir,
  GameEvent,
  GameState,
  ItemState,
  LevelDef,
  PlayerState,
  PowerId,
  Terrain,
} from './types';

const DIR_OF: Readonly<Record<string, Dir>> = {
  '0,-1': 'up',
  '0,1': 'down',
  '-1,0': 'left',
  '1,0': 'right',
  '-1,-1': 'upLeft',
  '1,-1': 'upRight',
  '-1,1': 'downLeft',
  '1,1': 'downRight',
};

const DELTA: Readonly<Record<Dir, readonly [number, number]>> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
  upLeft: [-1, -1],
  upRight: [1, -1],
  downLeft: [-1, 1],
  downRight: [1, 1],
};

/**
 * Élan après un déplacement de (fromX, fromY) jusqu'à la position actuelle : arrivé sur la glace
 * par un pas d'une case, l'objet glisse dans cette direction ; sinon il s'arrête.
 * (Une téléportation, plus longue qu'une case, ne donne pas d'élan.)
 */
export function setSlide(
  level: LevelDef,
  cells: Record<number, Terrain>,
  e: PlayerState | BoxState,
  fromX: number,
  fromY: number,
): void {
  const d = DIR_OF[`${e.x - fromX},${e.y - fromY}`];
  if (d && cellAt(level, { cells }, e.x, e.y) === 'ice') e.slide = d;
  else delete e.slide;
}

/** Données des déplacements forcés d'un tick (copies de travail de `step`, modifiées sur place). */
export interface ForcedWork {
  level: LevelDef;
  /** Tick de l'état produit : les cadences de la glace et des tapis sont évaluées à ce tick. */
  tick: number;
  players: PlayerState[];
  boxes: BoxState[];
  cells: Record<number, Terrain>;
  /** Objets déjà déplacés par les joueurs ce tick (`entityKey`) : ils ne sont pas entraînés. */
  moved: ReadonlySet<string>;
  /** Case où un objet de ce genre ne peut pas entrer (instantané du début du tick). */
  blocked: (kind: 'player' | 'box', x: number, y: number) => boolean;
  events: GameEvent[];
}

/** Un déplacement forcé réussi, avec sa case de départ. */
export interface ForcedMove extends Move {
  fromX: number;
  fromY: number;
}

/**
 * Déplacements forcés, après les pas des joueurs du même tick et sur leurs positions :
 * - un objet qui glisse (`slide`) avance d'une case aux ticks multiples de SLIDE_TICKS ;
 * - sinon, un objet sur un tapis roulant avance d'une case aux ticks multiples de CONVEYOR_TICKS.
 * Rien n'est poussé : une glissade qui échoue s'arrête, un tapis bloqué attend. Les conflits
 * sont résolus comme pour les pas (`resolveConflicts`). Les fantômes ne sont pas entraînés.
 * Renvoie les déplacements réussis (joueurs par id, puis caisses dans l'ordre du tableau).
 */
export function forcedMoves(work: ForcedWork): ForcedMove[] {
  const { level, tick } = work;
  const slideBeat = tick % SLIDE_TICKS === 0;
  const beltBeat = tick % CONVEYOR_TICKS === 0;

  const occupants = new Map<string, string>();
  for (const b of work.boxes) occupants.set(cellKey(b.x, b.y), entityKey('box', b.id));
  for (const p of work.players) if (p.alive) occupants.set(cellKey(p.x, p.y), entityKey('player', p.id));

  interface Candidate extends MoveGroup {
    entity: PlayerState | BoxState;
    kind: 'player' | 'box';
    cause: 'ice' | 'conveyor';
  }
  const candidates: Candidate[] = [];
  const consider = (kind: 'player' | 'box', e: PlayerState | BoxState): void => {
    if (work.moved.has(entityKey(kind, e.id))) return;
    let dir: Dir | null = null;
    let cause: 'ice' | 'conveyor' = 'ice';
    if (e.slide) {
      if (slideBeat) dir = e.slide;
    } else if (beltBeat) {
      dir = conveyorDir(cellAt(level, work, e.x, e.y));
      cause = 'conveyor';
    }
    if (!dir) return;
    const [dx, dy] = DELTA[dir];
    const toX = e.x + dx;
    const toY = e.y + dy;
    // En diagonale, pas de coin coupé : les deux cases orthogonales doivent être libres.
    const corner = (x: number, y: number): boolean => work.blocked(kind, x, y) || occupants.has(cellKey(x, y));
    const ok = !work.blocked(kind, toX, toY) && !(isDiagonal(dir) && (corner(toX, e.y) || corner(e.x, toY)));
    candidates.push({ entity: e, kind, cause, ok, moves: [{ kind, id: e.id, toX, toY }] });
  };
  for (const p of work.players) if (p.alive) consider('player', p);
  for (const b of work.boxes) consider('box', b);
  if (candidates.length === 0) return [];

  resolveConflicts(candidates, occupants);

  const done: ForcedMove[] = [];
  for (const c of candidates) {
    if (!c.ok) {
      if (c.cause === 'ice') delete c.entity.slide; // la glissade s'arrête
      continue;
    }
    const m = c.moves[0]!;
    const fromX = c.entity.x;
    const fromY = c.entity.y;
    c.entity.x = m.toX;
    c.entity.y = m.toY;
    setSlide(level, work.cells, c.entity, fromX, fromY);
    done.push({ ...m, fromX, fromY });
    work.events.push({ type: 'forcedMove', kind: c.kind, id: c.entity.id, cause: c.cause });
  }
  return done;
}

/**
 * Fissures : un sol fissuré quitté ce tick (`from`) devient un trou, sauf si une caisse ou un
 * joueur vivant vient d'y arriver (il cassera quand celui-ci repartira).
 */
export function breakCracks(
  level: LevelDef,
  cells: Record<number, Terrain>,
  from: readonly { x: number; y: number }[],
  players: readonly PlayerState[],
  boxes: readonly BoxState[],
  events: GameEvent[],
): void {
  const W = level.width;
  const occupied = new Set<number>();
  for (const b of boxes) occupied.add(b.y * W + b.x);
  for (const p of players) if (p.alive) occupied.add(p.y * W + p.x);
  const broken = new Set<number>();
  for (const { x, y } of from) {
    const i = y * W + x;
    if (cellAt(level, { cells }, x, y) === 'crack' && !occupied.has(i)) broken.add(i);
  }
  for (const i of [...broken].sort((a, b) => a - b)) {
    cells[i] = 'hole';
    events.push({ type: 'cracked', x: i % W, y: Math.floor(i / W) });
  }
}

/** État de travail d'un tick, modifié sur place par `afterMoves` (copies faites par `step`). */
export interface TickWork {
  level: LevelDef;
  playerCount: 1 | 2 | 3 | 4;
  /** Tick de l'état produit : les rythmes sont évalués à ce tick. */
  tick: number;
  players: PlayerState[];
  boxes: BoxState[];
  items: ItemState[];
  cells: Record<number, Terrain>;
  ticksLeft: number | null;
  powers: readonly PowerId[];
  events: GameEvent[];
}

/** Voisins orthogonaux, dans l'ordre haut, bas, gauche, droite. */
const NEIGHBOURS: readonly (readonly [number, number])[] = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
];

/**
 * Après les déplacements, dans cet ordre :
 * 1. une caisse sur la lave, un trou ou une trappe ouverte disparaît et la case devient du sol ;
 * 2. les tourelles tirent (événements `shot`) ; un joueur vivant sur un danger ou sur une ligne
 *    de tir meurt (fantôme, il reste sur sa case) ;
 * 3. un joueur vivant sur un objet le ramasse ;
 * 4. en coop, chaque fantôme est ramené à côté d'un porteur de cœur (s'il y a une case sûre).
 */
export function afterMoves(work: TickWork): void {
  const { level, events } = work;
  const W = level.width;

  // 1. Caisses englouties (par id croissant).
  const kept: BoxState[] = [];
  for (const b of work.boxes) {
    const t = cellAt(level, work, b.x, b.y);
    const cause =
      t === 'lava' || t === 'hole' ? t : isTrap(t) && rhythmDanger(level.rhythm, t, work.tick) ? 'trap' : null;
    if (cause) {
      work.cells[b.y * W + b.x] = 'floor';
      events.push({ type: 'boxSunk', box: b.id, x: b.x, y: b.y, cause });
    } else {
      kept.push(b);
    }
  }
  work.boxes = kept;

  // 2. Tirs (les caisses englouties ne protègent plus), puis morts.
  const shot = new Set<number>();
  if (turretFires(work.tick)) {
    for (const t of turretShots(level, work)) {
      events.push({ type: 'shot', x: t.x, y: t.y });
      for (const c of t.cells) shot.add(c.y * W + c.x);
    }
  }
  for (const p of work.players) {
    if (!p.alive) continue;
    const cause = hazardAt(level, work, p.x, p.y, work.tick) ?? (shot.has(p.y * W + p.x) ? 'shot' : null);
    if (cause) {
      p.alive = false;
      p.cooldown = 0;
      delete p.slide;
      events.push({ type: 'died', player: p.id, cause });
    }
  }

  // 3. Objets (par id croissant). Une caisse et un joueur ne partagent jamais une case :
  // un objet caché sous une caisse ne peut être pris qu'une fois la caisse déplacée.
  const remaining: ItemState[] = [];
  for (const item of work.items) {
    const p = work.players.find((q) => q.alive && q.x === item.x && q.y === item.y);
    if (!p) {
      remaining.push(item);
      continue;
    }
    if (item.kind === 'sablier') {
      if (work.ticksLeft !== null) work.ticksLeft += HOURGLASS_TICKS;
    } else if (item.kind === 'charge') {
      // Sans effet pour un pouvoir pas encore débloqué.
      if (item.power && work.powers.includes(item.power)) {
        p.charges = { ...p.charges, [item.power]: p.charges[item.power] + 1 };
      }
    } else if (item.kind === 'coeur') {
      p.hearts += 1;
    } else {
      p.undos += 1;
    }
    events.push({ type: 'itemTaken', player: p.id, item: item.id, kind: item.kind });
  }
  work.items = remaining;

  // 4. Résurrections (coop) : fantômes par id croissant, porteurs par id croissant.
  // Un joueur parti (déconnecté) n'est jamais ramené : ce serait un corps immobile.
  if (work.playerCount > 1) {
    for (const ghost of work.players) {
      if (ghost.alive || ghost.gone) continue;
      for (const carrier of work.players) {
        if (!carrier.alive || carrier.hearts <= 0) continue;
        const cell = safeNeighbour(work, carrier);
        if (!cell) continue;
        ghost.alive = true;
        ghost.x = cell.x;
        ghost.y = cell.y;
        ghost.facing = 'down';
        ghost.cooldown = TURN_TICKS;
        delete ghost.slide;
        carrier.hearts -= 1;
        events.push({ type: 'revived', player: ghost.id, by: carrier.id });
        break;
      }
    }
  }
}

/**
 * Première case voisine (haut, bas, gauche, droite) où un fantôme peut revenir : sol ou objectif
 * ou bouton, sans caisse ni joueur vivant. Jamais sur une porte, une trappe, des piques ou la lave.
 */
function safeNeighbour(work: TickWork, p: PlayerState): { x: number; y: number } | null {
  for (const [dx, dy] of NEIGHBOURS) {
    const x = p.x + dx;
    const y = p.y + dy;
    const t = cellAt(work.level, work, x, y);
    if (t !== 'floor' && t !== 'goal' && t !== 'button') continue;
    if (work.boxes.some((b) => b.x === x && b.y === y)) continue;
    if (work.players.some((q) => q.alive && q.x === x && q.y === y)) continue;
    return { x, y };
  }
  return null;
}

/**
 * Retour arrière (solo) : `before` est l'état juste avant le dernier pas réussi du joueur
 * (le client garde cet historique), `now` l'état actuel. Les positions (joueur, caisses, cases
 * changées) reviennent à `before` ; le temps, le tick, les objets ramassés et l'inventaire
 * restent ceux de `now`, moins un retour arrière. Null si impossible (coop, partie finie,
 * aucun retour arrière en poche).
 */
export function applyUndo(before: GameState, now: GameState): GameState | null {
  if (now.playerCount !== 1 || now.status !== 'playing') return null;
  const cur = now.players[0]!;
  const old = before.players[0]!;
  if (cur.undos <= 0) return null;
  const player: PlayerState = {
    ...cur,
    x: old.x,
    y: old.y,
    facing: old.facing,
    alive: true,
    cooldown: 0,
    lastMove: old.lastMove,
    undos: cur.undos - 1,
  };
  if (old.slide) player.slide = old.slide;
  else delete player.slide;
  return {
    ...now,
    boxes: before.boxes.map((b) => ({ ...b })),
    cells: { ...before.cells },
    players: [player],
  };
}
