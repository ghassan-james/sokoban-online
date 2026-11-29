// Entrées du joueur : flèches et ZQSD au clavier, croix directionnelle sur écran tactile.
// Produit une seule direction « maintenue » (la dernière touche enfoncée l'emporte).

import * as Phaser from 'phaser';
import type { Dir, OrthoDir } from '@sokoban/core';

/** Touches par valeur de `KeyboardEvent.key` (indépendant de la disposition). */
const KEY_DIRS: Record<string, Dir> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  z: 'up',
  q: 'left',
  s: 'down',
  d: 'right',
};

/** Touches par position physique (ZQSD en AZERTY = WASD en QWERTY). */
const CODE_DIRS: Record<string, Dir> = {
  KeyW: 'up',
  KeyA: 'left',
  KeyS: 'down',
  KeyD: 'right',
};

const CAPTURED_KEYS = 'UP,DOWN,LEFT,RIGHT';

const ARROWS: Record<OrthoDir, string> = { up: '▲', down: '▼', left: '◀', right: '▶' };

/** Place réservée à la croix tactile (côté de son carré englobant, marges comprises). */
export function dpadReserve(viewW: number, viewH: number): number {
  return dpadRadius(viewW, viewH) * 6 + 24;
}

function dpadRadius(viewW: number, viewH: number): number {
  return Math.round(Math.max(24, Math.min(42, Math.min(viewW, viewH) * 0.065)));
}

export class InputController {
  /** Directions enfoncées, la plus récente en dernier. */
  private readonly pressed: Dir[] = [];
  private readonly keyboard: Phaser.Input.Keyboard.KeyboardPlugin | null;
  private readonly dpad: { dir: OrthoDir; button: Phaser.GameObjects.Arc; label: Phaser.GameObjects.Text }[] = [];
  readonly touch: boolean;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly onIntent: (dir: Dir | null) => void,
  ) {
    this.keyboard = scene.input.keyboard;
    this.keyboard?.on('keydown', this.handleKeyDown, this);
    this.keyboard?.on('keyup', this.handleKeyUp, this);
    // Empêche les flèches de faire défiler la page.
    this.keyboard?.addCapture(CAPTURED_KEYS);
    window.addEventListener('blur', this.releaseAll);

    this.touch = scene.sys.game.device.input.touch;
    if (this.touch) this.createDpad();
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    const dir = this.dirOf(e);
    if (dir) this.press(dir);
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    // Pas de filtre ctrl/meta/alt ici : sinon une direction reste coincée si on appuie sur un modificateur en cours de route.
    const dir = this.keyDir(e);
    if (dir) this.release(dir);
  };

  private dirOf(e: KeyboardEvent): Dir | undefined {
    if (e.ctrlKey || e.metaKey || e.altKey) return undefined;
    return this.keyDir(e);
  }

  private keyDir(e: KeyboardEvent): Dir | undefined {
    return KEY_DIRS[e.key] ?? KEY_DIRS[e.key.toLowerCase()] ?? CODE_DIRS[e.code];
  }

  private press(dir: Dir): void {
    const i = this.pressed.indexOf(dir);
    if (i >= 0) this.pressed.splice(i, 1);
    this.pressed.push(dir);
    this.emit();
  }

  private release(dir: Dir): void {
    const i = this.pressed.indexOf(dir);
    if (i < 0) return;
    this.pressed.splice(i, 1);
    this.emit();
  }

  private readonly releaseAll = (): void => {
    if (this.pressed.length === 0) return;
    this.pressed.length = 0;
    this.emit();
  };

  private emit(): void {
    this.onIntent(this.pressed[this.pressed.length - 1] ?? null);
    for (const b of this.dpad) b.button.setFillStyle(0xffffff, this.pressed.includes(b.dir) ? 0.45 : 0.18);
  }

  private createDpad(): void {
    this.scene.input.addPointer(2);
    for (const dir of ['up', 'down', 'left', 'right'] as OrthoDir[]) {
      const button = this.scene.add.circle(0, 0, 10, 0xffffff, 0.18).setStrokeStyle(2, 0xffffff, 0.5);
      button.setDepth(100).setInteractive(new Phaser.Geom.Circle(10, 10, 10), Phaser.Geom.Circle.Contains);
      const label = this.scene.add
        .text(0, 0, ARROWS[dir], { fontFamily: 'Segoe UI, Arial, sans-serif', color: '#ffffff' })
        .setOrigin(0.5)
        .setDepth(101);
      button.on('pointerdown', () => this.press(dir));
      button.on('pointerup', () => this.release(dir));
      button.on('pointerout', () => this.release(dir));
      this.dpad.push({ dir, button, label });
    }
    this.scene.input.on('pointerup', this.releaseIfNoPointer, this);
  }

  /** Filet de sécurité : plus aucun doigt posé → plus aucune direction tactile. */
  private releaseIfNoPointer(): void {
    if (!this.scene.input.manager.pointers.some((p) => p.isDown)) {
      for (const b of this.dpad) this.release(b.dir);
    }
  }

  /** Place la croix en bas à droite de l'écran. */
  layout(viewW: number, viewH: number): void {
    if (!this.touch) return;
    const r = dpadRadius(viewW, viewH);
    const cx = viewW - 12 - r * 3;
    const cy = viewH - 12 - r * 3;
    const offset: Record<OrthoDir, [number, number]> = {
      up: [0, -2 * r],
      down: [0, 2 * r],
      left: [-2 * r, 0],
      right: [2 * r, 0],
    };
    for (const b of this.dpad) {
      const [dx, dy] = offset[b.dir];
      b.button.setPosition(cx + dx, cy + dy).setRadius(r);
      // Zone de contact en coordonnées locales (coin haut-gauche du disque).
      (b.button.input?.hitArea as Phaser.Geom.Circle | undefined)?.setTo(r, r, r);
      b.label.setPosition(cx + dx, cy + dy).setFontSize(Math.round(r * 0.8));
    }
  }

  destroy(): void {
    this.keyboard?.off('keydown', this.handleKeyDown, this);
    this.keyboard?.off('keyup', this.handleKeyUp, this);
    this.keyboard?.removeCapture(CAPTURED_KEYS);
    this.scene.input.off('pointerup', this.releaseIfNoPointer, this);
    window.removeEventListener('blur', this.releaseAll);
    for (const b of this.dpad) {
      b.button.destroy();
      b.label.destroy();
    }
    this.dpad.length = 0;
    this.pressed.length = 0;
  }
}
