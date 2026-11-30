// Barre des pouvoirs : un bouton rond par pouvoir débloqué (icône en pixel art, charges
// restantes, grisé à 0), plus le retour arrière quand le joueur en a un (solo). Au clavier et à
// la souris, elle est sous la barre du haut, avec le numéro de la touche ; sur écran tactile,
// les boutons sont plus gros, à la place choisie dans « Placer les commandes » (touchControls).
// Un appui utilise le pouvoir.

import * as Phaser from 'phaser';
import type { PowerId } from '@sokoban/core';
import type { GameAction } from '../input';
import { POWER_KEYS, type PowerSlot } from '../powerUi';
import { CONTROL_GAP, IDLE_ALPHA, type Rect } from '../touchControls';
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

/** Écran tactile : rectangle du groupe des pouvoirs, du retour arrière et diamètre d'un bouton. */
export interface TouchPlace {
  powers: Rect | null;
  undo: Rect | null;
  button: number;
}

export class PowerBar {
  private buttons: Button[] = [];
  private signature = '';
  private place: { viewW: number; viewH: number; hudH: number; touch: TouchPlace | null } = { viewW: 0, viewH: 0, hudH: 0, touch: null };
  private visible = true;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly touch: boolean,
    private readonly onAction: (action: GameAction) => void,
  ) {
    ensureIconTexture(scene.textures);
  }

  /** Diamètre d'un bouton. */
  private diameter(): number {
    const { viewW, touch } = this.place;
    if (this.touch) return touch?.button ?? 56;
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
      const container = this.scene.add.container(0, 0, parts).setDepth(DEPTH).setVisible(this.visible);
      // Écran tactile : posés sur le plateau, légers au repos, pleins sous le doigt.
      const idle = this.touch ? IDLE_ALPHA : 1;
      container.setAlpha(idle);
      bg.setInteractive({ useHandCursor: true });
      bg.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, e: Phaser.Types.Input.EventData) => {
        e.stopPropagation();
        container.setAlpha(1);
        this.onAction(action);
      });
      bg.on('pointerup', () => container.setAlpha(idle));
      bg.on('pointerout', () => container.setAlpha(idle));
      const b: Button = { action, container, bg, icon, badge, count, key, value: -1, enabled: true };
      return b;
    });
    this.layout(this.place.viewW, this.place.viewH, this.place.hudH, this.place.touch);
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

  /** Cache les boutons (écran de placement des commandes ouvert). */
  setVisible(visible: boolean): void {
    this.visible = visible;
    for (const b of this.buttons) b.container.setVisible(visible);
  }

  /**
   * Place les boutons. Clavier et souris : rangée sous la barre du haut. Écran tactile
   * (`touch`) : pouvoirs en rangée ou en colonne dans leur rectangle, retour arrière dans le sien.
   */
  layout(viewW: number, viewH: number, hudH: number, touch: TouchPlace | null): void {
    this.place = { viewW, viewH, hudH, touch };
    const d = this.diameter();
    const r = d / 2;
    let k = 0;
    this.buttons.forEach((b, i) => {
      let x: number;
      let y: number;
      if (!this.touch || !touch) {
        x = (viewW < 600 ? 12 : 22) + r + i * (d + GAP);
        y = hudH + GAP + r;
      } else if (b.action === 'undo') {
        const u = touch.undo ?? { x: 12, y: viewH - 12 - d, w: d, h: d };
        x = u.x + u.w / 2;
        y = u.y + u.h / 2;
      } else {
        const g = touch.powers ?? { x: 12, y: viewH - 12 - d, w: d, h: d };
        const row = g.w >= g.h;
        x = row ? g.x + r + k * (d + CONTROL_GAP) : g.x + g.w / 2;
        y = row ? g.y + g.h / 2 : g.y + r + k * (d + CONTROL_GAP);
        k++;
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
