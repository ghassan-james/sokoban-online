// Préchargement des images, puis menu (ou niveau demandé par ?niveau=).

import * as Phaser from 'phaser';
import { WORLDS } from '@sokoban/core';
import { PARTS_KEY, ZONES_KEY } from '../avatar/parts';
import { assetManifest, BACKGROUND_KEY } from '../themes';

export class BootScene extends Phaser.Scene {
  constructor(private readonly startLevelId: string | null) {
    super('boot');
  }

  preload(): void {
    const { width, height } = this.scale;
    const barW = Math.min(320, width - 48);
    const frame = this.add.rectangle(width / 2, height / 2, barW, 14).setStrokeStyle(2, 0xffffff, 0.6);
    const fill = this.add.rectangle(width / 2 - barW / 2, height / 2, 0, 10, 0xffd15c).setOrigin(0, 0.5);
    this.add
      .text(width / 2, height / 2 - 34, 'Chargement…', { fontFamily: 'Segoe UI, Arial, sans-serif', fontSize: '18px', color: '#ffffff' })
      .setOrigin(0.5);
    this.load.on('progress', (v: number) => fill.setSize(Math.max(0, (barW - 4) * v), 10));
    this.load.once('complete', () => frame.destroy());

    this.load.setPath(import.meta.env.BASE_URL);
    this.load.image(BACKGROUND_KEY, 'assets/background.webp');
    for (const [key, url] of assetManifest(WORLDS)) this.load.image(key, url);
    // Pièces des personnages (variantes du perso de base).
    this.load.image(PARTS_KEY, `assets/sprites/${PARTS_KEY}.png`);
    this.load.image(ZONES_KEY, `assets/sprites/${ZONES_KEY}.png`);
  }

  create(): void {
    if (this.startLevelId) this.scene.start('game', { levelId: this.startLevelId });
    else this.scene.start('menu');
  }
}
