// Écran « Mon personnage » : 8 personnages tout faits (un clic = choisir), réglage de chaque
// partie, aperçu qui tourne et marche, « Au hasard ». Chaque changement est enregistré.
// Souris et toucher : boutons. Clavier et manette : flèches ou croix pour se déplacer
// (gauche/droite change la valeur d'un réglage), Entrée ou A pour valider, Échap ou B pour revenir.

import * as Phaser from 'phaser';
import {
  AVATAR_CHOICES,
  AVATAR_PARTS,
  AVATAR_PRESETS,
  DEFAULT_AVATAR,
  randomAvatar,
  sameAvatar,
  type AvatarConfig,
  type AvatarPart,
  type Dir,
  type OrthoDir,
} from '@sokoban/core';
import { PORTRAIT, walkPose, type AvatarPose, type AvatarView } from '../avatar/frames';
import { CHOICE_NAMES, PART_LABELS, swatchFor } from '../avatar/palette';
import { AVATAR_SIZES, loadAvatar, loadAvatarSize, saveAvatar, saveAvatarSize } from '../avatar/storage';
import { CELL_H, CELL_W } from '../avatar/parts';
import { avatarTexture, ensureAvatarTextures, touchAvatar } from '../avatar/textures';
import { mergePads, pressedNow, readPad, type PadButtons, type PadLike } from '../gamepad';
import { Backdrop } from '../render/Backdrop';
import { loadSave } from '../save';
import { menuWorld } from '../themes';
import { ACCENT, createButton, FONT } from '../ui/Dialog';

const MUTED = '#c9d6e4';
const PANEL = 0x10233a;
/** Aperçu : durée passée dans chaque direction, dont la marche au début. */
const VIEW_MS = 2400;
const WALK_MS = 1700;
const WALK_FRAME_MS = 130;
/** Manette : délai avant la répétition d'une direction tenue, puis intervalle. */
const REPEAT_DELAY_MS = 380;
const REPEAT_MS = 140;

const KEY_DIRS: Record<string, OrthoDir> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  z: 'up',
  q: 'left',
  s: 'down',
  d: 'right',
};
const CODE_DIRS: Record<string, OrthoDir> = { KeyW: 'up', KeyA: 'left', KeyS: 'down', KeyD: 'right' };

/** Élément atteignable au clavier ou à la manette. */
interface Focusable {
  x: number;
  y: number;
  w: number;
  h: number;
  row: number;
  activate: () => void;
  /** Réglage : gauche et droite changent la valeur au lieu de déplacer le curseur. */
  step?: (delta: number) => void;
}

const VIEW_FACING: Record<AvatarView, Dir> = { down: 'down', up: 'up', left: 'left', right: 'right' };
/** Ordre de l'aperçu qui tourne : face, gauche, dos, droite. */
const SPIN: readonly AvatarView[] = ['down', 'left', 'up', 'right'];

export class AvatarScene extends Phaser.Scene {
  private avatar: AvatarConfig = DEFAULT_AVATAR;
  private backdrop: Backdrop | null = null;
  /** Avatar montré par l'aperçu : le dernier dont les images sont prêtes. */
  private shown: AvatarConfig = DEFAULT_AVATAR;
  private preview: Phaser.GameObjects.Image | null = null;
  private previewBase = { x: 0, y: 0, w: 0, h: 0 };
  private focusables: Focusable[] = [];
  private focus = 0;
  private focusVisible = false;
  private ring: Phaser.GameObjects.Rectangle | null = null;
  private padPrev: PadButtons | null = null;
  private padDir: OrthoDir | null = null;
  private padRepeatAt = 0;
  private startedAt = 0;

  constructor() {
    super('avatar');
  }

  init(): void {
    this.avatar = loadAvatar() ?? DEFAULT_AVATAR;
    this.shown = this.avatar;
    this.focus = 0;
    this.focusVisible = false;
    this.padPrev = null;
    this.padDir = null;
    this.preview = null;
    this.ring = null;
  }

