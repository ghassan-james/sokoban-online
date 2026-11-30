// Barre du haut : monde, niveau, chrono et score.

import * as Phaser from 'phaser';
import { TICK_MS } from '@sokoban/core';
import type { GameState, LevelDef } from '@sokoban/core';
import { themeFor } from '../themes';
import { NO_INSETS, type Insets } from '../touchControls';

const FONT = 'Segoe UI, Arial, sans-serif';
const TEXT = '#ffffff';
const MUTED = '#9fb3c8';
const DANGER = '#ff5c5c';
/** Seuil (secondes) à partir duquel le chrono passe au rouge. */
const DANGER_SEC = 30;

export function hudHeight(viewW: number): number {
  return viewW < 600 ? 52 : 64;
}

/** Secondes restantes, arrondies au-dessus (le chrono affiche 0:00 seulement à la fin). `null` : sans limite, pas de chrono. */
export function secondsLeft(state: GameState): number | null {
  if (state.ticksLeft === null) return null;
  return Math.max(0, Math.ceil((state.ticksLeft * TICK_MS) / 1000));
}

export function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export class Hud {
  private readonly bar: Phaser.GameObjects.Rectangle;
  private readonly world: Phaser.GameObjects.Text;
  private readonly levelName: Phaser.GameObjects.Text;
  private readonly clock: Phaser.GameObjects.Text;
  private readonly score: Phaser.GameObjects.Text;
  private lastSec: number | null = -1;
  private scoreGap = 24;

  constructor(scene: Phaser.Scene, level: LevelDef) {
    const theme = themeFor(level.world);
    const accent = `#${theme.accent.toString(16).padStart(6, '0')}`;
    this.bar = scene.add.rectangle(0, 0, 1, 1, 0x06101c, 0.72).setOrigin(0).setDepth(50);
    this.world = scene.add
      .text(0, 0, theme.name.toUpperCase(), { fontFamily: FONT, fontStyle: 'bold', color: accent })
      .setOrigin(0, 0.5)
      .setDepth(51);
    this.levelName = scene.add
      .text(0, 0, level.name, { fontFamily: FONT, color: TEXT })
      .setOrigin(0, 0.5)
      .setDepth(51);
    this.clock = scene.add
      .text(0, 0, '', { fontFamily: FONT, fontStyle: 'bold', color: TEXT })
      .setOrigin(1, 0.5)
      .setDepth(51);
    this.score = scene.add
      .text(0, 0, '', { fontFamily: FONT, color: MUTED })
      .setOrigin(1, 0.5)
      .setDepth(51);
    this.setScore(0);
  }

  /** `insets` : encoches (écran tactile) ; la barre descend sous celle du haut, le texte évite les côtés. */
  layout(viewW: number, insets: Insets = NO_INSETS): void {
    const h = hudHeight(viewW);
    const small = viewW < 600;
    const pad = small ? 12 : 22;
    const mid = insets.top + h / 2;
    this.bar.setSize(viewW, insets.top + h);
    this.world.setFontSize(small ? 13 : 16).setPosition(pad + insets.left, small ? mid - 9 : mid - 10);
    this.levelName.setFontSize(small ? 15 : 20).setPosition(pad + insets.left, small ? mid + 10 : mid + 12);
    this.clock.setFontSize(small ? 22 : 28).setPosition(viewW - pad - insets.right, mid);
    this.score.setFontSize(small ? 13 : 16).setY(mid);
    this.scoreGap = small ? 14 : 24;
    this.placeScore();
  }

  update(state: GameState): void {
    const sec = secondsLeft(state);
    if (sec === this.lastSec) return;
    this.lastSec = sec;
    if (sec === null) {
      this.clock.setText('');
      this.placeScore();
      return;
    }
    this.clock.setText(formatClock(sec)).setColor(sec <= DANGER_SEC ? DANGER : TEXT);
    this.placeScore();
  }

  /** Le score se place à gauche du chrono, dont la largeur varie. */
  private placeScore(): void {
    this.score.setX(this.clock.text === '' ? this.clock.x : this.clock.x - this.clock.width - this.scoreGap);
  }

  setScore(score: number): void {
    this.score.setText(`Score ${score}`);
  }

  destroy(): void {
    for (const o of [this.bar, this.world, this.levelName, this.clock, this.score]) o.destroy();
  }
}
