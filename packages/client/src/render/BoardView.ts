// Dessin du plateau : cadre du monde, sol, murs, objectifs, caisses et joueurs.
// Les objets sont créés une fois ; layout() fixe la taille des cases, sync() suit l'état du
// jeu (cases visées, poses, effets) et update(now), à chaque image, place les sprites : glisse
// continue d'une case à l'autre (motion.ts), rebond de marche, pose « pousse », repos.

import * as Phaser from 'phaser';
import { isBoxOnGoal, terrainAt } from '@sokoban/core';
import type { Dir, GameEvent, GameState, LevelDef, OrthoDir } from '@sokoban/core';
import type { BoardLayout } from '../layout';
import { floorIndex, SPRITES, themeFor, wallVariant } from '../themes';
import type { Theme } from '../themes';
import {
  BOX_BOUNCE_MS,
  boxBounce,
  idlePose,
  moveDurationMs,
  shakeOffset,
  stepBob,
  Track,
  turnPivot,
  TURN_PIVOT_MS,
} from './motion';
import { playerPose, type AvatarPose } from '../avatar/frames';
import { avatarScale } from '../avatar/storage';
import { alphaBounds, fitInBox, VISIBLE_FRAME } from './sprite';

/** Teintes des joueurs 2 à 4 (le joueur 1 garde ses couleurs). */
export const PLAYER_TINTS = [0xffffff, 0x4fc3ff, 0x7cff6b, 0xffd15c] as const;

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

/**
 * Clé de texture d'un joueur selon son index, sa direction et sa pose (debout, clignement,
 * marche 0 à 3, pousse) : point d'entrée des avatars. Le rendu l'appelle à chaque image.
 * Les anciennes images n'ont qu'une pose par direction.
 */
export type PlayerTextureFn = (player: number, facing: Dir, pose: AvatarPose) => string;
export const defaultPlayerTexture: PlayerTextureFn = (_player, facing) => FACING_SPRITE[facing];

/**
 * Profondeurs. Caisses, murs et joueurs sont triés par le bas de leur sprite (un objet plus bas
 * passe devant), entre OBJECTS_MIN et OBJECTS_MAX, sous la barre du haut (50).
 */
const DEPTH = { frame: 0, floor: 1, goal: 2, objectsMin: 10, objectsMax: 40, label: 45 } as const;
/**
 * Boîte du joueur en cases : toute la largeur de la case, et il dépasse vers le haut (vue de
 * trois quarts). L'image, rognée à sa partie visible, y tient sans être déformée.
 */
const PLAYER_WIDTH = 1;
const PLAYER_HEIGHT = 1.25;
/** Nom du cadre « partie visible » ajouté aux textures des joueurs. */
const TRIM_FRAME = VISIBLE_FRAME;
/** Marge du contour des caisses, en px. */
const BOX_MARGIN = 4;
/** Le joueur garde sa pose « pousse » un court instant après la fin de la glisse. */
const PUSH_POSE_HOLD_MS = 120;
/** Un joueur immobile depuis moins longtemps que ça est encore « en marche » (images lentes). */
const MOVING_GRACE_MS = 80;
/** Deux 'blocked' plus proches que ça : même appui, un seul tremblement. */
const BLOCKED_GAP_MS = 100;

/** Couleur CSS d'un joueur (le joueur 1, non teinté, a son pseudo en blanc). */
export function playerColorCss(index: number): string {
  const tint = PLAYER_TINTS[index] ?? 0xffffff;
  return `#${tint.toString(16).padStart(6, '0')}`;
}

/** Vecteur unitaire (signe) d'une direction. */
const DELTA: Record<Dir, [number, number]> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
  upLeft: [-1, -1],
  upRight: [1, -1],
  downLeft: [-1, 1],
  downRight: [1, 1],
};

/** Objet posé sur une case fixe (sol, mur, objectif). */
interface CellImage {
  img: Phaser.GameObjects.Image;
  cx: number;
  cy: number;
}

interface BoxSprite {
  img: Phaser.GameObjects.Image;
  track: Track;
  /** Arrivée sur un objectif : début du rebond (ms), ou null. */
  bounceAt: number | null;
}

