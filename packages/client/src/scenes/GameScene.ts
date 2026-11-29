// Partie en cours : plateau, barre du haut, entrées, fin de niveau.

import * as Phaser from 'phaser';
import type { GameEvent, GameState } from '@sokoban/core';
import { dpadReserve, InputController } from '../input';
import { computeBoardLayout } from '../layout';
import { BoardView } from '../render/BoardView';
import type { Session } from '../session/Session';
import { BACKGROUND_KEY } from '../themes';
import { Hud, hudHeight } from '../ui/Hud';

export interface GameSceneData {
  session: Session;
  score?: number;
}

const FONT = 'Segoe UI, Arial, sans-serif';

export class GameScene extends Phaser.Scene {
  private session!: Session;
  private score = 0;
  private wonOnce = false;
  private background!: Phaser.GameObjects.Image;
  private board!: BoardView;
  private hud!: Hud;
  private controls!: InputController;
  private overlay: Phaser.GameObjects.Container | null = null;
  private unsubscribe: (() => void) | null = null;

  constructor() {
    super('game');
  }

  init(data: GameSceneData): void {
    this.session = data.session;
    this.score = data.score ?? 0;
    this.wonOnce = false;
    this.overlay = null;
  }

  create(): void {
    this.background = this.add.image(0, 0, BACKGROUND_KEY).setDepth(-10);
    this.board = new BoardView(this, this.session.level, this.session.state);
    this.hud = new Hud(this, this.session.level);
    this.hud.setScore(this.score);
    this.controls = new InputController(this, (dir) => this.session.setIntent(dir));

    this.unsubscribe = this.session.onChange((state, events) => this.handleChange(state, events));
    this.input.keyboard?.on('keydown-R', this.restart, this);

    this.scale.on(Phaser.Scale.Events.RESIZE, this.relayout, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
    this.relayout();
    this.hud.update(this.session.state);
  }

  override update(_time: number, delta: number): void {
    this.session.update(delta);
  }

  private handleChange(state: GameState, events: GameEvent[]): void {
    // tick 0 = état initial (restart) : on replace sans animation.
    this.board.sync(state, state.tick > 0);
    this.hud.update(state);
    for (const e of events) {
      if (e.type === 'won') this.showEnd(true);
      else if (e.type === 'lost') this.showEnd(false);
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
    this.layoutOverlay();
  }

  private showEnd(won: boolean): void {
    if (won && !this.wonOnce) {
      this.wonOnce = true;
      this.score += 10;
      this.hud.setScore(this.score);
    }
    this.overlay?.destroy();
    const hint = this.controls.touch ? 'Touchez l’écran pour recommencer' : 'R : recommencer';
    const shade = this.add.rectangle(0, 0, 1, 1, 0x000000, 0.45).setOrigin(0);
    const title = this.add
      .text(0, 0, won ? 'Victoire !' : 'Temps écoulé', {
        fontFamily: FONT,
        fontStyle: 'bold',
        color: won ? '#ffd15c' : '#ff5c5c',
        stroke: '#000000',
        strokeThickness: 6,
      })
      .setOrigin(0.5);
    const sub = this.add.text(0, 0, hint, { fontFamily: FONT, color: '#ffffff' }).setOrigin(0.5);
    this.overlay = this.add.container(0, 0, [shade, title, sub]).setDepth(80);
    shade.setInteractive().on('pointerdown', this.restart, this);
    this.layoutOverlay();
  }

  private layoutOverlay(): void {
    if (!this.overlay) return;
    const { width, height } = this.scale;
    const [shade, title, sub] = this.overlay.list as [
      Phaser.GameObjects.Rectangle,
      Phaser.GameObjects.Text,
      Phaser.GameObjects.Text,
    ];
    shade.setSize(width, height);
    shade.input?.hitArea.setTo(0, 0, width, height);
    const big = Math.round(Math.max(32, Math.min(72, width * 0.08)));
    title.setPosition(width / 2, height / 2 - big * 0.4).setFontSize(big);
    sub.setPosition(width / 2, height / 2 + big * 0.6).setFontSize(Math.round(big * 0.32));
  }

  private restart(): void {
    this.overlay?.destroy();
    this.overlay = null;
    this.session.restart();
  }

  private cleanup(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.scale.off(Phaser.Scale.Events.RESIZE, this.relayout, this);
    this.input.keyboard?.off('keydown-R', this.restart, this);
    this.controls.destroy();
    this.hud.destroy();
    this.board.destroy();
    this.session.dispose();
  }
}
