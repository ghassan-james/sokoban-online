// Écran « Commandes tactiles » : choix joystick / flèches, taille des commandes, et placement à la
// main (on fait glisser la croix, les pouvoirs, le retour arrière et la pause). Le cadre pointillé
// montre où ira le plateau. Ouvert depuis le menu (Réglages) ou depuis la pause du jeu.
// Les réglages sont gardés tout de suite dans le navigateur (touchControls.saveControls).

import * as Phaser from 'phaser';
import type { PowerId } from '@sokoban/core';
import { computeBoardLayout } from '../layout';
import { ICONS_KEY } from '../render/icons';
import { ensureIconTexture } from '../render/iconTexture';
import {
  boardArea,
  clampCenter,
  clampScale,
  CONTROL_GAP,
  controlSizes,
  freeCenter,
  loadControls,
  MAX_SCALE,
  MIN_SCALE,
  moveControl,
  orientationOf,
  placeControls,
  resetControls,
  saveControls,
  SCALE_STEP,
  toSpot,
  type ControlId,
  type ControlSettings,
  type ControlsView,
  type Rect,
  type TouchMode,
} from '../touchControls';
import { ACCENT, createButton, FONT } from './Dialog';
import { hudHeight } from './Hud';
import { drawArrowPad, drawJoystick } from './padGraphics';

const DEPTH = 300;
const SAMPLE_POWERS: PowerId[] = ['aimant', 'double', 'teleport'];
const LABELS: Record<ControlId, string> = {
  pad: 'Déplacement',
  powers: 'Pouvoirs',
  undo: 'Retour',
  pause: 'Pause',
};

export interface ControlsEditorOptions {
  /** Taille du niveau pour l'aperçu du plateau (par défaut 9 × 9). */
  cols?: number;
  rows?: number;
  /** Appelé après « Terminé » (ou Échap) ; l'éditeur est déjà détruit. */
  onClose: () => void;
}

