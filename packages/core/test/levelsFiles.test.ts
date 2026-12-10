import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createState, parseLevel, step, terrainAt, TURN_TICKS, WORLDS } from '@sokoban/core';
import type { Dir, GameState, LevelDef } from '@sokoban/core';

const levelsDir = resolve(import.meta.dirname, '../../../levels');
const manifest = JSON.parse(readFileSync(resolve(levelsDir, 'manifest.json'), 'utf8')) as {
  main: string[];
  coop: string[];
};

describe('niveaux convertis', () => {
  it('contient 140 niveaux principaux', () => {
    expect(manifest.main.length).toBe(140);
  });

  manifest.main.forEach((path, i) => {
    it(`${path} est valide`, () => {
      const text = readFileSync(resolve(levelsDir, path), 'utf8');
      const l = parseLevel(path.replace(/\.txt$/, ''), text);
      expect(l.starts.length).toBe(4);
      expect(l.world).toBe(WORLDS[Math.floor(i / 20)]);
      expect(l.timeLimitSec).toBeNull();
      expect(() => createState(l, 4, 180)).not.toThrow();
      const boxCells = new Set(l.boxes.map((b) => `${b.x},${b.y}`));
      for (const s of l.starts.slice(1)) {
        expect(terrainAt(l, s.x, s.y)).not.toBe('goal');
        expect(boxCells.has(`${s.x},${s.y}`)).toBe(false);
      }
    });
  });
});

// --- Niveaux coop ------------------------------------------------------------

const DIRS: Record<string, Dir> = { U: 'up', D: 'down', L: 'left', R: 'right' };

const loadCoop = (path: string): LevelDef =>
  parseLevel(path.replace(/\.txt$/, ''), readFileSync(resolve(levelsDir, path), 'utf8'));

/**
 * Rejoue une solution. Chaque coup donne l'intention de chaque joueur
 * (`U` `D` `L` `R`, ou `.` pour rester immobile) : `'DL'` = J1 en bas, J2 à gauche.
 * Avant un coup, on attend que les joueurs concernés soient prêts (temps de recharge),
 * puis on rejoue jusqu'à ce que chacun ait bougé (un joueur qui doit d'abord se tourner
 * vers une caisse ou un coéquipier le fait) ; échec si personne ne bouge 3 fois.
 */
function play(level: LevelDef, playerCount: 1 | 2 | 3 | 4, moves: string[]): GameState {
  let state = createState(level, playerCount, 600);
  const idle: (Dir | null)[] = Array<Dir | null>(playerCount).fill(null);
  moves.forEach((move, i) => {
    expect(move.length, `coup ${i} (${move})`).toBe(playerCount);
    expect(state.status, `coup ${i} (${move})`).toBe('playing');
    const intents = [...move].map((c) => (c === '.' ? null : DIRS[c]!));
    const pending = new Set(intents.flatMap((d, p) => (d ? [p] : [])));
    while ([...pending].some((p) => state.players[p]!.cooldown > 1)) {
      state = step(level, state, idle).state;
    }
    for (let stuck = 0; pending.size > 0; ) {
      const r = step(level, state, intents.map((d, p) => (pending.has(p) ? d : null)));
      state = r.state;
      let moved = false;
      for (const e of r.events) {
        if (e.type === 'moved' && pending.delete(e.player)) moved = true;
        // Se tourner avant de pousser n'est pas un blocage : on attend la fin du tour.
        if (e.type === 'turned') stuck = -TURN_TICKS;
      }
      if (!moved && ++stuck >= 3) throw new Error(`coup ${i} (${move}) : personne n'a bougé`);
    }
  });
  return state;
}