interface PlayerSprite {
  img: Phaser.GameObjects.Image;
  track: Track;
  /** Position imposée de l'extérieur (joueurs distants interpolés), en cases. */
  external: { x: number; y: number } | null;
  facing: Dir;
  alive: boolean;
  pushing: boolean;
  /** Dernière position affichée, pour mesurer le trajet. */
  lastX: number;
  lastY: number;
  /** Trajet cumulé (cases, distance de Tchebychev) : sa partie fractionnaire rythme le rebond. */
  travel: number;
  lastMovedAt: number;
  turnAt: number;
  shakeAt: number;
  lastBlockedAt: number;
}

export interface BoardViewOptions {
  /** Joueur contrôlé sur cet appareil (tremblement contre un obstacle, recul différé). -1 : aucun. */
  localPlayer?: number;
  /** En ligne : un recul d'une case du joueur local (prédiction démentie) attend un peu avant d'être montré. */
  deferStepBack?: boolean;
  /**
   * En ligne : retard d'affichage des joueurs distants (interpolés). Une caisse qu'ils poussent,
   * ou le joueur local qu'ils poussent, part avec ce retard pour rester collée au pousseur.
   */
  remoteDelayMs?: number;
  playerTexture?: PlayerTextureFn;
  /** Teinte des joueurs 2 à 4 (anciennes images identiques) ; false avec des avatars, déjà distincts. */
  tintPlayers?: boolean;
  /** Instant de départ (même horloge que update), pour le minuteur de repos. */
  now?: number;
}