  create(): void {
    this.startedAt = performance.now();
    this.scale.on(Phaser.Scale.Events.RESIZE, this.build, this);
    this.input.keyboard?.on('keydown', this.onKey, this);
    this.input.on('pointerdown', this.hideFocus, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.build, this);
      this.input.keyboard?.off('keydown', this.onKey, this);
      this.input.off('pointerdown', this.hideFocus, this);
    });
    // Vignettes des personnages tout faits, puis toutes les images de l'avatar choisi.
    for (const p of AVATAR_PRESETS) {
      void ensureAvatarTextures(this.textures, p.avatar, PORTRAIT).then((created) => {
        if (created && this.scene.isActive()) this.build();
      });
    }
    this.loadShown(this.avatar);
    this.build();
  }

  // --- Avatar ----------------------------------------------------------------------

  private setAvatar(a: AvatarConfig): void {
    this.avatar = a;
    saveAvatar(a);
    this.loadShown(a);
    this.build();
  }

  /** L'aperçu passe au nouvel avatar dès que ses images sont prêtes. */
  private loadShown(a: AvatarConfig): void {
    void ensureAvatarTextures(this.textures, a).then(() => {
      if (sameAvatar(this.avatar, a)) this.shown = a;
    });
  }

  private cycle(part: AvatarPart, delta: number): void {
    const n = AVATAR_CHOICES[part];
    this.setAvatar({ ...this.avatar, [part]: (((this.avatar[part] + delta) % n) + n) % n });
  }

  private back(): void {
    this.scene.start('menu');
  }

  // --- Mise en page ---------------------------------------------------------------------

  private build(): void {
    this.children.removeAll(true);
    this.focusables = [];
    this.preview = null;
    this.ring = null;
    const { width: W, height: H } = this.scale;
    this.backdrop?.destroy();
    this.backdrop = new Backdrop(this, menuWorld(loadSave()));
    this.add.rectangle(0, 0, W, H, 0x06101c, 0.7).setOrigin(0).setDepth(-9);

    const small = W < 600 || H < 520;
    const m = small ? 12 : 20;
    const titleSize = small ? 22 : 30;
    this.add
      .text(W / 2, m + titleSize / 2, 'Mon personnage', {
        fontFamily: FONT,
        fontStyle: 'bold',
        fontSize: `${titleSize}px`,
        color: ACCENT,
        stroke: '#000000',
        strokeThickness: 4,
      })
      .setOrigin(0.5);
    const top = m + titleSize + (small ? 8 : 16);
    const btnH = Math.round(Math.max(40, Math.min(52, H * 0.07)));
    const wide = W >= H * 1.15 && W >= 640;

    if (wide) {
      const colW = Math.min(560, (W - 3 * m) / 2);
      const leftX = W / 2 - m / 2 - colW;
      const rightX = W / 2 + m / 2;
      const rowH = Math.max(34, Math.min(54, (H - top - btnH - 3 * m) / 6));
      const blockH = 6 * rowH + m + btnH;
      const gridH = this.buildPresets(leftX, top, colW, H - top - m);
      const y = top + Math.max(0, (gridH - blockH) / 2);
      this.buildSettings(rightX, y, colW, rowH);
      this.buildButtons(rightX, y + 6 * rowH + m + btnH / 2, colW, btnH);
    } else {
      const colW = Math.min(520, W - 2 * m);
      const x0 = (W - colW) / 2;
      const rowH = Math.max(34, Math.min(46, H * 0.058));
      const gridH = this.buildPresets(x0, top, colW, H - top - 6 * rowH - btnH - 3 * m);
      const y = top + gridH + m;
      this.buildSettings(x0, y, colW, rowH);
      this.buildButtons(x0, y + 6 * rowH + m + btnH / 2, colW, btnH);
    }

    this.focus = Math.min(this.focus, this.focusables.length - 1);
    this.updateRing();
  }

  /** Grille 4 × 2 des personnages tout faits. Renvoie la hauteur occupée. */
  private buildPresets(x: number, y: number, w: number, maxH: number): number {
    const gap = 8;
    let cellW = (w - 3 * gap) / 4;
    const nameSize = Math.round(Math.max(11, Math.min(16, cellW * 0.15)));
    const cellH = Math.max(56, Math.min(cellW * 1.15 + nameSize + 8, (maxH - gap) / 2));
    cellW = Math.min(cellW, (cellH - nameSize - 10) * 1.1);
    const gridW = 4 * cellW + 3 * gap;
    const x0 = x + (w - gridW) / 2;
    AVATAR_PRESETS.forEach((preset, i) => {
      const col = i % 4;
      const row = Math.floor(i / 4);
      const cx = x0 + col * (cellW + gap) + cellW / 2;
      const cy = y + row * (cellH + gap) + cellH / 2;
      const selected = sameAvatar(preset.avatar, this.avatar);
      const bg = this.add
        .rectangle(cx, cy, cellW, cellH, selected ? 0x2a4f7a : 0x1d3a5c, 0.92)
        .setStrokeStyle(selected ? 3 : 2, selected ? 0xffd15c : 0xffffff, selected ? 1 : 0.4)
        .setInteractive({ useHandCursor: true });
      bg.on('pointerover', () => bg.setFillStyle(0x2a4f7a, 1));
      bg.on('pointerout', () => bg.setFillStyle(selected ? 0x2a4f7a : 0x1d3a5c, 0.92));
      bg.on('pointerup', () => this.setAvatar({ ...preset.avatar }));
      const ph = Math.min(cellH - nameSize - 12, ((cellW - 6) * CELL_H) / CELL_W);
      const key = avatarTexture(this.textures, preset.avatar, 'down', 'stand');
      if (key) this.add.image(cx, cy - cellH / 2 + 4 + ph, key).setOrigin(0.5, 1).setDisplaySize((ph * CELL_W) / CELL_H, ph);
      this.add
        .text(cx, cy + cellH / 2 - 4, preset.name, {
          fontFamily: FONT,
          fontStyle: 'bold',
          fontSize: `${nameSize}px`,
          color: selected ? ACCENT : '#ffffff',
        })
        .setOrigin(0.5, 1);
      this.focusables.push({ x: cx, y: cy, w: cellW, h: cellH, row, activate: () => this.setAvatar({ ...preset.avatar }) });
    });
    return 2 * cellH + gap;
  }

  /** Aperçu à gauche, réglages des six parties à droite. */
  private buildSettings(x: number, y: number, w: number, rowH: number): void {
    const blockH = 6 * rowH;
    const pw = Math.round(Math.min(w * 0.34, blockH * 0.8, 200));
    this.add.rectangle(x + pw / 2, y + blockH / 2, pw, blockH - 4, PANEL, 0.85).setStrokeStyle(2, 0xffffff, 0.3);
    const ph = Math.min(blockH - 24, ((pw - 12) * CELL_H) / CELL_W);
    const footY = y + blockH - 12;
    this.add.ellipse(x + pw / 2, footY - 1, ph * 0.6, ph * 0.08, 0x000000, 0.3);
    this.previewBase = { x: x + pw / 2, y: footY, w: (ph * CELL_W) / CELL_H, h: ph };
    this.preview = this.add.image(this.previewBase.x, footY, '__DEFAULT').setOrigin(0.5, 1).setVisible(false);
    this.updatePreview(performance.now());

    const sx = x + pw + 10;
    const sw = w - pw - 10;
    const a = rowH - 6;
    const small = rowH < 40;
    AVATAR_PARTS.forEach((part, i) => {
      const cy = y + rowH * (i + 0.5);
      const value = this.avatar[part];
      const rowBg = this.add.rectangle(sx + sw / 2, cy, sw, rowH - 4, PANEL, 0.6).setInteractive({ useHandCursor: true });
      rowBg.on('pointerup', () => this.cycle(part, 1));
      createButton(this, sx + a / 2, cy, a, a, '‹', () => this.cycle(part, -1), { fontSize: Math.round(a * 0.7) });
      createButton(this, sx + sw - a / 2, cy, a, a, '›', () => this.cycle(part, 1), { fontSize: Math.round(a * 0.7) });
      const mid = sx + sw / 2;
      this.add
        .text(mid, cy - rowH * 0.2, PART_LABELS[part], { fontFamily: FONT, fontSize: `${small ? 11 : 13}px`, color: MUTED })
        .setOrigin(0.5);
      const name = CHOICE_NAMES[part][value] ?? String(value + 1);
      const valueText = this.add
        .text(mid, cy + rowH * 0.17, name, { fontFamily: FONT, fontStyle: 'bold', fontSize: `${small ? 14 : 17}px`, color: '#ffffff' })
        .setOrigin(0.5);
      const swatch = swatchFor(part, value);
      if (swatch) {
        const r = small ? 5 : 6;
        valueText.setX(mid + r + 3);
        this.add
          .circle(mid - valueText.width / 2 - 3, cy + rowH * 0.17, r, Number.parseInt(swatch.slice(1), 16))
          .setStrokeStyle(1.5, 0x000000, 0.6);
      }
      this.focusables.push({
        x: sx + sw / 2,
        y: cy,
        w: sw,
        h: rowH - 4,
        row: 2 + i,
        activate: () => this.cycle(part, 1),
        step: (d) => this.cycle(part, d),
      });
    });
  }

  private buildButtons(x: number, cy: number, w: number, btnH: number): void {
    const bw = (w - 20) / 3;
    const fontSize = w < 400 ? 14 : 18;
    const xs = [x + bw / 2, x + w / 2, x + w - bw / 2];
    const sizeLabel = (): string => `Taille : ${AVATAR_SIZES[loadAvatarSize()]!.label}`;
    const nextSize = (): void => {
      saveAvatarSize((loadAvatarSize() + 1) % AVATAR_SIZES.length);
      this.build();
    };
    const random = (): void => this.setAvatar(randomAvatar(Math.random));
    createButton(this, xs[0]!, cy, bw, btnH, 'Au hasard', random, { fontSize });
    createButton(this, xs[1]!, cy, bw, btnH, sizeLabel(), nextSize, { fontSize });
    createButton(this, xs[2]!, cy, bw, btnH, 'Retour', () => this.back(), { fontSize, fill: 0x2f6b3a });
    this.focusables.push(
      { x: xs[0]!, y: cy, w: bw, h: btnH, row: 8, activate: random },
      { x: xs[1]!, y: cy, w: bw, h: btnH, row: 8, activate: nextSize },
      { x: xs[2]!, y: cy, w: bw, h: btnH, row: 8, activate: () => this.back() },
    );
  }

  // --- Aperçu ------------------------------------------------------------------------------

  override update(): void {
    const now = performance.now();
    for (const p of AVATAR_PRESETS) touchAvatar(p.avatar);
    touchAvatar(this.avatar);
    this.updatePreview(now);
    this.readPads(now);
  }

  /** L'aperçu tourne (face, gauche, dos, droite) et marche quelques pas dans chaque direction. */
  private updatePreview(now: number): void {
    const img = this.preview;
    if (!img) return;
    const t = now - this.startedAt;
    const view = SPIN[Math.floor(t / VIEW_MS) % SPIN.length]!;
    const inView = t % VIEW_MS;
    const walking = inView < WALK_MS;
    let pose: AvatarPose = 'stand';
    if (walking) pose = walkPose((inView / WALK_FRAME_MS) / 2);
    else if (inView > VIEW_MS - 160 && view !== 'up') pose = 'blink';
    const key = avatarTexture(this.textures, this.shown, VIEW_FACING[view], pose);
    if (!key) return;
    const { x, y, w, h } = this.previewBase;
    // Petit rebond à chaque pas.
    const bob = walking ? Math.abs(Math.sin((inView / WALK_FRAME_MS) * (Math.PI / 2))) * h * 0.025 : 0;
    img.setTexture(key).setDisplaySize(w, h).setPosition(x, y - bob).setVisible(true);
  }

  // --- Clavier et manette ---------------------------------------------------------------------

  private readonly hideFocus = (): void => {
    this.focusVisible = false;
    this.updateRing();
  };

  private onKey(e: KeyboardEvent): void {
    const dir = KEY_DIRS[e.key] ?? KEY_DIRS[e.key.toLowerCase()] ?? CODE_DIRS[e.code];
    if (dir) this.move(dir);
    else if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) this.activate();
    else if (e.key === 'Escape' || e.key === 'Backspace') this.back();
  }

  private readPads(now: number): void {
    let pads: readonly (PadLike | null)[] = [];
    try {
      pads = Array.from(navigator.getGamepads?.() ?? []);
    } catch {
      return;
    }
    const reading = mergePads(pads.filter((p): p is PadLike => !!p).map(readPad));
    // Première lecture : le bouton qui a ouvert l'écran ne compte pas.
    const fired = this.padPrev ? pressedNow(this.padPrev, reading) : [];
    this.padPrev = reading;
    const dir: OrthoDir | null =
      reading.dir === 'up' || reading.dir === 'down' || reading.dir === 'left' || reading.dir === 'right' ? reading.dir : null;
    if (dir !== this.padDir) {
      this.padDir = dir;
      this.padRepeatAt = now + REPEAT_DELAY_MS;
      if (dir) this.move(dir);
    } else if (dir && now >= this.padRepeatAt) {
      this.padRepeatAt = now + REPEAT_MS;
      this.move(dir);
    }
    if (fired.includes('a')) this.activate();
    else if (fired.includes('b') || fired.includes('start')) this.back();
  }

  private activate(): void {
    if (!this.focusVisible) return this.showFocus();
    this.focusables[this.focus]?.activate();
  }

  private showFocus(): void {
    this.focusVisible = true;
    this.updateRing();
  }

  /** Haut/bas : rangée voisine (élément le plus proche) ; gauche/droite : valeur ou voisin. */
  private move(dir: OrthoDir): void {
    if (!this.focusVisible) return this.showFocus();
    const items = this.focusables;
    const cur = items[this.focus];
    if (!cur) return;
    if (dir === 'left' || dir === 'right') {
      const d = dir === 'left' ? -1 : 1;
      if (cur.step) return cur.step(d);
      const row = items.map((it, i) => ({ it, i })).filter((o) => o.it.row === cur.row);
      const k = row.findIndex((o) => o.i === this.focus);
      const next = row[k + d];
      if (next) this.focus = next.i;
    } else {
      const rows = [...new Set(items.map((it) => it.row))].sort((a, b) => a - b);
      const r = rows.indexOf(cur.row) + (dir === 'up' ? -1 : 1);
      const target = rows[r];
      if (target === undefined) return;
      let best = this.focus;
      let bestDx = Infinity;
      items.forEach((it, i) => {
        if (it.row !== target) return;
        const dx = Math.abs(it.x - cur.x);
        if (dx < bestDx) {
          bestDx = dx;
          best = i;
        }
      });
      this.focus = best;
    }
    this.updateRing();
  }

  /** Cadre jaune autour de l'élément choisi au clavier ou à la manette (caché à la souris). */
  private updateRing(): void {
    this.ring?.destroy();
    this.ring = null;
    const it = this.focusables[this.focus];
    if (!it || !this.focusVisible) return;
    this.ring = this.add.rectangle(it.x, it.y, it.w + 6, it.h + 6).setStrokeStyle(3, 0xffd15c, 1).setDepth(20);
  }
}

