// Ce qui se passe après les déplacements d'un tick : caisses englouties, morts, objets ramassés,
// résurrections. Plus le retour arrière du solo. Fonctions pures et déterministes.
//
// Pour ajouter un terrain (glace, sol fissuré, tapis, tourelles…) : un mouvement forcé se place
// avant `afterMoves` dans `step` ; un nouveau danger s'ajoute dans `hazardAt` (terrain.ts) ;
// un changement de case s'écrit dans `work.cells`.

import { cellAt, hazardAt, rhythmActive } from './terrain';
import { HOURGLASS_TICKS, TURN_TICKS } from './types';
import type {
  BoxState,
  GameEvent,
  GameState,
  ItemState,
  LevelDef,
  PlayerState,
  PowerId,
  Terrain,
} from './types';

/** État de travail d'un tick, modifié sur place par `afterMoves` (copies faites par `step`). */
export interface TickWork {
  level: LevelDef;
  playerCount: number;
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
 * 1. une caisse sur la lave, ou sur une trappe ouverte, disparaît et la case devient du sol ;
 * 2. un joueur vivant sur un danger meurt (fantôme, il reste sur sa case) ;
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
    const cause = t === 'lava' ? 'lava' : t === 'trap' && rhythmActive(level.rhythm, work.tick) ? 'trap' : null;
    if (cause) {
      work.cells[b.y * W + b.x] = 'floor';
      events.push({ type: 'boxSunk', box: b.id, x: b.x, y: b.y, cause });
    } else {
      kept.push(b);
    }
  }
  work.boxes = kept;

  // 2. Morts.
  for (const p of work.players) {
    if (!p.alive) continue;
    const cause = hazardAt(level, work, p.x, p.y, work.tick);
    if (cause) {
      p.alive = false;
      p.cooldown = 0;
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
  if (work.playerCount > 1) {
    for (const ghost of work.players) {
      if (ghost.alive) continue;
      for (const carrier of work.players) {
        if (!carrier.alive || carrier.hearts <= 0) continue;
        const cell = safeNeighbour(work, carrier);
        if (!cell) continue;
        ghost.alive = true;
        ghost.x = cell.x;
        ghost.y = cell.y;
        ghost.facing = 'down';
        ghost.cooldown = TURN_TICKS;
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
  return {
    ...now,
    boxes: before.boxes.map((b) => ({ ...b })),
    cells: { ...before.cells },
    players: [
      {
        ...cur,
        x: old.x,
        y: old.y,
        facing: old.facing,
        alive: true,
        cooldown: 0,
        lastMove: old.lastMove,
        undos: cur.undos - 1,
      },
    ],
  };
}
