// Barre des pouvoirs : un bouton rond par pouvoir débloqué (icône en pixel art, charges
// restantes, grisé à 0), plus le retour arrière quand le joueur en a un (solo). Au clavier et à
// la souris, elle est sous la barre du haut, avec le numéro de la touche ; sur écran tactile,
// les boutons sont plus gros, près du joystick. Un appui utilise le pouvoir.

import * as Phaser from 'phaser';
import type { PowerId } from '@sokoban/core';
import type { GameAction } from '../input';
import { POWER_KEYS, type PowerSlot } from '../powerUi';
import { ICONS_KEY } from '../render/icons';
import { ensureIconTexture } from '../render/iconTexture';
import { FONT } from './Dialog';

interface Button {
  action: GameAction;
  container: Phaser.GameObjects.Container;
  bg: Phaser.GameObjects.Arc;
  icon: Phaser.GameObjects.Image;
  badge: Phaser.GameObjects.Arc;
  count: Phaser.GameObjects.Text;
  key: Phaser.GameObjects.Text | null;
  value: number;
  enabled: boolean;
}

const DEPTH = 52;
const GAP = 10;

export class PowerBar {
  private buttons: Button[] = [];
  private signature = '';
  private place: { viewW: number; viewH: number; hudH: number; reserve: number } = { viewW: 0, viewH: 0, hudH: 0, reserve: 0 };

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly touch: boolean,
    private readonly onAction: (action: GameAction) => void,
  ) {
    ensureIconTexture(scene.textures);
  }

  /** Diamètre d'un bouton. */
  private diameter(): number {
    const { viewW, viewH } = this.place;
    if (this.touch) return Math.round(Math.max(48, Math.min(64, Math.min(viewW, viewH) * 0.13)));
    return viewW < 600 ? 40 : 48;
  }

  /**
   * Hauteur occupée sous la barre du haut (clavier et souris), à retirer de la place du plateau.
   * 0 sur écran tactile (les boutons sont dans la zone du joystick) ou sans pouvoir.
   */
  get topReserve(): number {
    if (this.touch || this.buttons.length === 0) return 0;
    return this.diameter() + 2 * GAP;
  }

  /** Met à jour les boutons : pouvoirs débloqués et retours arrière (null : pas de bouton). */
  update(slots: readonly PowerSlot[], undos: number | null): void {
    const wanted: { action: GameAction; value: number; enabled: boolean }[] = slots.map((s) => ({
      action: s.power,
      value: s.charges,
      enabled: s.enabled,
    }));
    if (undos !== null && undos > 0) wanted.push({ action: 'undo', value: undos, enabled: true });
    const signature = wanted.map((w) => w.action).join(',');
    if (signature !== this.signature) {
      this.signature = signature;
      this.rebuild(wanted.map((w) => w.action));
    }
    wanted.forEach((w, i) => {
      const b = this.buttons[i]!;
      if (b.value !== w.value || b.enabled !== w.enabled) {
        const used = w.value < b.value;
        b.value = w.value;
        b.enabled = w.enabled;
        this.paint(b);
        if (used) this.pulse(b);
      }
    });
  }

  /** Bouton grisé pressé quand même : petit refus. */
  refuse(action: GameAction): void {
    const b = this.buttons.find((x) => x.action === action);
    if (!b) return;
    this.scene.tweens.killTweensOf(b.container);
    const x = b.container.x;
    this.scene.tweens.add({
      targets: b.container,
      x: { from: x - 4, to: x },
      duration: 160,
      ease: 'Elastic.easeOut',
    });
  }

  private rebuild(actions: GameAction[]): void {
    for (const b of this.buttons) b.container.destroy();
    this.buttons = actions.map((action) => {
      const bg = this.scene.add.circle(0, 0, 10, 0x06101c, 0.78).setStrokeStyle(2, 0xffffff, 0.6);
      const icon = this.scene.add.image(0, 0, ICONS_KEY, action === 'undo' ? 'retour' : action);
      const badge = this.scene.add.circle(0, 0, 8, 0xffd15c, 1).setStrokeStyle(2, 0x06101c, 1);
      const count = this.scene.add
        .text(0, 0, '', { fontFamily: FONT, fontStyle: 'bold', color: '#06101c' })
        .setOrigin(0.5);
      const key =
        !this.touch && action !== 'undo'
          ? this.scene.add
              .text(0, 0, POWER_KEYS[action as PowerId], {
                fontFamily: FONT,
                fontStyle: 'bold',
                color: '#ffffff',
                stroke: '#06101c',
                strokeThickness: 3,
              })
              .setOrigin(0.5)
          : !this.touch
            ? this.scene.add
                .text(0, 0, 'U', { fontFamily: FONT, fontStyle: 'bold', color: '#ffffff', stroke: '#06101c', strokeThickness: 3 })
                .setOrigin(0.5)
            : null;
      const parts: Phaser.GameObjects.GameObject[] = [bg, icon, badge, count];
      if (key) parts.push(key);
      const container = this.scene.add.container(0, 0, parts).setDepth(DEPTH);
      bg.setInteractive({ useHandCursor: true });
      bg.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, e: Phaser.Types.Input.EventData) => {
        e.stopPropagation();
        this.onAction(action);
      });
      const b: Button = { action, container, bg, icon, badge, count, key, value: -1, enabled: true };
      return b;
    });
    this.layout(this.place.viewW, this.place.viewH, this.place.hudH, this.place.reserve);
  }

  private paint(b: Button): void {
    b.count.setText(String(b.value));
    b.icon.setAlpha(b.enabled ? 1 : 0.35);
    if (b.enabled) b.icon.clearTint();
    else b.icon.setTint(0x8a8a8a);
    b.badge.setFillStyle(b.enabled ? 0xffd15c : 0x6b7280, 1);
    b.bg.setStrokeStyle(2, 0xffffff, b.enabled ? 0.6 : 0.25);
  }

  private pulse(b: Button): void {
    this.scene.tweens.killTweensOf(b.container);
    b.container.setScale(1);
    this.scene.tweens.add({ targets: b.container, scale: { from: 1.18, to: 1 }, duration: 260, ease: 'Back.easeOut' });
  }

  /**
   * Place les boutons. `reserve` : place du joystick tactile (bas en portrait, droite en
   * paysage), où vont les boutons sur écran tactile.
   */
  layout(viewW: number, viewH: number, hudH: number, reserve: number): void {
    this.place = { viewW, viewH, hudH, reserve };
    const d = this.diameter();
    const r = d / 2;
    const n = this.buttons.length;
    this.buttons.forEach((b, i) => {
      let x: number;
      let y: number;
      if (!this.touch) {
        x = (viewW < 600 ? 12 : 22) + r + i * (d + GAP);
        y = hudH + GAP + r;
      } else if (viewH >= viewW) {
        // Portrait : rangée au-dessus du bouton pause, à gauche du joystick.
        x = 12 + r + i * (d + GAP);
        y = viewH - reserve + r + 4;
      } else {
        // Paysage : colonne à gauche du joystick, en bas.
        x = viewW - reserve - r - 4;
        y = viewH - 12 - r - (n - 1 - i) * (d + GAP);
      }
      b.container.setPosition(x, y);
      b.bg.setRadius(r);
      b.icon.setDisplaySize(d * 0.62, d * 0.62);
      const br = Math.max(9, d * 0.2);
      b.badge.setRadius(br).setPosition(r * 0.72, r * 0.72);
      b.count.setFontSize(Math.round(br * 1.3)).setPosition(r * 0.72, r * 0.72);
      b.key?.setFontSize(Math.round(d * 0.28)).setPosition(-r * 0.72, -r * 0.68);
      this.paint(b);
    });
  }

  destroy(): void {
    for (const b of this.buttons) {
      this.scene.tweens.killTweensOf(b.container);
      b.container.destroy();
    }
    this.buttons = [];
  }
}
