import { describe, expect, it } from 'vitest';
import {
  attachedBoxAt,
  boxBounce,
  combineDirs,
  CORRECTION_MS,
  forcedMoveMs,
  glideAt,
  idlePose,
  moveDurationMs,
  pushedAlong,
  shakeOffset,
  STEP_BACK_DEFER_MS,
  STOP_MS,
  Track,
  turnPivot,
} from '../src/render/motion';

describe('moveDurationMs', () => {
  it('ticks du mouvement × TICK_MS', () => {
    expect(moveDurationMs('walk')).toBe(150);
    expect(moveDurationMs('diagonal')).toBe(200);
    expect(moveDurationMs('push')).toBe(200);
  });
});

describe('combineDirs', () => {
  it('deux touches orthogonales donnent une diagonale', () => {
    expect(combineDirs(['up', 'right'])).toBe('upRight');
    expect(combineDirs(['right', 'up'])).toBe('upRight');
    expect(combineDirs(['down', 'left'])).toBe('downLeft');
  });

  it('une seule touche : elle-même ; aucune : null', () => {
    expect(combineDirs(['left'])).toBe('left');
    expect(combineDirs([])).toBeNull();
  });

  it('directions opposées : la plus récente', () => {
    expect(combineDirs(['up', 'down'])).toBe('down');
    expect(combineDirs(['right', 'left'])).toBe('left');
    expect(combineDirs(['up', 'right', 'down'])).toBe('downRight');
  });

  it("relâcher une touche d'une diagonale donne l'orthogonale restante", () => {
    const pressed: ('up' | 'right')[] = ['up', 'right'];
    expect(combineDirs(pressed)).toBe('upRight');
    pressed.splice(pressed.indexOf('up'), 1);
    expect(combineDirs(pressed)).toBe('right');
  });
});

describe('glideAt', () => {
  const g = { fromX: 0, fromY: 0, toX: 1, toY: 0, start: 1000, duration: 150 };

  it('linéaire pendant la durée du pas, en gardant une réserve pour la décélération', () => {
    const reserve = STOP_MS / (2 * 150 + STOP_MS);
    expect(glideAt(g, 1000).x).toBe(0);
    expect(glideAt(g, 1075).x).toBeCloseTo((1 - reserve) / 2);
    expect(glideAt(g, 1150).x).toBeCloseTo(1 - reserve);
    expect(glideAt(g, 1150).moving).toBe(true);
  });

  it('sans pas suivant, la décélération de STOP_MS termine sur la case, à vitesse continue', () => {
    const atEnd = glideAt(g, 1150).x;
    const justAfter = glideAt(g, 1151).x;
    const justBefore = glideAt(g, 1149).x;
    // Vitesse juste avant et juste après la fin de la partie linéaire : la même.
    expect(justAfter - atEnd).toBeCloseTo(atEnd - justBefore, 4);
    expect(glideAt(g, 1150 + STOP_MS).x).toBe(1);
    expect(glideAt(g, 1150 + STOP_MS).moving).toBe(false);
    expect(glideAt(g, 5000)).toEqual({ x: 1, y: 0, moving: false });
  });

  it('glisse nulle : sur place, immobile', () => {
    expect(glideAt({ ...g, toX: 0 }, 1100)).toEqual({ x: 0, y: 0, moving: false });
  });
});

