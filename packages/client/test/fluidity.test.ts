// Fluidité de bout en bout, sans Phaser : la session solo produit les ticks, le rendu les suit
// avec les mêmes Track que BoardView, et on échantillonne la position affichée à chaque image
// (30, 60, 120 et 144 Hz, avec ou sans gigue des images).

import { describe, expect, it } from 'vitest';
import { parseLevel, TICK_MS } from '@sokoban/core';
import type { Dir, GameState } from '@sokoban/core';
import { LocalSession } from '../src/session/LocalSession';
import { attachedBoxAt, forcedMoveMs, moveDurationMs, Track, type PushAttach } from '../src/render/motion';
import { forcedMovers } from '../src/render/terrainLook';

const CORRIDOR = parseLevel(
  'test/couloir',
  ['name: Couloir', 'world: canyon', '---', '################', '#@          $ .#', '#              #', '################'].join('\n'),
);

interface Frame {
  t: number;
  x: number;
  boxX: number;
}

/**
 * Joue `script` (instant → direction) dans une session solo et renvoie la position affichée du
 * joueur et de la caisse à chaque image. `jitterMs` : écart aléatoire (déterministe) des images.
 */
function play(hz: number, script: { at: number; dir: Dir | null }[], endMs: number, jitterMs = 0): Frame[] {
  const session = new LocalSession(CORRIDOR, 600);
  const p0 = session.state.players[0]!;
  const player = new Track(p0.x, p0.y);
  const box = new Track(session.state.boxes[0]!.x, session.state.boxes[0]!.y);
  let push: PushAttach | null = null;
  // Comme BoardView : la caisse suit son pousseur tant que la poussée n'est pas finie.
  const boxAt = (t: number): { x: number; y: number } => {
    const own = box.position(t);
    if (!push) return own;
    const p = attachedBoxAt(push, own, player.position(t), box.cellX, box.cellY, t);
    if (p.done) {
      push = null;
      if (p.x === box.cellX && p.y === box.cellY) box.place(p.x, p.y);
    }
    return p;
  };
  let now = 0;
  session.onChange((st: GameState, _events, at) => {
    const t = at ?? now;
    const b = st.boxes[0]!;
    const p = st.players[0]!;
    if (b.x !== box.cellX || b.y !== box.cellY) {
      const shown = boxAt(t);
      const pushed = p.x === box.cellX && p.y === box.cellY;
      push = pushed ? { dx: b.x - box.cellX, dy: b.y - box.cellY, fromX: shown.x, fromY: shown.y, until: t + 2000 } : null;
      box.moveTo(b.x, b.y, moveDurationMs('push'), t);
    }
    if (p.x !== player.cellX || p.y !== player.cellY) player.moveTo(p.x, p.y, moveDurationMs(p.lastMove ?? 'walk'), t);
  });
  const frames: Frame[] = [];
  let seed = 7;
  let last = 0;
  let next = 0;
  for (let k = 1; k * (1000 / hz) <= endMs; k++) {
    seed = (seed * 16807) % 2147483647;
    now = k * (1000 / hz) + (jitterMs > 0 ? (seed / 2147483647 - 0.5) * jitterMs : 0);
    while (next < script.length && script[next]!.at <= now) session.setIntent(script[next++]!.dir);
    session.update(now - last, now);
    last = now;
    frames.push({ t: now, x: player.position(now).x, boxX: boxAt(now).x });
  }
  return frames;
}

/** Vitesses affichées (cases/s) entre deux images de [from, to]. */
function speeds(frames: Frame[], from: number, to: number): number[] {
  const out: number[] = [];
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1]!;
    const b = frames[i]!;
    if (a.t >= from && b.t <= to) out.push(((b.x - a.x) / (b.t - a.t)) * 1000);
  }
  return out;
}

describe('fluidité de la marche', () => {
  for (const hz of [30, 60, 120, 144]) {
    for (const jitter of [0, 4]) {
      it(`${hz} Hz, gigue ${jitter} ms : vitesse constante d'un pas à l'autre`, () => {
        const frames = play(hz, [{ at: 10, dir: 'right' }, { at: 1500, dir: null }], 1500, jitter);
        // Une fois le léger retard de départ installé (2 pas), la vitesse ne varie plus.
        const v = speeds(frames, 500, 1450);
        const target = 1000 / moveDurationMs('walk');
        for (const s of v) expect(Math.abs(s - target) / target).toBeLessThan(0.01);
      });
    }
  }
});

describe('fluidité de la poussée', () => {
  for (const hz of [30, 60, 144]) {
    it(`${hz} Hz : marche puis poussée, la caisse ne part qu'au contact et ne passe jamais sous le perso`, () => {
      // Le joueur marche 10 cases puis pousse la caisse (déjà tourné vers elle) jusqu'à l'objectif.
      const frames = play(hz, [{ at: 10, dir: 'right' }], 3000, 3);
      const start = CORRIDOR.boxes[0]!.x;
      for (const f of frames) {
        const gap = f.boxX - f.x;
        expect(gap).toBeGreaterThanOrEqual(1 - 1e-9); // jamais sous le perso
        if (f.boxX > start) expect(gap).toBeLessThanOrEqual(1 + 1e-9); // en mouvement : au contact
      }
      expect(frames[frames.length - 1]!.boxX).toBe(start + 2);
      // Vitesse de poussée régulière, une fois lancée.
      const pushStart = frames.find((f) => f.boxX > start)!.t;
      const v = speeds(frames, pushStart + 250, pushStart + 380);
      for (const s of v) expect(s).toBeGreaterThan(0);
    });
  }
});

describe('fluidité sur la glace', () => {
  const ICE = parseLevel(
    'test/glace',
    ['name: Glace', 'world: glace', '---', '################', '#@=========    #', '#            $.#', '################'].join('\n'),
  );

  for (const phase of [0, TICK_MS]) {
    it(`entrée sur la glace (phase ${phase} ms) : pas de pic de vitesse, puis 1 case par glissade`, () => {
      const session = new LocalSession(ICE, 600);
      const track = new Track(1, 1);
      let now = 0;
      session.onChange((st: GameState, events, at) => {
        const p = st.players[0]!;
        if (p.x === track.cellX) return;
        // Comme BoardView : un déplacement forcé prolonge le pas qu'il interrompt.
        const cause = forcedMovers(events).players.get(0);
        track.moveTo(p.x, p.y, cause ? forcedMoveMs(cause) : moveDurationMs(p.lastMove ?? 'walk'), at ?? now, { extend: !!cause });
      });
      session.update(phase, phase);
      let last = phase;
      let prev = 1;
      const slide = 1000 / forcedMoveMs('ice');
      let peak = 0;
      session.setIntent('right');
      for (let k = 1; k < 90; k++) {
        now = phase + (k * 1000) / 60;
        if (now > phase + 140) session.setIntent(null);
        session.update(now - last, now);
        last = now;
        const x = track.position(now).x;
        peak = Math.max(peak, (x - prev) * 60);
        prev = x;
      }
      // Avant : 13,2 cases/s au premier pas de glissade (32 % de trop).
      expect(peak).toBeLessThan(slide * 1.2);
      expect(session.state.players[0]!.x).toBe(11);
    });
  }
});
