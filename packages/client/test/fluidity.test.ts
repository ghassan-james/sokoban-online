// Fluidité de bout en bout, sans Phaser : la session solo produit les ticks, le rendu les suit
// avec les mêmes Track que BoardView, et on échantillonne la position affichée à chaque image
// (30, 60, 120 et 144 Hz, avec ou sans gigue des images).

import { describe, expect, it } from 'vitest';
import { parseLevel } from '@sokoban/core';
import type { Dir, GameState } from '@sokoban/core';
import { LocalSession } from '../src/session/LocalSession';
import { moveDurationMs, Track } from '../src/render/motion';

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
  let now = 0;
  session.onChange((st: GameState, _events, at) => {
    const t = at ?? now;
    const p = st.players[0]!;
    if (p.x !== player.cellX || p.y !== player.cellY) player.moveTo(p.x, p.y, moveDurationMs(p.lastMove ?? 'walk'), t);
    const b = st.boxes[0]!;
    if (b.x !== box.cellX || b.y !== box.cellY) box.moveTo(b.x, b.y, moveDurationMs('push'), t);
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
    frames.push({ t: now, x: player.position(now).x, boxX: box.position(now).x });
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