describe('Track', () => {
  it('un pas qui suit repart de la position affichée (pas de retour en arrière)', () => {
    const t = new Track(0, 0);
    t.moveTo(1, 0, 150, 0);
    const shown = t.position(150).x;
    t.moveTo(2, 0, 150, 150);
    expect(t.position(150).x).toBeCloseTo(shown);
    expect(t.position(160).x).toBeGreaterThan(shown);
  });

  it('marche continue : vitesse constante d’un pas à l’autre', () => {
    const t = new Track(0, 0);
    t.moveTo(1, 0, 150, 0);
    t.moveTo(2, 0, 150, 150);
    t.moveTo(3, 0, 150, 300);
    const v1 = t.position(400).x - t.position(390).x;
    const v2 = t.position(440).x - t.position(430).x;
    expect(v1).toBeCloseTo(v2, 6);
    // La vitesse tend vers 1 case par durée de pas (la réserve converge en quelques pas).
    expect(v1).toBeCloseTo(10 / 150, 3);
  });

  it('place : pose sans animation', () => {
    const t = new Track(0, 0);
    t.moveTo(1, 0, 150, 0);
    t.place(4, 2);
    expect(t.position(10)).toEqual({ x: 4, y: 2, moving: false });
    expect([t.cellX, t.cellY]).toEqual([4, 2]);
  });

  it('un saut de plus d’une case est un recalage de CORRECTION_MS au plus', () => {
    const t = new Track(0, 0);
    t.moveTo(3, 0, 200, 0);
    expect(t.position(CORRECTION_MS + STOP_MS).x).toBe(3);
  });

  it('recul différé : montré seulement s’il dure STEP_BACK_DEFER_MS', () => {
    const t = new Track(0, 0);
    t.moveTo(1, 0, 150, 0);
    t.moveTo(0, 0, 150, 40, { deferStepBack: true });
    expect(t.deferring).toBe(true);
    expect([t.cellX, t.cellY]).toEqual([1, 0]);
    t.update(40 + STEP_BACK_DEFER_MS - 1);
    expect(t.deferring).toBe(true);
    const before = t.position(40 + STEP_BACK_DEFER_MS).x;
    t.update(40 + STEP_BACK_DEFER_MS);
    expect(t.deferring).toBe(false);
    expect([t.cellX, t.cellY]).toEqual([0, 0]);
    // Repart de la position affichée, puis glisse vers la case de départ.
    expect(t.position(40 + STEP_BACK_DEFER_MS).x).toBeCloseTo(before);
    expect(t.position(1000).x).toBe(0);
  });

  it('recul démenti avant le délai : annulé, la glisse continue', () => {
    const t = new Track(0, 0);
    t.moveTo(1, 0, 150, 0);
    t.moveTo(0, 0, 150, 40, { deferStepBack: true });
    t.moveTo(1, 0, 150, 60, { deferStepBack: true });
    expect(t.deferring).toBe(false);
    t.update(200);
    expect([t.cellX, t.cellY]).toEqual([1, 0]);
    expect(t.position(1000).x).toBe(1);
  });

  it('demi-tour voulu après la fin du pas : pas de délai', () => {
    const t = new Track(0, 0);
    t.moveTo(1, 0, 150, 0);
    t.moveTo(0, 0, 150, 150, { deferStepBack: true });
    expect(t.deferring).toBe(false);
    expect([t.cellX, t.cellY]).toEqual([0, 0]);
  });

  it('sans deferStepBack, le recul est immédiat', () => {
    const t = new Track(0, 0);
    t.moveTo(1, 0, 150, 0);
    t.moveTo(0, 0, 150, 40);
    expect(t.deferring).toBe(false);
    expect([t.cellX, t.cellY]).toEqual([0, 0]);
  });
});

describe('poses', () => {
  it('respiration de 2,5 % au plus ; pas d’attente avant 4 s', () => {
    for (let now = 0; now < 5000; now += 37) {
      const p = idlePose(1000, now);
      expect(p.breath).toBeGreaterThanOrEqual(0.975);
      expect(p.breath).toBeLessThanOrEqual(1.025);
      expect(p.fidget).toBe(0);
    }
  });

  it('clignement de temps en temps, attente après 4 s', () => {
    const blinks = Array.from({ length: 400 }, (_, i) => idlePose(0, i * 20).blink).filter(Boolean).length;
    expect(blinks).toBeGreaterThan(0);
    expect(blinks).toBeLessThan(40);
    const fidgets = Array.from({ length: 100 }, (_, i) => idlePose(4000 + i * 10, 0).fidget);
    expect(fidgets.some((f) => f !== 0)).toBe(true);
  });

  it('pivot, tremblement et rebond reviennent au repos', () => {
    expect(turnPivot(40)).toBeLessThan(1);
    expect(turnPivot(80)).toBe(1);
    expect(Math.abs(shakeOffset(10))).toBeLessThanOrEqual(2);
    expect(shakeOffset(120)).toBe(0);
    expect(boxBounce(130)).toBeGreaterThan(1);
    expect(boxBounce(300)).toBe(1);
  });
});

describe('Track avec délai', () => {
  it('delayMs : la glisse attend, puis part de la position de départ', () => {
    const t = new Track(0, 0);
    t.moveTo(1, 0, 200, 0, { delayMs: 100 });
    expect([t.cellX, t.cellY]).toEqual([1, 0]);
    expect(t.position(50).x).toBe(0);
    expect(t.position(100).x).toBe(0);
    expect(t.position(200).x).toBeGreaterThan(0);
    expect(t.position(100 + 200 + STOP_MS).x).toBe(1);
  });
});

