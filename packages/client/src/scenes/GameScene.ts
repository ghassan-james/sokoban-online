// Partie solo : plateau, barre du haut, entrées, pause et fins de niveau.

import * as Phaser from 'phaser';
import type { GameEvent, GameState } from '@sokoban/core';
import { dpadReserve, InputController } from '../input';
import { computeBoardLayout } from '../layout';
import { getLevel, getLevelSet } from '../levels';
import { BoardView } from '../render/BoardView';
import { loadSave, recordWin, writeSave } from '../save';
import { LocalSession } from '../session/LocalSession';
import type { Session } from '../session/Session';
import { BACKGROUND_KEY } from '../themes';
import { createButton, Dialog } from '../ui/Dialog';
import { Hud, hudHeight } from '../ui/Hud';

export interface GameSceneData {
  levelId: string;
}

type DialogKind = 'pause' | 'end';

export class GameScene extends Phaser.Scene {
  private levelId = '';
  private session!: Session;
  private background!: Phaser.GameObjects.Image;
  private board!: BoardView;
  private hud!: Hud;
  private controls!: InputController;
  private pauseButton!: Phaser.GameObjects.Container;
  private dialog: Dialog | null = null;
  private dialogKind: DialogKind | null = null;
  private unsubscribe: (() => void) | null = null;

  constructor() {
    super('game');
  }

  init(data: GameSceneData): void {
    this.levelId = data.levelId;
    const save = loadSave();
    this.session = new LocalSession(getLevel(data.levelId), save.timeLimitSec);
    this.dialog = null;
    this.dialogKind = null;
  }

  create(): void {
    this.background = this.add.image(0, 0, BACKGROUND_KEY).setDepth(-10);
    this.board = new BoardView(this, this.session.level, this.session.state);
    this.hud = new Hud(this, this.session.level);
    this.hud.setScore(loadSave().score);
    this.controls = new InputController(this, (dir) => this.session.setIntent(dir));

    this.unsubscribe = this.session.onChange((state, events) => this.handleChange(state, events));
    this.input.keyboard?.on('keydown-R', this.quickRestart, this);
    this.input.keyboard?.on('keydown-ESC', this.onEscape, this);
    // Fenêtre ou onglet masqué : pause automatique, reprise uniquement par le joueur.
    this.game.events.on(Phaser.Core.Events.BLUR, this.autoPause, this);
    this.game.events.on(Phaser.Core.Events.HIDDEN, this.autoPause, this);

    this.scale.on(Phaser.Scale.Events.RESIZE, this.relayout, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
    this.relayout();
    this.hud.update(this.session.state);
  }

  override update(_time: number, delta: number): void {
    if (this.dialogKind === 'pause') return;
    this.session.update(delta);
  }

  private handleChange(state: GameState, events: GameEvent[]): void {
    // tick 0 = état initial (restart) : on replace sans animation.
    this.board.sync(state, state.tick > 0);
    this.hud.update(state);
    for (const e of events) {
      if (e.type === 'won') this.onWon();
      else if (e.type === 'lost') this.onLost();
    }
  }

  /** Calcule la place du plateau pour la taille actuelle de la fenêtre et repositionne tout. */
  private relayout(): void {
    const { width, height } = this.scale;
    this.cameras.main.setSize(width, height);

    // Fond « cover » : remplit l'écran sans se déformer.
    const src = this.background.texture.getSourceImage();
    this.background
      .setPosition(width / 2, height / 2)
      .setScale(Math.max(width / src.width, height / src.height));

    const hudH = hudHeight(width);
    // Sur écran tactile, on laisse la place de la croix (en bas en portrait, à droite en paysage).
    let boardW = width;
    let boardH = height;
    if (this.controls.touch) {
      if (height >= width) boardH -= dpadReserve(width, height);
      else boardW -= dpadReserve(width, height);
    }
    const { level } = this.session;
    this.board.layout(computeBoardLayout(boardW, boardH, level.width, level.height, hudH));
    this.hud.layout(width);
    this.controls.layout(width, height);

    this.pauseButton?.destroy();
    const size = width < 600 ? 44 : 48;
    this.pauseButton = createButton(this, 12 + size / 2, height - 12 - size / 2, size, size, 'II', () => this.openPause(), {
      fontSize: Math.round(size * 0.45),
    }).setDepth(60);
  }

  private showDialog(kind: DialogKind, dialog: Dialog): void {
    this.dialog?.destroy();
    this.dialog = dialog;
    this.dialogKind = kind;
  }

  private closeDialog(): void {
    this.dialog?.destroy();
    this.dialog = null;
    this.dialogKind = null;
  }

  private onEscape(): void {
    if (this.dialogKind === 'pause') this.resume();
    else if (this.dialogKind === null) this.openPause();
  }

  private autoPause(): void {
    if (this.dialogKind === null) this.openPause();
  }

  private openPause(): void {
    if (this.dialogKind !== null || this.session.state.status !== 'playing') return;
    this.session.setIntent(null);
    this.showDialog(
      'pause',
      new Dialog(this, {
        title: 'Pause',
        buttons: [
          { label: 'Reprendre', onClick: () => this.resume() },
          { label: 'Recommencer', onClick: () => this.restart() },
          { label: 'Quitter', onClick: () => this.scene.start('menu') },
        ],
      }),
    );
  }

  private resume(): void {
    if (this.dialogKind === 'pause') this.closeDialog();
  }

  private onWon(): void {
    const mainLevels = getLevelSet().main;
    const saved = recordWin(loadSave(), this.levelId, mainLevels.length);
    writeSave(saved);
    this.hud.setScore(saved.score);

    const index = mainLevels.findIndex((l) => l.id === this.levelId);
    const next = index >= 0 ? mainLevels[index + 1] : undefined;
    this.showDialog(
      'end',
      new Dialog(this, {
        title: 'Victoire !',
        buttons: [
          {
            label: 'Niveau suivant',
            onClick: () =>
              next ? this.scene.start('game', { levelId: next.id }) : this.scene.start('picker', { world: 6 }),
          },
          { label: 'Menu', onClick: () => this.scene.start('menu') },
        ],
      }),
    );
  }

  private onLost(): void {
    this.showDialog(
      'end',
      new Dialog(this, {
        title: 'Temps écoulé',
        titleColor: '#ff5c5c',
        buttons: [
          { label: 'Recommencer', onClick: () => this.restart() },
          { label: 'Menu', onClick: () => this.scene.start('menu') },
        ],
      }),
    );
  }

  /** Raccourci R : seulement en cours de partie (sans boîte de dialogue ouverte). */
  private quickRestart(): void {
    if (this.dialogKind === null) this.restart();
  }

  private restart(): void {
    this.closeDialog();
    this.session.restart();
  }

  private cleanup(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.scale.off(Phaser.Scale.Events.RESIZE, this.relayout, this);
    this.game.events.off(Phaser.Core.Events.BLUR, this.autoPause, this);
    this.game.events.off(Phaser.Core.Events.HIDDEN, this.autoPause, this);
    this.input.keyboard?.off('keydown-R', this.quickRestart, this);
    this.input.keyboard?.off('keydown-ESC', this.onEscape, this);
    this.closeDialog();
    this.controls.destroy();
    this.hud.destroy();
    this.board.destroy();
    this.session.dispose();
  }
}