/** Solutions écrites à la main, par niveau et par nombre de joueurs. */
const SOLUTIONS: Record<string, Partial<Record<1 | 2 | 3 | 4, string[]>>> = {
  'coop/001.txt': {
    1: ['R', 'R', 'D', 'D', 'D'],
    2: ['RL', 'RL', 'D.', '.L', 'DD', 'DD'],
    // J3 et J4 restent dans leur coin : la caisse A pèse 2, deux poussées suffisent.
    4: ['RL..', 'RL..', 'D...', '.L..', 'DD..', 'DD..'],
  },
  'coop/002.txt': {
    1: [
      ...['D', 'D', 'D'], // la caisse lourde, seul
      ...['L', 'L', 'U', 'U', 'U', 'R', 'U', 'L'], // caisse de gauche
      ...['R', 'R', 'R', 'D', 'D', 'D', 'R', 'U', 'U', 'L', 'U', 'R'], // caisse de droite
    ],
    2: [
      ...['DD', 'DD', 'DD'], // la caisse lourde, à deux
      ...['LR', 'LR', 'UU', 'UU', 'UL', 'RU', 'UR', 'L.'], // on se sépare
    ],
  },
  'coop/003.txt': {
    1: ['D', 'D', 'L', 'D', 'R', 'R', 'R'],
    2: ['D.', 'D.', 'L.', 'D.', 'R.', 'R.', 'R.'],
    3: [
      ...['DDD', 'DDD'], // à trois vers le bas
      ...['LLL', 'DLL', '.DL', '.DD', '..D', '..D'], // on se replace à gauche
      ...['RRR', 'RRR', 'RRR'], // à trois vers la droite
    ],
  },
};

describe('niveaux coop', () => {
  it('contient 3 niveaux coop', () => {
    expect(manifest.coop).toEqual(['coop/001.txt', 'coop/002.txt', 'coop/003.txt']);
  });

  manifest.coop.forEach((path) => {
    describe(path, () => {
      it('est valide, avec 4 départs et au moins une caisse lourde', () => {
        const l = loadCoop(path);
        expect(l.world).toBe('classique');
        expect(l.starts.length).toBe(4);
        expect(l.boxes.some((b) => b.weight > 1)).toBe(true);
        expect(() => createState(l, 4, 180)).not.toThrow();
        const boxCells = new Set(l.boxes.map((b) => `${b.x},${b.y}`));
        for (const s of l.starts.slice(1)) {
          expect(terrainAt(l, s.x, s.y)).toBe('floor');
          expect(boxCells.has(`${s.x},${s.y}`)).toBe(false);
        }
      });

      it("n'est pas gagné d'avance", () => {
        const l = loadCoop(path);
        expect(l.boxes.some((b) => terrainAt(l, b.x, b.y) !== 'goal')).toBe(true);
        expect(step(l, createState(l, 2, 600), [null, null]).state.status).toBe('playing');
      });

      for (const [count, moves] of Object.entries(SOLUTIONS[path] ?? {})) {
        it(`se résout à ${count} joueur(s)`, () => {
          const l = loadCoop(path);
          expect(play(l, Number(count) as 1 | 2 | 3 | 4, moves).status).toBe('won');
        });
      }
    });
  });

  it('a une solution solo et à 2 joueurs pour chaque niveau', () => {
    for (const path of manifest.coop) {
      expect(SOLUTIONS[path]?.[1], path).toBeDefined();
      expect(SOLUTIONS[path]?.[2], path).toBeDefined();
    }
    expect(SOLUTIONS['coop/003.txt']?.[3]).toBeDefined();
    expect(SOLUTIONS['coop/001.txt']?.[4]).toBeDefined();
  });

  it('coop/001 : à 2 joueurs, un joueur seul ne pousse pas la caisse A', () => {
    const l = loadCoop('coop/001.txt');
    let s = play(l, 2, ['R.', 'R.', 'D.']); // J1 juste au-dessus de la caisse
    while (s.players[0]!.cooldown > 1) s = step(l, s, [null, null]).state; // J1 prêt
    const box = s.boxes[0]!;
    expect(box.weight).toBe(2);
    expect(s.players[0]!.y).toBe(box.y - 1);
    expect(s.players[0]!.x).toBe(box.x);
    const r = step(l, s, ['down', null]);
    expect(r.events).toContainEqual({ type: 'blocked', player: 0 });
    expect(r.state.boxes[0]).toEqual(box);
  });

  it('coop/003 : à 3 joueurs, deux joueurs ne poussent pas la caisse B', () => {
    const l = loadCoop('coop/003.txt');
    const s = createState(l, 3, 600);
    const box = s.boxes[0]!;
    expect(box.weight).toBe(3);
    // J1 et J2 poussent vers le bas, J3 reste en retrait.
    const r = step(l, s, ['down', 'down', null]);
    expect(r.events).toContainEqual({ type: 'blocked', player: 0 });
    expect(r.state.boxes[0]).toEqual(box);
  });
});