export class BoardView {
  private readonly theme: Theme;
  private readonly cells: CellImage[] = [];
  private readonly boxes: BoxSprite[] = [];
  private readonly players: PlayerSprite[] = [];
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
  private readonly effects = new Set<Phaser.GameObjects.GameObject>();
  private current: BoardLayout = { tile: 64, x: 0, y: 0, framePad: 58 };
  private readonly localPlayer: number;
  /** Taille des persos choisie dans « Mon personnage » (lue à la création du plateau). */
  private readonly playerScale = avatarScale();
  private readonly deferStepBack: boolean;
  private readonly remoteDelayMs: number;
  private readonly timers = new Set<Phaser.Time.TimerEvent>();
  /** Textures dont la partie visible n'a pas pu être mesurée (on ne réessaie pas). */
  private readonly untrimmable = new Set<string>();
  private readonly playerTexture: PlayerTextureFn;
  private lastNow = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly level: LevelDef,
    state: GameState,
    options: BoardViewOptions = {},
  ) {
    this.theme = themeFor(level.world);
    this.localPlayer = options.localPlayer ?? 0;
    this.deferStepBack = options.deferStepBack ?? false;
    this.remoteDelayMs = options.remoteDelayMs ?? 0;
    this.playerTexture = options.playerTexture ?? defaultPlayerTexture;
    this.lastNow = options.now ?? performance.now();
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
        if (t === 'wall') this.addCell(this.theme.walls[wallVariant(level, cx, cy)], cx, cy, this.depthAt(cy + 1));
        else if (t === 'goal') this.addCell(SPRITES.goal, cx, cy, DEPTH.goal);
      }
    }

    for (const b of state.boxes) {
      const img = add.image(0, 0, SPRITES.box).setOrigin(0.5);
      this.boxes.push({ img, track: new Track(b.x, b.y), bounceAt: null });
    }
    for (const p of state.players) {
      const img = add.image(0, 0, this.playerTexture(p.id, p.facing, 'stand')).setOrigin(0.5, 1);
      if (p.id > 0 && (options.tintPlayers ?? true)) img.setTint(PLAYER_TINTS[p.id] ?? 0xffffff);
      this.players.push({
        img,
        track: new Track(p.x, p.y),
        external: null,
        facing: p.facing,
        alive: p.alive,
        pushing: false,
        lastX: p.x,
        lastY: p.y,
        travel: 0,
        lastMovedAt: this.lastNow,
        turnAt: -Infinity,
        shakeAt: -Infinity,
        lastBlockedAt: -Infinity,
      });
    }
    this.sync(state, false);
  }

  private addCell(texture: string, cx: number, cy: number, depth: number): void {
    const img = this.scene.add.image(0, 0, texture).setOrigin(0).setDepth(depth);
    this.cells.push({ img, cx, cy });
  }

  /** Profondeur d'un objet dont le bas est à la ligne `bottom` (en cases, fractionnaire). */
  private depthAt(bottom: number): number {
    const k = Math.min(1, Math.max(0, bottom / (this.level.height + 1)));
    return DEPTH.objectsMin + k * (DEPTH.objectsMax - DEPTH.objectsMin - 1);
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
    this.update(this.lastNow);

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

  /** Recale les pseudos sur les joueurs (appelé par update à chaque image). */
  updateLabels(): void {
    const { tile } = this.current;
    const size = Math.round(Math.max(11, Math.min(18, tile * 0.3)));
    this.labels.forEach((t, i) => {
      const m = this.players[i];
      if (!m) return;
      if (t.style.fontSize !== `${size}px`) t.setFontSize(size);
      t.setPosition(m.img.x, m.img.y - tile * PLAYER_HEIGHT * this.playerScale + 2).setAlpha(m.img.alpha);
    });
  }

  /**
   * Positions des joueurs suivis de l'extérieur (joueurs distants interpolés, en cases) :
   * elles remplacent leur glisse jusqu'à l'appel suivant. Les autres reprennent leur suivi.
   */
  setExternalPositions(views: readonly { id: number; x: number; y: number }[]): void {
    for (const m of this.players) m.external = null;
    for (const v of views) {
      const m = this.players[v.id];
      if (m) m.external = { x: v.x, y: v.y };
    }
  }

  /**
   * Suit l'état du jeu : nouvelles cases visées (glisse si `animate`), directions, poses et
   * effets. `now` : horloge en ms, la même que celle passée à update.
   */
  sync(state: GameState, animate: boolean, events: readonly GameEvent[] = [], now: number = this.lastNow): void {
    this.lastNow = Math.max(this.lastNow, now);
    // Poussées des joueurs distants : affichées avec leur retard d'interpolation.
    const remoteBoxes = new Set<number>();
    let localPushedByRemote = false;
    if (this.remoteDelayMs > 0) {
      for (const e of events) {
        if (e.type === 'pushedBox' && e.player !== this.localPlayer) remoteBoxes.add(e.box);
        if (e.type === 'pushedPlayer' && e.player !== this.localPlayer && e.target === this.localPlayer) {
          localPushedByRemote = true;
        }
      }
    }
    state.boxes.forEach((b, i) => {
      const m = this.boxes[i]!;
      const onGoal = isBoxOnGoal(this.level, b);
      m.img.setTexture(onGoal ? SPRITES.boxOnTarget : SPRITES.box);
      const { cellX, cellY } = m.track;
      if (!animate) {
        m.track.place(b.x, b.y);
        m.bounceAt = null;
        return;
      }
      if (cellX === b.x && cellY === b.y) return;
      const duration = moveDurationMs('push');
      const delayMs = remoteBoxes.has(i) ? this.remoteDelayMs : 0;
      m.track.moveTo(b.x, b.y, duration, now, { delayMs });
      // Effets au départ de la glisse (synchronisés avec l'affichage, prédiction comprise).
      const dx = Math.sign(b.x - cellX);
      const dy = Math.sign(b.y - cellY);
      if (Math.abs(b.x - cellX) + Math.abs(b.y - cellY) === 1) {
        this.later(delayMs, () => this.dust(cellX, cellY, dx, dy));
        if (onGoal) {
          m.bounceAt = now + delayMs + duration;
          this.glow(b.x, b.y, delayMs + duration);
        }
      }
    });

    state.players.forEach((p, i) => {
      const m = this.players[i]!;
      const sameCell = m.track.cellX === p.x && m.track.cellY === p.y;
      if (animate && sameCell && p.facing !== m.facing) m.turnAt = now; // tourné sur place
      m.facing = p.facing;
      m.alive = p.alive;
      m.pushing = p.lastMove === 'push';
      if (!animate) {
        if (!sameCell) m.lastMovedAt = now;
        m.track.place(p.x, p.y);
        return;
      }
      if (sameCell) {
        m.track.moveTo(p.x, p.y, 0, now); // annule un recul différé démenti
        return;
      }
      const local = i === this.localPlayer;
      m.track.moveTo(p.x, p.y, moveDurationMs(p.lastMove ?? 'walk'), now, {
        deferStepBack: this.deferStepBack && local,
        delayMs: local && localPushedByRemote ? this.remoteDelayMs : 0,
      });
    });

    for (const e of events) {
      if (e.type === 'turned') {
        // Joueur local prédit : son pivot a déjà été vu dans l'état prédit, l'événement du serveur arrive après.
        if (this.deferStepBack && e.player === this.localPlayer) continue;
        const m = this.players[e.player];
        // Déjà vu dans l'état (même tick) : pas de second pivot.
        if (m && now - m.turnAt >= TURN_PIVOT_MS) m.turnAt = now;
      } else if (e.type === 'blocked' && e.player === this.localPlayer) {
        const m = this.players[e.player];
        if (!m) continue;
        if (now - m.lastBlockedAt > BLOCKED_GAP_MS) m.shakeAt = now;
        m.lastBlockedAt = now;
      }
    }
  }

  /** Place les sprites pour l'instant `now` (à appeler à chaque image). */
  update(now: number): void {
    this.lastNow = Math.max(this.lastNow, now);
    const { tile } = this.current;

    for (const m of this.boxes) {
      m.track.update(now);
      const p = m.track.position(now);
      const s = m.bounceAt === null ? 1 : boxBounce(now - m.bounceAt);
      if (m.bounceAt !== null && now - m.bounceAt >= BOX_BOUNCE_MS) m.bounceAt = null;
      const size = (tile - BOX_MARGIN) * s;
      m.img
        .setPosition(this.px(p.x + 0.5), this.py(p.y + 0.5))
        .setDisplaySize(size, size)
        .setDepth(this.depthAt(p.y + 1));
    }

    this.players.forEach((m, i) => {
      m.track.update(now);
      const p = m.external ?? m.track.position(now);
      const step = Math.max(Math.abs(p.x - m.lastX), Math.abs(p.y - m.lastY));
      m.lastX = p.x;
      m.lastY = p.y;
      if (step > 1e-4) {
        m.travel += step;
        m.lastMovedAt = now;
      }
      const moving = now - m.lastMovedAt < MOVING_GRACE_MS;
      // À l'arrêt, le rebond repart d'un pas entier (pas de saut au prochain départ).
      if (!moving) m.travel = Math.round(m.travel);

      let sx = 1;
      let sy = 1;
      let lift = 0;
      let angle = 0;
      let lean = 0;
      let blink = false;
      if (moving) {
        const bob = stepBob(m.travel % 1);
        const side = Math.floor(m.travel) % 2 === 0 ? 1 : -1;
        lift = bob.lift * 0.07;
        sy = 1 + 0.05 * bob.stretch;
        sx = 1 - 0.03 * bob.stretch;
        angle = 0.05 * bob.lift * side;
      } else {
        const idle = idlePose(now - m.lastMovedAt, now, i);
        sy = idle.breath * (idle.blink ? 0.985 : 1);
        blink = idle.blink;
        angle = idle.fidget;
      }
      const pushPose = m.pushing && now - m.lastMovedAt < PUSH_POSE_HOLD_MS;
      if (pushPose) {
        // Pose « pousse » : penché vers la caisse.
        const [dx] = DELTA[m.facing];
        if (dx !== 0) angle = 0.16 * dx;
        else {
          sy *= 0.93;
          lean = DELTA[m.facing][1] * 0.06;
        }
        lift = 0;
      }
      sx *= turnPivot(now - m.turnAt);

      const shake = i === this.localPlayer ? shakeOffset(now - m.shakeAt) : 0;
      const key = this.playerTexture(i, m.facing, playerPose({ pushing: pushPose, moving, travel: m.travel, blink }));
      const frame = this.visibleFrame(key);
      const fit = fitInBox(frame.w, frame.h, tile * PLAYER_WIDTH * this.playerScale, tile * PLAYER_HEIGHT * this.playerScale);
      m.img
        .setTexture(key, frame.name)
        .setDisplaySize(fit.w * sx, fit.h * sy)
        .setPosition(this.px(p.x + 0.5) + shake, this.py(p.y + 1 + lean - lift))
        .setRotation(angle)
        .setAlpha(m.alive ? 1 : 0.35)
        // Légèrement devant une caisse ou un mur de la même ligne.
        .setDepth(this.depthAt(p.y + 1) + 0.01);
    });
    this.updateLabels();
  }

  /**
   * Cadre limité à la partie visible d'une texture (les images actuelles ont de larges marges
   * transparentes), créé à la première demande. Texture illisible : cadre d'origine.
   */
  private visibleFrame(key: string): { name: string | undefined; w: number; h: number } {
    const tex = this.scene.textures.get(key);
    let frame = tex.has(TRIM_FRAME) ? tex.get(TRIM_FRAME) : null;
    if (!frame && !this.untrimmable.has(key)) {
      try {
        const src = tex.getSourceImage() as CanvasImageSource & { width: number; height: number };
        const canvas = document.createElement('canvas');
        canvas.width = src.width;
        canvas.height = src.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(src, 0, 0);
          const b = alphaBounds(ctx.getImageData(0, 0, src.width, src.height).data, src.width, src.height);
          frame = tex.add(TRIM_FRAME, 0, b.x, b.y, b.w, b.h);
        }
      } catch {
        frame = null;
      }
      if (!frame) this.untrimmable.add(key);
    }
    if (!frame) {
      const base = tex.get();
      return { name: undefined, w: base.width, h: base.height };
    }
    return { name: TRIM_FRAME, w: frame.width, h: frame.height };
  }

  /** 3 à 5 petites particules de poussière derrière une caisse qui part de (cx, cy) vers (dx, dy). */
  private dust(cx: number, cy: number, dx: number, dy: number): void {
    const { tile } = this.current;
    const count = 3 + Math.floor(Math.random() * 3);
    // Bord arrière de la caisse, près du sol.
    const bx = this.px(cx + 0.5 - dx * 0.45);
    const by = this.py(cy + 0.85 - (dy < 0 ? 0 : dy * 0.4));
    const depth = this.depthAt(cy + 1) - 0.02;
    for (let k = 0; k < count; k++) {
      const r = tile * (0.04 + Math.random() * 0.04);
      const spread = (Math.random() - 0.5) * tile * 0.5;
      const ox = dx === 0 ? spread : 0;
      const oy = dy === 0 ? spread * 0.3 : 0;
      const puff = this.scene.add.circle(bx + ox, by + oy, r, 0xe8dcc0, 0.75).setDepth(depth);
      this.track(puff);
      this.scene.tweens.add({
        targets: puff,
        x: bx + ox - dx * tile * (0.15 + Math.random() * 0.15),
        y: by + oy - dy * tile * 0.15 - tile * (0.05 + Math.random() * 0.1),
        scale: 1.8,
        alpha: 0,
        duration: 320 + Math.random() * 160,
        ease: 'Quad.easeOut',
        onComplete: () => this.untrack(puff),
      });
    }
  }

  /** Éclat doux sur l'objectif atteint, à l'arrivée de la caisse. */
  private glow(cx: number, cy: number, delayMs: number): void {
    const { tile } = this.current;
    const halo = this.scene.add
      .circle(this.px(cx + 0.5), this.py(cy + 0.5), tile * 0.55, 0xfff2b0, 0)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setScale(0.6)
      .setDepth(this.depthAt(cy + 1) + 0.005);
    this.track(halo);
    this.scene.tweens.chain({
      targets: halo,
      tweens: [
        { alpha: 0.55, scale: 1, duration: 120, delay: delayMs, ease: 'Quad.easeOut' },
        { alpha: 0, scale: 1.35, duration: 380, ease: 'Quad.easeIn' },
      ],
      onComplete: () => this.untrack(halo),
    });
  }

  /** Lance `fn` après `delayMs` (tout de suite si 0) ; annulé si le plateau est détruit. */
  private later(delayMs: number, fn: () => void): void {
    if (delayMs <= 0) return fn();
    const timer = this.scene.time.delayedCall(delayMs, () => {
      this.timers.delete(timer);
      fn();
    });
    this.timers.add(timer);
  }

  private track(o: Phaser.GameObjects.GameObject): void {
    this.effects.add(o);
  }

  private untrack(o: Phaser.GameObjects.GameObject): void {
    this.effects.delete(o);
    o.destroy();
  }

  private px(cx: number): number {
    return this.current.x + cx * this.current.tile;
  }

  private py(cy: number): number {
    return this.current.y + cy * this.current.tile;
  }

  destroy(): void {
    for (const t of this.timers) t.remove();
    this.timers.clear();
    for (const t of this.labels) t.destroy();
    this.labels = [];
    for (const o of this.effects) {
      this.scene.tweens.killTweensOf(o);
      o.destroy();
    }
    this.effects.clear();
    for (const c of this.cells) c.img.destroy();
    for (const m of [...this.boxes, ...this.players]) m.img.destroy();
    this.frameBacking.destroy();
    if (this.frameParts) {
      const f = this.frameParts;
      for (const o of [f.top, f.bottom, f.left, f.right, ...f.corners]) o.destroy();
    }
  }
}