describe('déplacements forcés et sauts', () => {
  it('forcedMoveMs : glace 2 ticks, tapis 4 ticks', () => {
    expect(forcedMoveMs('ice')).toBe(100);
    expect(forcedMoveMs('conveyor')).toBe(200);
  });

  it('far : un saut de plusieurs cases garde toute sa durée (téléporteur)', () => {
    const t = new Track(0, 0);
    t.moveTo(4, 0, 300, 0, { far: true });
    expect(t.position(150).x).toBeGreaterThan(1);
    expect(t.position(150).x).toBeLessThan(3);
    const short = new Track(0, 0);
    short.moveTo(4, 0, 300, 0);
    expect(short.position(CORRECTION_MS + STOP_MS).x).toBe(4); // recalage rapide par défaut
  });
});

describe('caisse poussée collée au pousseur', () => {
  it('pushedAlong : une case devant le pousseur, entre le départ et l’arrivée', () => {
    expect(pushedAlong(3.8, 1, 5, 6)).toBe(5); // pas encore au contact : la caisse attend
    expect(pushedAlong(4.4, 1, 5, 6)).toBeCloseTo(5.4);
    expect(pushedAlong(5.5, 1, 5, 6)).toBe(6); // jamais au-delà de sa case
    expect(pushedAlong(6.2, -1, 5, 4)).toBe(5); // vers la gauche
    expect(pushedAlong(5.7, -1, 5, 4)).toBeCloseTo(4.7);
  });

  it('attachedBoxAt : l’autre axe suit la glisse propre ; fini à l’arrivée ou à l’échéance', () => {
    const a = { dx: 1, dy: 0, fromX: 5, fromY: 2, until: 1000 };
    expect(attachedBoxAt(a, { x: 5.3, y: 2 }, { x: 4.1, y: 2 }, 6, 2, 500)).toEqual({ x: 5.1, y: 2, done: false });
    expect(attachedBoxAt(a, { x: 5.9, y: 2 }, { x: 5, y: 2 }, 6, 2, 500)).toEqual({ x: 6, y: 2, done: true });
    expect(attachedBoxAt(a, { x: 5.9, y: 2 }, { x: 3, y: 2 }, 6, 2, 1001)).toEqual({ x: 5.9, y: 2, done: true });
  });
});

describe('Track : déplacement forcé et reprise', () => {
  it('extend : un déplacement forcé qui interrompt un pas dure en plus la moitié de ce qui restait', () => {
    const t = new Track(0, 0);
    t.moveTo(1, 0, 150, 0);
    t.moveTo(2, 0, 100, 50, { extend: true }); // 100 ms restaient au pas : +50 ms
    expect(t.position(50 + 150).moving).toBe(true);
    expect(t.position(50 + 150 + STOP_MS).x).toBe(2);
    const u = new Track(0, 0);
    u.moveTo(1, 0, 100, 0, { extend: true }); // rien à prolonger
    expect(u.position(100 + STOP_MS).x).toBe(1);
  });

  it('startFrom : le pas suivant repart de la position montrée', () => {
    const t = new Track(0, 0);
    t.moveTo(1, 0, 200, 0);
    t.startFrom(0.25, 0, 100);
    expect(t.position(100).x).toBeCloseTo(0.25);
    t.moveTo(2, 0, 200, 100);
    expect(t.position(100).x).toBeCloseTo(0.25);
  });
});

describe('Track : virage sans couper le coin', () => {
  it('marche à droite puis vers le bas : passe par la case du pas précédent', () => {
    const t = new Track(0, 0);
    t.moveTo(1, 0, 150, 0);
    t.moveTo(2, 0, 150, 150); // marche continue : léger retard
    expect(t.position(300).x).toBeLessThan(2);
    t.moveTo(2, 1, 150, 300); // virage
    let leftRow = false;
    for (let now = 300; now <= 600; now += 5) {
      const p = t.position(now);
      // Tant qu'il n'a pas atteint x = 2, il reste sur la ligne y = 0 ; ensuite il descend en x = 2.
      if (p.y > 1e-9) {
        expect(p.x).toBeCloseTo(2, 9);
        leftRow = true;
      }
    }
    expect(leftRow).toBe(true);
    expect(t.position(600)).toMatchObject({ x: 2, y: 1 });
  });

  it('demi-tour ou ligne droite : pas de coin', () => {
    const t = new Track(0, 0);
    t.moveTo(1, 0, 150, 0);
    t.moveTo(2, 0, 150, 150);
    t.moveTo(3, 0, 150, 300);
    expect(t.position(310).y).toBe(0);
    const u = new Track(0, 0);
    u.moveTo(1, 0, 150, 0);
    u.moveTo(0, 0, 150, 100); // demi-tour : tout droit vers l'arrière
    const p = u.position(150);
    expect(p.y).toBe(0);
    expect(p.x).toBeLessThan(u.position(100).x);
  });
});
