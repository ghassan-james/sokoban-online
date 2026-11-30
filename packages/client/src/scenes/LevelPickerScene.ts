// Choix du niveau : un onglet par monde, 20 niveaux par monde.

import * as Phaser from 'phaser';
import { WORLDS } from '@sokoban/core';
import { getLevelSet } from '../levels';
import { coopTimeLabel } from '../net';
import { loadSave, nextSoloTime, writeSave } from '../save';
import type { SaveData } from '../save';
import { Backdrop } from '../render/Backdrop';
import { ACCENT, createButton, FONT } from '../ui/Dialog';

const LEVELS_PER_WORLD = 20;
const COLS = 5;
const WORLD_LABELS = ['Classique', 'Prairie', 'Canyon', 'Volcan', 'Glace', 'Ciel', 'Espace'];

export class LevelPickerScene extends Phaser.Scene {
  private save!: SaveData;
  private world = 0;
  private backdrop: Backdrop | null = null;

  constructor() {
    super('picker');
  }

  init(data: { world?: number }): void {
    this.save = loadSave();
    this.world = Math.min(WORLDS.length - 1, Math.max(0, data.world ?? 0));
  }

  create(): void {
    this.scale.on(Phaser.Scale.Events.RESIZE, this.build, this);
    this.input.keyboard?.on('keydown-ESC', this.back, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.build, this);
      this.input.keyboard?.off('keydown-ESC', this.back, this);
    });
    this.build();
  }

  private back(): void {
    this.scene.start('menu');
  }

  private build(): void {
    this.children.removeAll(true);
    const { width, height } = this.scale;
    // Fond du monde affiché par l'onglet.
    this.backdrop?.destroy();
    this.backdrop = new Backdrop(this, WORLDS[this.world]!);

    const small = width < 640;
    const pad = 16;
    // Barre du haut : retour, titre, temps (écran large), score (très large).
    const topH = small ? 44 : 56;
    createButton(this, pad + 50, topH / 2 + 6, 100, topH - 8, 'Retour', () => this.back(), {
      fontSize: small ? 15 : 18,
    });
    this.add
      .text(width / 2, topH / 2 + 6, 'Choix du niveau', {
        fontFamily: FONT,
        fontStyle: 'bold',
        fontSize: `${small ? 18 : 28}px`,
        color: ACCENT,
        stroke: '#06101c',
        strokeThickness: small ? 3 : 4,
      })
      .setOrigin(0.5);
    // Temps d'un niveau solo : un bouton qui fait défiler les choix du coop (« Sans limite » compris).
    // Écran large : dans la barre du haut ; étroit : sur sa propre ligne, sous les onglets.
    const timeW = small ? Math.min(240, width - pad * 2) : 180;
    const timeH = small ? 34 : topH - 8;
    const placeTime = (x: number, y: number): void => {
      createButton(this, x, y, timeW, timeH, `Temps : ${coopTimeLabel(this.save.timeLimitSec)}`, () => this.cycleTime(), {
        fontSize: small ? 15 : 18,
        fill: 0x5a2f7a,
      });
    };
    if (!small) placeTime(width - pad - timeW / 2, topH / 2 + 6);
    if (!small && width >= 860) {
      this.add
        .text(width - pad - timeW - 16, topH / 2 + 6, `Score ${this.save.score}`, {
          fontFamily: FONT,
          fontSize: '18px',
          color: '#ffffff',
          stroke: '#06101c',
          strokeThickness: 3,
        })
        .setOrigin(1, 0.5);
    }

    // Onglets des mondes (sur deux lignes si l'écran est étroit).
    const perRow = small ? 4 : WORLDS.length;
    const tabRows = Math.ceil(WORLDS.length / perRow);
    const tabH = small ? 34 : 40;
    const tabW = (width - pad * 2 - (perRow - 1) * 6) / perRow;
    const tabsTop = topH + 18;
    WORLDS.forEach((_, i) => {
      const row = Math.floor(i / perRow);
      const col = i % perRow;
      const x = pad + tabW / 2 + col * (tabW + 6);
      const y = tabsTop + tabH / 2 + row * (tabH + 6);
      createButton(this, x, y, tabW, tabH, WORLD_LABELS[i]!, () => this.openWorld(i), {
        fontSize: small ? 12 : 16,
        fill: i === this.world ? 0x9a6a00 : 0x1d3a5c,
      });
    });

    let tabsBottom = tabsTop + tabRows * (tabH + 6);
    if (small) {
      placeTime(width / 2, tabsBottom + 4 + timeH / 2);
      tabsBottom += timeH + 10;
    }

    // Grille des niveaux.
    const gridTop = tabsBottom + 14;
    const rows = LEVELS_PER_WORLD / COLS;
    const gap = 10;
    const cell = Math.max(
      40,
      Math.min(110, (width - pad * 2 - gap * (COLS - 1)) / COLS, (height - gridTop - pad - gap * (rows - 1)) / rows),
    );
    const gridW = COLS * cell + (COLS - 1) * gap;
    const left = (width - gridW) / 2;
    const main = getLevelSet().main;
    for (let k = 0; k < LEVELS_PER_WORLD; k++) {
      const index = this.world * LEVELS_PER_WORLD + k;
      const level = main[index];
      if (!level) continue;
      const unlocked = index < this.save.unlockedMain;
      const done = this.save.completed.includes(level.id);
      const x = left + (k % COLS) * (cell + gap) + cell / 2;
      const y = gridTop + Math.floor(k / COLS) * (cell + gap) + cell / 2;
      const label = unlocked ? `${index + 1}${done ? '\n✓' : ''}` : `${index + 1}\n🔒`;
      createButton(this, x, y, cell, cell, label, () => this.scene.start('game', { levelId: level.id }), {
        enabled: unlocked,
        fontSize: Math.round(cell * 0.28),
        fill: done ? 0x1f5a37 : 0x1d3a5c,
      });
    }
  }

  /** Temps suivant, enregistré tout de suite (relu de la sauvegarde pour ne rien écraser). */
  private cycleTime(): void {
    const timeLimitSec = nextSoloTime(this.save.timeLimitSec);
    this.save = { ...loadSave(), timeLimitSec };
    writeSave(this.save);
    this.build();
  }

  private openWorld(i: number): void {
    if (i === this.world) return;
    this.world = i;
    this.build();
  }
}
