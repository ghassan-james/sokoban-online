// Dessin du plateau : cadre du monde, sol, murs, objectifs, caisses et joueurs.
// Les objets sont créés une fois ; layout() les repositionne (redimensionnement),
// sync() suit l'état du jeu et anime les déplacements.

import * as Phaser from 'phaser';
import { isBoxOnGoal, terrainAt, TICK_MS, WALK_TICKS } from '@sokoban/core';
import type { Dir, GameState, LevelDef, OrthoDir } from '@sokoban/core';
import type { BoardLayout } from '../layout';
import { floorIndex, SPRITES, themeFor, wallVariant } from '../themes';
import type { Theme } from '../themes';

/** Teintes des joueurs 2 à 4 (le joueur 1 garde ses couleurs). */
export const PLAYER_TINTS = [0xffffff, 0x4fc3ff, 0x7cff6b, 0xffd15c] as const;

// Durée provisoire d'un pas animé (les délais par mouvement arrivent avec la Task 4).
const MOVE_MS = TICK_MS * WALK_TICKS;

const ORTHO_SPRITE: Record<OrthoDir, string> = {
  up: SPRITES.playerUp,
  down: SPRITES.playerDown,
  left: SPRITES.playerLeft,
  right: SPRITES.playerRight,
};

/** Une diagonale prend l'image de sa composante horizontale. */
const FACING_SPRITE: Record<Dir, string> = {
  ...ORTHO_SPRITE,
  upLeft: ORTHO_SPRITE.left,
  downLeft: ORTHO_SPRITE.left,
  upRight: ORTHO_SPRITE.right,
  downRight: ORTHO_SPRITE.right,
};

const DEPTH = { frame: 0, floor: 1, goal: 2, wall: 3, box: 4, player: 5, label: 6 } as const;

/** Couleur CSS d'un joueur (le joueur 1, non teinté, a son pseudo en blanc). */
export function playerColorCss(index: number): string {
  const tint = PLAYER_TINTS[index] ?? 0xffffff;
  return `#${tint.toString(16).padStart(6, '0')}`;
}

/** Objet posé sur une case fixe (sol, mur, objectif). */
interface CellImage {
  img: Phaser.GameObjects.Image;
  cx: number;
  cy: number;
}

/** Caisse ou joueur : sa case actuelle, éventuellement en cours d'animation. */
interface Mobile {
  img: Phaser.GameObjects.Image;
  cx: number;
  cy: number;
}

