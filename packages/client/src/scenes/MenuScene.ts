// Menu d'accueil : Solo, salles en ligne (bientôt) et réglage du chrono.

import * as Phaser from 'phaser';
import { loadSave, MAX_TIME_SEC, MIN_TIME_SEC, writeSave } from '../save';
import type { SaveData } from '../save';
import { BACKGROUND_KEY } from '../themes';
import { ACCENT, createButton, FONT } from '../ui/Dialog';
import { formatClock } from '../ui/Hud';

const TIME_STEP_SEC = 30;

export class MenuScene extends Phaser.Scene {
  private save!: SaveData;

  constructor() {
    super('menu');
  }

  init(): void {
    this.save = loadSave();
  }

  create(): void {
    this.scale.on(Phaser.Scale.Events.RESIZE, this.build, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off(Phaser.Scale.Events.RESIZE, this.build, this));
    this.build();
  }

  private build(): void {
    this.children.removeAll(true);
    const { width, height } = this.scale;
    const bg = this.add.image(width / 2, height / 2, BACKGROUND_KEY).setDepth(-10);
    const src = bg.texture.getSourceImage();
    bg.setScale(Math.max(width / src.width, height / src.height));

    const titleSize = Math.round(Math.max(32, Math.min(84, width * 0.09)));
    this.add
      .text(width / 2, height * 0.18, 'Sokoban Arcade', {
        fontFamily: FONT,
        fontStyle: 'bold',
        fontSize: `${titleSize}px`,
        color: ACCENT,
        stroke: '#000000',
        strokeThickness: Math.round(titleSize / 8),
      })
      .setOrigin(0.5);

    const btnW = Math.min(360, width - 48);
    const btnH = Math.round(Math.max(44, Math.min(60, height * 0.08)));
    let y = height * 0.38;
    createButton(this, width / 2, y, btnW, btnH, 'Solo', () => this.openSolo());
    y += btnH * 1.3;
    const soon = { enabled: false, fontSize: Math.round(btnH * 0.34) };
    createButton(this, width / 2, y, btnW, btnH, 'Créer une salle (Bientôt)', () => {}, soon);
    y += btnH * 1.3;
    createButton(this, width / 2, y, btnW, btnH, 'Rejoindre (Bientôt)', () => {}, soon);
    y += btnH * 1.7;
    this.buildSlider(width / 2, y, btnW);
  }

  private openSolo(): void {
    const world = Math.min(6, Math.floor((this.save.unlockedMain - 1) / 20));
    this.scene.start('picker', { world });
  }

  private buildSlider(cx: number, y: number, w: number): void {
    const label = this.add
      .text(cx, y, '', { fontFamily: FONT, fontSize: '20px', color: '#ffffff' })
      .setOrigin(0.5);
    const trackY = y + 34;
    const left = cx - w / 2;
    this.add.rectangle(cx, trackY, w, 8, 0xffffff, 0.3);
    const knob = this.add.circle(0, trackY, 14, 0xffd15c).setStrokeStyle(2, 0x000000, 0.5);
    const steps = (MAX_TIME_SEC - MIN_TIME_SEC) / TIME_STEP_SEC;

    const apply = (sec: number): void => {
      const v = Math.min(MAX_TIME_SEC, Math.max(MIN_TIME_SEC, sec));
      this.save.timeLimitSec = v;
      knob.setX(left + ((v - MIN_TIME_SEC) / (MAX_TIME_SEC - MIN_TIME_SEC)) * w);
      label.setText(`Chrono par niveau : ${formatClock(v)}`);
    };
    const fromPointer = (px: number): void => {
      const ratio = Math.min(1, Math.max(0, (px - left) / w));
      apply(MIN_TIME_SEC + Math.round(ratio * steps) * TIME_STEP_SEC);
      writeSave({ ...loadSave(), timeLimitSec: this.save.timeLimitSec });
    };
    const zone = this.add.rectangle(cx, trackY, w + 28, 48, 0xffffff, 0.001).setInteractive({ useHandCursor: true });
    zone.on('pointerdown', (p: Phaser.Input.Pointer) => fromPointer(p.x));
    zone.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (p.isDown) fromPointer(p.x);
    });
    apply(this.save.timeLimitSec);
  }
}