export class ControlsEditor {
  private root: Phaser.GameObjects.Container | null = null;
  private settings: ControlSettings;
  private closed = false;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly options: ControlsEditorOptions,
  ) {
    this.settings = loadControls();
    ensureIconTexture(scene.textures);
    scene.scale.on(Phaser.Scale.Events.RESIZE, this.build, this);
    scene.input.keyboard?.on('keydown-ESC', this.close, this);
    this.build();
  }

  private view(): ControlsView {
    const { width, height } = this.scene.scale;
    return { viewW: width, viewH: height, top: hudHeight(width), powers: SAMPLE_POWERS.length, undo: true };
  }

  private save(next: ControlSettings): void {
    this.settings = next;
    saveControls(next);
    this.build();
  }

  private build(): void {
    if (this.closed) return;
    this.root?.destroy();
    const { scene } = this;
    const view = this.view();
    const { viewW: W, viewH: H, top } = view;
    const items: Phaser.GameObjects.GameObject[] = [];

    // Fond assombri qui bloque les clics vers la scène en dessous.
    items.push(scene.add.rectangle(0, 0, W, H, 0x06101c, 0.72).setOrigin(0).setInteractive());
    // Barre du haut (les commandes restent dessous).
    items.push(scene.add.rectangle(0, 0, W, top, 0x06101c, 1).setOrigin(0));
    items.push(
      scene.add
        .text(W / 2, top / 2, 'Commandes tactiles', { fontFamily: FONT, fontStyle: 'bold', fontSize: W < 600 ? '20px' : '26px', color: ACCENT })
        .setOrigin(0.5),
    );

    // Aperçu du plateau : là où il ira avec ces commandes.
    const placed = placeControls(this.settings, view);
    const cols = this.options.cols ?? 9;
    const rows = this.options.rows ?? 9;
    const area = boardArea(Object.values(placed), W, H, top, cols, rows);
    const lay = computeBoardLayout(area.w, area.y + area.h, cols, rows, area.y);
    const bx = lay.x + area.x - lay.framePad;
    const by = lay.y - lay.framePad;
    const bw = cols * lay.tile + 2 * lay.framePad;
    const bh = rows * lay.tile + 2 * lay.framePad;
    const board = scene.add.graphics();
    board.fillStyle(0xffffff, 0.05).fillRect(bx, by, bw, bh);
    dashedRect(board, bx, by, bw, bh, 0xffffff, 0.45);
    items.push(board);
    items.push(
      scene.add
        .text(bx + bw / 2, by + 8, 'Plateau', { fontFamily: FONT, fontSize: '14px', color: '#9fb3c8' })
        .setOrigin(0.5, 0),
    );

    items.push(...this.buildPanel(area));

    for (const id of Object.keys(placed) as ControlId[]) {
      const r = placed[id];
      const others = Object.entries(placed)
        .filter(([k, o]) => k !== id && !!o)
        .map(([, o]) => o as Rect);
      if (r) items.push(this.buildControl(id, r, view, others));
    }
    this.root = scene.add.container(0, 0, items).setDepth(DEPTH);
  }

  /** Réglages au milieu de la place du plateau : mode, taille, « Par défaut », « Terminé ». */
  private buildPanel(area: Rect): Phaser.GameObjects.GameObject[] {
    const { scene } = this;
    const w = Math.max(220, Math.min(340, area.w - 16));
    const small = w < 300 || area.h < 300;
    const btnH = small ? 40 : 46;
    const gap = small ? 8 : 12;
    const textSize = small ? 14 : 16;
    const h = 22 + textSize * 2.6 + gap + btnH + gap + textSize + 40 + gap + btnH + 16;
    const cx = area.x + area.w / 2;
    let y = Math.max(area.y + 4, area.y + (area.h - h) / 2);
    const out: Phaser.GameObjects.GameObject[] = [];
    out.push(scene.add.rectangle(cx, y + h / 2, w, h, 0x10233a, 0.94).setStrokeStyle(2, 0xffffff, 0.45));
    y += 14;
    out.push(
      scene.add
        .text(cx, y, 'Fais glisser les commandes pour les placer.', {
          fontFamily: FONT,
          fontSize: `${textSize}px`,
          color: '#ffffff',
          align: 'center',
          wordWrap: { width: w - 24 },
        })
        .setOrigin(0.5, 0),
    );
    y += textSize * 2.6 + gap;

    // Joystick / Flèches.
    const half = (w - 36) / 2;
    const modes: [TouchMode, string][] = [
      ['joystick', 'Joystick'],
      ['arrows', 'Flèches'],
    ];
    modes.forEach(([mode, label], i) => {
      const on = this.settings.mode === mode;
      out.push(
        createButton(scene, cx + (i === 0 ? -1 : 1) * (half / 2 + 6), y + btnH / 2, half, btnH, label, () => {
          if (!on) this.save({ ...this.settings, mode });
        }, { fill: on ? 0x9a6a00 : 0x1d3a5c, fontSize: textSize + 2 }),
      );
    });
    y += btnH + gap;

    // Taille des commandes.
    const pct = Math.round(this.settings.scale * 100);
    out.push(
      scene.add.text(cx, y, `Taille : ${pct} %`, { fontFamily: FONT, fontSize: `${textSize}px`, color: '#ffffff' }).setOrigin(0.5, 0),
    );
    y += textSize + 20;
    const trackW = w - 48;
    const left = cx - trackW / 2;
    out.push(scene.add.rectangle(cx, y, trackW, 8, 0xffffff, 0.3));
    const ratio = (this.settings.scale - MIN_SCALE) / (MAX_SCALE - MIN_SCALE);
    const knob = scene.add.circle(left + ratio * trackW, y, 13, 0xffd15c).setStrokeStyle(2, 0x000000, 0.5);
    out.push(knob);
    const zone = scene.add.rectangle(cx, y, trackW + 28, 40, 0xffffff, 0.001).setInteractive({ useHandCursor: true });
    const valueAt = (px: number): number => {
      const t = Math.min(1, Math.max(0, (px - left) / trackW));
      return clampScale(MIN_SCALE + Math.round((t * (MAX_SCALE - MIN_SCALE)) / SCALE_STEP) * SCALE_STEP);
    };
    // Le curseur suit le doigt ; la taille est appliquée au lâcher (tout est redessiné).
    let pending: number | null = null;
    const follow = (p: Phaser.Input.Pointer): void => {
      pending = valueAt(p.x);
      knob.setX(left + ((pending - MIN_SCALE) / (MAX_SCALE - MIN_SCALE)) * trackW);
    };
    const commit = (): void => {
      if (pending !== null && pending !== this.settings.scale) this.save({ ...this.settings, scale: pending });
      pending = null;
    };
    zone.on('pointerdown', follow);
    zone.on('pointermove', (p: Phaser.Input.Pointer) => p.isDown && follow(p));
    zone.on('pointerup', commit);
    zone.on('pointerout', commit);
    out.push(zone);
    y += 20 + gap;

    out.push(
      createButton(scene, cx - (half / 2 + 6), y + btnH / 2, half, btnH, 'Par défaut', () => this.save(resetControls(this.settings)), {
        fontSize: textSize + 2,
      }),
      createButton(scene, cx + (half / 2 + 6), y + btnH / 2, half, btnH, 'Terminé', () => this.close(), {
        fontSize: textSize + 2,
        fill: 0x1f5a37,
      }),
    );
    return out;
  }

  /** Une commande déplaçable, dessinée comme en jeu, avec son nom. */
  private buildControl(id: ControlId, r: Rect, view: ControlsView, others: readonly Rect[]): Phaser.GameObjects.Container {
    const { scene } = this;
    const sizes = controlSizes(view.viewW, view.viewH, this.settings.scale);
    const parts: Phaser.GameObjects.GameObject[] = [];
    const outline = scene.add.graphics();
    outline.lineStyle(2, 0xffd15c, 0.7).strokeRect(-r.w / 2 - 3, -r.h / 2 - 3, r.w + 6, r.h + 6);
    parts.push(outline);
    if (id === 'pad') {
      const g = scene.add.graphics();
      if (this.settings.mode === 'arrows') drawArrowPad(g, r.w, null);
      else drawJoystick(g, r.w);
      parts.push(g);
    } else if (id === 'pause') {
      parts.push(
        scene.add.rectangle(0, 0, r.w, r.h, 0x1d3a5c, 0.95).setStrokeStyle(2, 0xffffff, 0.55),
        scene.add.text(0, 0, 'II', { fontFamily: FONT, fontStyle: 'bold', fontSize: `${Math.round(r.w * 0.45)}px`, color: '#ffffff' }).setOrigin(0.5),
      );
    } else {
      const d = sizes.button;
      const icons: string[] = id === 'undo' ? ['retour'] : SAMPLE_POWERS;
      const row = r.w >= r.h;
      icons.forEach((icon, i) => {
        const ox = row ? -r.w / 2 + d / 2 + i * (d + CONTROL_GAP) : 0;
        const oy = row ? 0 : -r.h / 2 + d / 2 + i * (d + CONTROL_GAP);
        parts.push(
          scene.add.circle(ox, oy, d / 2, 0x06101c, 0.78).setStrokeStyle(2, 0xffffff, 0.6),
          scene.add.image(ox, oy, ICONS_KEY, icon).setDisplaySize(d * 0.62, d * 0.62),
        );
      });
    }
    const label = scene.add
      .text(0, -r.h / 2 - 6, LABELS[id], {
        fontFamily: FONT,
        fontStyle: 'bold',
        fontSize: '13px',
        color: '#ffd15c',
        stroke: '#06101c',
        strokeThickness: 3,
      })
      .setOrigin(0.5, 1);
    parts.push(label);
    const c = scene.add.container(r.x + r.w / 2, r.y + r.h / 2, parts).setSize(r.w + 6, r.h + 6);
    c.setInteractive({ draggable: true, useHandCursor: true });
    const box = { w: r.w, h: r.h };
    c.on('drag', (_p: Phaser.Input.Pointer, dragX: number, dragY: number) => {
      const p = clampCenter(dragX, dragY, box, view);
      c.setPosition(p.x, p.y);
    });
    c.on('dragend', () => {
      // Lâchée sur une autre commande : poussée à la place libre la plus proche.
      const free = freeCenter(c.x, c.y, box, others, view);
      if (!free) return this.build();
      const o = orientationOf(view.viewW, view.viewH);
      this.save(moveControl(this.settings, o, id, toSpot(free.x, free.y, view.viewW, view.viewH)));
    });
    return c;
  }

  private close(): void {
    if (this.closed) return;
    this.destroy();
    this.options.onClose();
  }

  destroy(): void {
    this.closed = true;
    this.scene.scale.off(Phaser.Scale.Events.RESIZE, this.build, this);
    this.scene.input.keyboard?.off('keydown-ESC', this.close, this);
    this.root?.destroy();
    this.root = null;
  }
}

/** Contour en pointillés. */
function dashedRect(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, color: number, alpha: number): void {
  const dash = 8;
  g.fillStyle(color, alpha);
  for (let i = 0; i < w; i += dash * 2) {
    const len = Math.min(dash, w - i);
    g.fillRect(x + i, y, len, 2);
    g.fillRect(x + i, y + h - 2, len, 2);
  }
  for (let j = 0; j < h; j += dash * 2) {
    const len = Math.min(dash, h - j);
    g.fillRect(x, y + j, 2, len);
    g.fillRect(x + w - 2, y + j, 2, len);
  }
}