export class BoardView {
  private readonly theme: Theme;
  private readonly cells: CellImage[] = [];
  private readonly boxes: Mobile[] = [];
  private readonly players: Mobile[] = [];
  /** Pseudos au-dessus des joueurs (parties en ligne seulement). */
  private labels: Phaser.GameObjects.Text[] = [];
  private readonly frameBacking: Phaser.GameObjects.Rectangle;
  private readonly frameParts: {
    top: Phaser.GameObjects.TileSprite;
    bottom: Phaser.GameObjects.TileSprite;
    left: Phaser.GameObjects.TileSprite;
    right: Phaser.GameObjects.TileSprite;
    corners: [Phaser.GameObjects.Image, Phaser.GameObjects.Image, Phaser.GameObjects.Image, Phaser.GameObjects.Image];
  } | null;
  private current: BoardLayout = { tile: 64, x: 0, y: 0, framePad: 58 };

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly level: LevelDef,
    state: GameState,
  ) {
    this.theme = themeFor(level.world);
    const add = scene.add;

    // Cadre : fond opaque (comme main.py) puis bandes répétées et coins.
    this.frameBacking = add.rectangle(0, 0, 1, 1, this.theme.frameBacking).setOrigin(0).setDepth(DEPTH.frame);
    const f = this.theme.frame;
    this.frameParts = f
      ? {
          top: add.tileSprite(0, 0, 1, 1, f.border_top).setOrigin(0).setDepth(DEPTH.frame),
          bottom: add.tileSprite(0, 0, 1, 1, f.border_bottom).setOrigin(0).setDepth(DEPTH.frame),
          left: add.tileSprite(0, 0, 1, 1, f.border_left).setOrigin(0).setDepth(DEPTH.frame),
          right: add.tileSprite(0, 0, 1, 1, f.border_right).setOrigin(0).setDepth(DEPTH.frame),
          corners: [
            add.image(0, 0, f.corner_top_left).setOrigin(0, 0).setDepth(DEPTH.frame),
            add.image(0, 0, f.corner_top_right).setOrigin(1, 0).setDepth(DEPTH.frame),
            add.image(0, 0, f.corner_bottom_left).setOrigin(0, 1).setDepth(DEPTH.frame),
            add.image(0, 0, f.corner_bottom_right).setOrigin(1, 1).setDepth(DEPTH.frame),
          ],
        }
      : null;

    // Terrain : du sol sous toutes les cases du rectangle (comme l'ancien jeu), puis murs et objectifs.
    for (let cy = 0; cy < level.height; cy++) {
      for (let cx = 0; cx < level.width; cx++) {
        const floor = this.theme.floors[floorIndex(cx, cy)]!;
        this.addCell(floor, cx, cy, DEPTH.floor);
        const t = terrainAt(level, cx, cy);
        if (t === 'wall') this.addCell(this.theme.walls[wallVariant(level, cx, cy)], cx, cy, DEPTH.wall);
        else if (t === 'goal') this.addCell(SPRITES.goal, cx, cy, DEPTH.goal);
      }
    }

    for (const b of state.boxes) {
      this.boxes.push({ img: add.image(0, 0, SPRITES.box).setOrigin(0).setDepth(DEPTH.box), cx: b.x, cy: b.y });
    }
    for (const p of state.players) {
      const img = add.image(0, 0, FACING_SPRITE[p.facing]).setOrigin(0).setDepth(DEPTH.player);
      if (p.id > 0) img.setTint(PLAYER_TINTS[p.id] ?? 0xffffff);
      this.players.push({ img, cx: p.x, cy: p.y });
    }
    this.sync(state, false);
  }

  private addCell(texture: string, cx: number, cy: number, depth: number): void {
    const img = this.scene.add.image(0, 0, texture).setOrigin(0).setDepth(depth);
    this.cells.push({ img, cx, cy });
  }

  get layoutInfo(): BoardLayout {
    return this.current;
  }

  /** Repositionne tout pour une nouvelle taille de case (sans recréer les objets). */
  layout(l: BoardLayout): void {
    this.current = l;
    const { tile, x, y, framePad: p } = l;
    const w = this.level.width * tile;
    const h = this.level.height * tile;

    for (const c of this.cells) c.img.setPosition(x + c.cx * tile, y + c.cy * tile).setDisplaySize(tile, tile);
    for (const m of [...this.boxes, ...this.players]) {
      this.scene.tweens.killTweensOf(m.img);
      m.img.setPosition(this.px(m.cx), this.py(m.cy)).setDisplaySize(tile, tile);
    }

    this.frameBacking.setPosition(x - p, y - p).setSize(w + 2 * p, h + 2 * p);
    const f = this.frameParts;
    if (!f) return;
    this.frameBacking.setVisible(p > 0);
    const strip = (s: Phaser.GameObjects.TileSprite, sx: number, sy: number, sw: number, sh: number, scale: number) => {
      s.setPosition(sx, sy).setSize(sw, sh).setTileScale(scale, scale).setVisible(p > 0);
    };
    // Bandes : épaisseur = cadre ; motif à l'échelle pour garder ses proportions.
    strip(f.top, x - p, y - p, w + 2 * p, p, p / f.top.texture.getSourceImage().height);
    strip(f.bottom, x - p, y + h, w + 2 * p, p, p / f.bottom.texture.getSourceImage().height);
    strip(f.left, x - p, y - p, p, h + 2 * p, p / f.left.texture.getSourceImage().width);
    strip(f.right, x + w, y - p, p, h + 2 * p, p / f.right.texture.getSourceImage().width);
    // Coins : tiennent dans un carré de 1,2 × cadre (make_world_frame_from_parts de main.py).
    const [tl, tr, bl, br] = f.corners;
    const fit = (img: Phaser.GameObjects.Image, cx: number, cy: number) => {
      const src = img.texture.getSourceImage();
      const s = (1.2 * p) / Math.max(src.width, src.height);
      img.setPosition(cx, cy).setScale(s).setVisible(p > 0);
    };
    fit(tl, x - p, y - p);
    fit(tr, x + w + p, y - p);
    fit(bl, x - p, y + h + p);
    fit(br, x + w + p, y + h + p);
  }

  /** Affiche un pseudo au-dessus de chaque joueur (index = joueur de la partie). */
  setNames(names: readonly string[]): void {
    for (const t of this.labels) t.destroy();
    this.labels = this.players.map((_, i) =>
      this.scene.add
        .text(0, 0, names[i] ?? '', {
          fontFamily: 'Segoe UI, Arial, sans-serif',
          fontStyle: 'bold',
          color: playerColorCss(i),
          stroke: '#000000',
          strokeThickness: 3,
        })
        .setOrigin(0.5, 1)
        .setDepth(DEPTH.label),
    );
    this.updateLabels();
  }

  /** Recale les pseudos sur les joueurs (à appeler à chaque image : les joueurs sont animés). */
  updateLabels(): void {
    const { tile } = this.current;
    const size = Math.round(Math.max(11, Math.min(18, tile * 0.3)));
    this.labels.forEach((t, i) => {
      const m = this.players[i];
      if (!m) return;
      if (t.style.fontSize !== `${size}px`) t.setFontSize(size);
      t.setPosition(m.img.x + tile / 2, m.img.y + 2).setAlpha(m.img.alpha);
    });
  }

  /** Met caisses et joueurs à jour ; anime vers la nouvelle case si `animate`. */
  sync(state: GameState, animate: boolean): void {
    state.boxes.forEach((b, i) => {
      const m = this.boxes[i]!;
      m.img.setTexture(isBoxOnGoal(this.level, b) ? SPRITES.boxOnTarget : SPRITES.box);
      this.moveTo(m, b.x, b.y, animate);
    });
    state.players.forEach((p, i) => {
      const m = this.players[i]!;
      m.img.setTexture(FACING_SPRITE[p.facing]);
      m.img.setAlpha(p.alive ? 1 : 0.35);
      this.moveTo(m, p.x, p.y, animate);
    });
  }

  private moveTo(m: Mobile, cx: number, cy: number, animate: boolean): void {
    const { tile } = this.current;
    // setTexture remet la taille d'origine : on réimpose la taille d'affichage.
    m.img.setDisplaySize(tile, tile);
    if (m.cx === cx && m.cy === cy && !animate) {
      m.img.setPosition(this.px(cx), this.py(cy));
      return;
    }
    if (m.cx === cx && m.cy === cy) return;
    m.cx = cx;
    m.cy = cy;
    this.scene.tweens.killTweensOf(m.img);
    if (animate) {
      this.scene.tweens.add({ targets: m.img, x: this.px(cx), y: this.py(cy), duration: MOVE_MS, ease: 'Sine.easeOut' });
    } else {
      m.img.setPosition(this.px(cx), this.py(cy));
    }
  }

  private px(cx: number): number {
    return this.current.x + cx * this.current.tile;
  }

  private py(cy: number): number {
    return this.current.y + cy * this.current.tile;
  }

  destroy(): void {
    for (const t of this.labels) t.destroy();
    this.labels = [];
    for (const c of this.cells) c.img.destroy();
    for (const m of [...this.boxes, ...this.players]) {
      this.scene.tweens.killTweensOf(m.img);
      m.img.destroy();
    }
    this.frameBacking.destroy();
    if (this.frameParts) {
      const f = this.frameParts;
      for (const o of [f.top, f.bottom, f.left, f.right, ...f.corners]) o.destroy();
    }
  }
}
