// Dessin du plateau : décor (cadre, sol, murs, objectifs, terrains spéciaux, dessinés par
// decor/paint.ts), images animées des cases (trappes, piques, portes, lave, tapis, tourelles),
// objets, caisses et joueurs.
// Les objets sont créés une fois ; layout() fixe la taille des cases, sync() suit l'état du
// jeu (cases visées, poses, effets) et update(now), à chaque image, place les sprites : glisse
// continue d'une case à l'autre (motion.ts), rebond de marche, pose « pousse », repos, mort et
// fantômes.

import * as Phaser from 'phaser';
import { doorsOpen, isBoxOnGoal, turretShots } from '@sokoban/core';
import type {
  DeathCause,
  Dir,
  GameEvent,
  GameState,
  ItemState,
  LevelDef,
  OrthoDir,
  PowerId,
  Terrain,
} from '@sokoban/core';
import type { BoardLayout } from '../layout';
import { SPRITES } from '../themes';
import { decorSize, paintDecor } from './decor/paint';
import {
  CONVEYOR_FRAMES,
  LAVA_FRAMES,
  OVERLAY_FRAMES,
  OVERLAY_H,
  overlayOrigin,
  overlaySheetSize,
  paintOverlaySheet,
} from './decor/overlays';
import { hash2 } from './decor/autotile';
import { BOX_COLOR_HEX, ICONS_KEY, type IconName } from './icons';
import { ensureIconTexture } from './iconTexture';
import {
  attachedBoxAt,
  BOX_BOUNCE_MS,
  boxBounce,
  forcedMoveMs,
  idlePose,
  moveDurationMs,
  shakeOffset,
  stepBob,
  Track,
  turnPivot,
  TURN_PIVOT_MS,
  type PushAttach,
} from './motion';
import { animatedCells, cellsKey, conveyorFrame, forcedMovers, itemHidden, overlayAt, type Overlay } from './terrainLook';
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
 * pas A ou B) : point d'entrée des avatars. Le rendu l'appelle à chaque image.
 * Les anciennes images n'ont qu'une pose par direction.
 */
export type PlayerTextureFn = (player: number, facing: Dir, pose: AvatarPose) => string;
export const defaultPlayerTexture: PlayerTextureFn = (_player, facing) => FACING_SPRITE[facing];

/**
 * Profondeurs. Caisses, murs et joueurs sont triés par le bas de leur sprite (un objet plus bas
 * passe devant), entre OBJECTS_MIN et OBJECTS_MAX, sous la barre du haut (50). Les images
 * posées au sol (trappes, lave, tapis…) sont juste au-dessus du décor ; les fantômes flottent
 * au-dessus des objets.
 */
const DEPTH = { decor: 1, floor: 2, objectsMin: 10, objectsMax: 40, ghost: 41, label: 45 } as const;
/** Plus grand côté du canvas du décor (limite de texture des téléphones) ; au-delà, il est agrandi. */
const MAX_DECOR_PX = 4096;
/** Numéro des textures de décor (une par plateau). */
let decorSerial = 0;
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
/** Animation de mort, puis apparition du fantôme. */
const DEATH_MS = 650;
const GHOST_FADE_MS = 400;
const GHOST_ALPHA = 0.45;
const GONE_ALPHA = 0.18;
const GHOST_TINT = 0xd6ecff;
/** Caisse qui s'enfonce (lave, trappe, trou). */
const SINK_MS = 420;
/** Glisse du téléporteur (plusieurs cases). */
const TELEPORT_MS = 260;
/** Une image de lave dure LAVA_STEP_MS. */
const LAVA_STEP_MS = 260;
/** Taille d'un objet ramassable, en cases. */
const ITEM_SIZE = 0.55;
/** Une caisse reste collée à son pousseur au plus ce temps après la fin prévue de sa glisse. */
const PUSH_ATTACH_SLACK_MS = 1500;

/** Couleur de l'effet de chaque pouvoir. */
const POWER_COLOR: Record<PowerId, number> = { aimant: 0xff6b6b, double: 0xffd43b, teleport: 0xb197fc };

/** `#rrggbb` → nombre (teintes Phaser). */
function hexColor(hex: string): number {
  return parseInt(hex.slice(1, 7), 16);
}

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

/** Rotation des chevrons d'un tapis (l'image va vers la droite). */
const CONVEYOR_ANGLE: Partial<Record<Terrain, number>> = {
  conveyorRight: 0,
  conveyorDown: Math.PI / 2,
  conveyorLeft: Math.PI,
  conveyorUp: -Math.PI / 2,
};

interface BoxSprite {
  img: Phaser.GameObjects.Image;
  /** Emblème des caisses de couleur. */
  gem: Phaser.GameObjects.Image | null;
  track: Track;
  /** Arrivée sur un objectif : début du rebond (ms), ou null. */
  bounceAt: number | null;
  /** Encore dans le jeu (une caisse engloutie quitte l'état). */
  present: boolean;
  /** Engloutie : début de l'enfoncement (ms) et cause. */
  sinkAt: number | null;
  sinkCause: 'lava' | 'trap' | 'hole' | null;
  /**
   * Poussée en cours : la caisse suit son pousseur affiché (pushedAlong) de `from` à sa case,
   * jusqu'à l'arrivée ou `until` ; sa propre glisse ne sert qu'ensuite (ou sans pousseur).
   */
  push: (PushAttach & { player: number }) | null;
}

interface PlayerSprite {
  img: Phaser.GameObjects.Image;
  track: Track;
  /** Position imposée de l'extérieur (joueurs distants interpolés), en cases. */
  external: { x: number; y: number } | null;
  facing: Dir;
  alive: boolean;
  gone: boolean;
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
  /** Déplacé de force (glace, tapis) jusqu'à cet instant : pas de pas de marche. */
  forcedUntil: number;
  /** Mort : début de l'animation (ms) et cause ; -Infinity : déjà fantôme. */
  deathAt: number;
  deathCause: DeathCause | null;
  /** Teinte de base (joueurs 2 à 4 avec les anciennes images). */
  tint: number;
}

interface ItemSprite {
  item: ItemState;
  img: Phaser.GameObjects.Image;
  shadow: Phaser.GameObjects.Ellipse;
  halo: Phaser.GameObjects.Arc | null;
  /** Encore à ramasser. */
  present: boolean;
}

interface OverlaySprite {
  img: Phaser.GameObjects.Image;
  x: number;
  y: number;
  /** Décalage de l'animation de la lave (cases voisines désynchronisées). */
  phase: number;
  /** Image de la case pour le dernier état (calculée à chaque sync, pas à chaque image). */
  look: Overlay | null;
  /** Dernière image posée, et la mise en page pour laquelle position et taille sont à jour. */
  frame: string;
  placedFor: number;
}

/** Noms des images animées, calculés une fois (pas de chaîne construite à chaque image). */
const LAVA_NAMES = Array.from({ length: LAVA_FRAMES }, (_, i) => `lava${i}`);
const CONVEYOR_NAMES = Array.from({ length: CONVEYOR_FRAMES }, (_, i) => `conveyor${i}`);
/** Rayon et taille de création des halos et ombres des objets (agrandis par setScale). */
const HALO_RADIUS = 10;
const SHADOW_W = 10;
const SHADOW_H = 4;

/**
 * Change la profondeur seulement si elle change : chaque setDepth demande un nouveau tri de toute
 * la liste d'affichage, et le plateau en faisait un à chaque image.
 */
function setDepthIfChanged(o: { depth: number; setDepth(d: number): unknown }, depth: number): void {
  if (o.depth !== depth) o.setDepth(depth);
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
  /** Décor (cadre, sol, objectifs, terrains, murs) dessiné par le code dans une seule texture. */
  private readonly decorKey = `decor-${++decorSerial}`;
  private readonly overlayKey = `overlays-${decorSerial}`;
  private decorTexture: Phaser.Textures.CanvasTexture | null = null;
  private overlayTexture: Phaser.Textures.CanvasTexture | null = null;
  private decor: Phaser.GameObjects.Image | null = null;
  /** Taille de case et de cadre du dernier dessin du décor, et cases changées dessinées. */
  private decorFor = '';
  private overlayFor = '';
  private readonly boxes: BoxSprite[] = [];
  private readonly players: PlayerSprite[] = [];
  private readonly items: ItemSprite[] = [];
  private readonly overlays: OverlaySprite[] = [];
  /** Pseudos au-dessus des joueurs (parties en ligne seulement). */
  private labels: Phaser.GameObjects.Text[] = [];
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
  /** Dernier état suivi (cases animées) et ses cases changées telles que dessinées. */
  private state: GameState;
  private drawnCells: Readonly<Record<number, Terrain>> = {};
  private doors = false;
  /** Change à chaque layout() : les images fixes (cases animées) se replacent une fois. */
  private layoutVersion = 0;
  /** Cadre « partie visible » de chaque texture de joueur déjà mesurée. */
  private readonly frames = new Map<string, { name: string | undefined; w: number; h: number }>();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly level: LevelDef,
    state: GameState,
    options: BoardViewOptions = {},
  ) {
    this.localPlayer = options.localPlayer ?? 0;
    this.deferStepBack = options.deferStepBack ?? false;
    this.remoteDelayMs = options.remoteDelayMs ?? 0;
    this.playerTexture = options.playerTexture ?? defaultPlayerTexture;
    this.lastNow = options.now ?? performance.now();
    this.state = state;
    this.drawnCells = state.cells;
    const add = scene.add;
    ensureIconTexture(scene.textures);

    for (const i of animatedCells(level)) {
      const x = i % level.width;
      const y = (i - x) / level.width;
      const img = add.image(0, 0, '__DEFAULT').setOrigin(0.5, (OVERLAY_H - 0.5) / OVERLAY_H).setVisible(false);
      const angle = CONVEYOR_ANGLE[level.terrain[i]!];
      if (angle !== undefined) img.setRotation(angle);
      this.overlays.push({ img, x, y, phase: Math.floor(hash2(x, y, 7) * LAVA_FRAMES), look: null, frame: '', placedFor: -1 });
    }
    level.items.forEach((def, id) => {
      const item: ItemState = { ...def, id };
      const icon: IconName = def.kind === 'charge' ? (def.power ?? 'aimant') : def.kind;
      const shadow = add.ellipse(0, 0, SHADOW_W, SHADOW_H, 0x000000, 0.22);
      const halo =
        def.kind === 'charge'
          ? add.circle(0, 0, HALO_RADIUS, POWER_COLOR[def.power ?? 'aimant'], 0.28)
          : null;
      const img = add.image(0, 0, ICONS_KEY, icon).setOrigin(0.5);
      this.items.push({ item, img, shadow, halo, present: true });
    });
    for (const b of state.boxes) {
      const img = add.image(0, 0, SPRITES.box).setOrigin(0.5);
      let gem: Phaser.GameObjects.Image | null = null;
      if (b.color) {
        img.setTint(hexColor(BOX_COLOR_HEX[b.color].light));
        gem = add.image(0, 0, ICONS_KEY, `gem-${b.color}`).setOrigin(0.5);
      }
      this.boxes.push({ img, gem, track: new Track(b.x, b.y), bounceAt: null, present: true, sinkAt: null, sinkCause: null, push: null });
    }
    for (const p of state.players) {
      const img = add.image(0, 0, this.playerTexture(p.id, p.facing, 'stand')).setOrigin(0.5, 1);
      const tint = p.id > 0 && (options.tintPlayers ?? true) ? (PLAYER_TINTS[p.id] ?? 0xffffff) : 0xffffff;
      this.players.push({
        img,
        track: new Track(p.x, p.y),
        external: null,
        facing: p.facing,
        alive: p.alive,
        gone: !!p.gone,
        pushing: false,
        lastX: p.x,
        lastY: p.y,
        travel: 0,
        lastMovedAt: this.lastNow,
        turnAt: -Infinity,
        shakeAt: -Infinity,
        lastBlockedAt: -Infinity,
        forcedUntil: -Infinity,
        deathAt: -Infinity,
        deathCause: null,
        tint,
      });
    }
    this.sync(state, false);
  }

  /** Profondeur d'un objet dont le bas est à la ligne `bottom` (en cases, fractionnaire). */
  private depthAt(bottom: number): number {
    const k = Math.min(1, Math.max(0, bottom / (this.level.height + 1)));
    return DEPTH.objectsMin + k * (DEPTH.objectsMax - DEPTH.objectsMin - 1);
  }

  get layoutInfo(): BoardLayout {
    return this.current;
  }

  /**
   * Centre de la case où le joueur est affiché (glisse comprise, sans rebond ni tremblement), en
   * pixels : ce que la caméra suit. null : pas de tel joueur.
   */
  focusPoint(player: number): { x: number; y: number } | null {
    const m = this.players[player];
    return m ? { x: this.px(m.lastX + 0.5), y: this.py(m.lastY + 0.5) } : null;
  }

  /** Repositionne tout pour une nouvelle taille de case (sans recréer les objets). */
  layout(l: BoardLayout): void {
    this.current = l;
    this.layoutVersion++;
    this.layoutDecor();
    this.update(this.lastNow);
  }

  /**
   * Décor et planche des images animées à la taille des cases : redessinés seulement quand la
   * case, le cadre ou les cases changées changent, à la résolution d'affichage pour rester nets.
   */
  private layoutDecor(): void {
    const { tile, x, y, framePad: pad } = this.current;
    const full = decorSize(this.level, tile, pad);
    const k = Math.min(1, MAX_DECOR_PX / Math.max(full.w, full.h, 1));
    const cell = tile * k;
    const framePad = pad * k;
    const size = decorSize(this.level, cell, framePad);
    const signature = `${cell}:${framePad}:${cellsKey(this.drawnCells)}`;
    if (signature !== this.decorFor) {
      this.decorFor = signature;
      if (!this.decorTexture) this.decorTexture = this.scene.textures.createCanvas(this.decorKey, size.w, size.h);
      else this.decorTexture.setSize(size.w, size.h);
      const tex = this.decorTexture;
      if (!tex) return;
      paintDecor(tex.context, this.level, cell, framePad, this.drawnCells);
      tex.refresh();
      if (!this.decor) this.decor = this.scene.add.image(0, 0, this.decorKey).setOrigin(0).setDepth(DEPTH.decor);
      else this.decor.setTexture(this.decorKey);
    }
    this.decor?.setPosition(x - pad, y - pad).setDisplaySize(size.w / k, size.h / k);
    this.layoutOverlaySheet(cell);
  }

  /** Planche des images animées (une case = `cell` px), si le niveau en a besoin. */
  private layoutOverlaySheet(cell: number): void {
    if (this.overlays.length === 0) return;
    const c = Math.max(4, Math.round(cell));
    if (`${c}` === this.overlayFor) return;
    this.overlayFor = `${c}`;
    const size = overlaySheetSize(c);
    if (!this.overlayTexture) this.overlayTexture = this.scene.textures.createCanvas(this.overlayKey, size.w, size.h);
    else this.overlayTexture.setSize(size.w, size.h);
    const tex = this.overlayTexture;
    if (!tex) return;
    paintOverlaySheet(tex.context, c);
    OVERLAY_FRAMES.forEach((name, i) => {
      if (tex.has(name)) tex.remove(name);
      const o = overlayOrigin(i, c);
      tex.add(name, 0, o.x, o.y, c, Math.round(OVERLAY_H * c));
    });
    tex.refresh();
    for (const o of this.overlays) {
      o.img.setTexture(this.overlayKey, OVERLAY_FRAMES[0]);
      o.frame = '';
    }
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
      t.setPosition(m.img.x, m.img.y - tile * PLAYER_HEIGHT * this.playerScale + 2).setAlpha(Math.max(0.35, m.img.alpha));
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
    this.state = state;
    this.doors = doorsOpen(this.level, state);
    for (const o of this.overlays) o.look = overlayAt(this.level, state, o.x, o.y, this.doors);
    // Poussées et pouvoirs des joueurs distants : affichés avec leur retard d'interpolation.
    const remoteBoxes = new Set<number>();
    let localPushedByRemote = false;
    let remotePower = false;
    let localPower = false;
    const powers = new Map<number, PowerId>();
    for (const e of events) {
      if (e.type === 'powerUsed') {
        powers.set(e.player, e.power);
        if (e.player === this.localPlayer) localPower = true;
        else remotePower = true;
      }
      if (this.remoteDelayMs <= 0) continue;
      if (e.type === 'pushedBox' && e.player !== this.localPlayer) remoteBoxes.add(e.box);
      if (e.type === 'pushedPlayer' && e.player !== this.localPlayer && e.target === this.localPlayer) {
        localPushedByRemote = true;
      }
    }
    // Un pouvoir n'indique pas ses caisses : celles d'un joueur distant partent avec son retard.
    const powerBoxDelay = this.remoteDelayMs > 0 && remotePower && !localPower ? this.remoteDelayMs : 0;
    const teleport = [...powers.values()].includes('teleport');
    const forced = forcedMovers(events);
    const sunk = new Map<number, Extract<GameEvent, { type: 'boxSunk' }>>();
    for (const e of events) if (e.type === 'boxSunk') sunk.set(e.box, e);

    const present = new Set<number>();
    state.boxes.forEach((b) => {
      present.add(b.id);
      const m = this.boxes[b.id]!; // par id : une caisse engloutie quitte state.boxes
      if (!m.present || m.sinkAt !== null) {
        // Revenue (recommencer, retour arrière) : visible et entière.
        m.present = true;
        m.sinkAt = null;
        m.sinkCause = null;
        m.img.setVisible(true).setAlpha(1).clearTint();
        const color = this.level.boxes[b.id]?.color;
        if (color) m.img.setTint(hexColor(BOX_COLOR_HEX[color].light));
        m.gem?.setVisible(true).setAlpha(1);
      }
      const onGoal = isBoxOnGoal(this.level, b);
      m.img.setTexture(onGoal ? SPRITES.boxOnTarget : SPRITES.box);
      const { cellX, cellY } = m.track;
      if (!animate) {
        m.track.place(b.x, b.y);
        m.bounceAt = null;
        m.push = null;
        return;
      }
      if (cellX === b.x && cellY === b.y) return;
      const cause = forced.boxes.get(b.id);
      const far = teleport && Math.max(Math.abs(b.x - cellX), Math.abs(b.y - cellY)) > 1;
      const duration = cause ? forcedMoveMs(cause) : far ? TELEPORT_MS : moveDurationMs('push');
      const delayMs = remoteBoxes.has(b.id) ? this.remoteDelayMs : cause ? 0 : powerBoxDelay;
      const shown = this.boxPosition(m, now);
      // Collée à son pousseur jusqu'ici : la glisse suivante part de ce qui était montré.
      if (m.push) m.track.startFrom(shown.x, shown.y, now);
      const pusher = cause || far ? -1 : this.pusherOf(state, cellX, cellY, b.x, b.y);
      m.push =
        pusher < 0
          ? null
          : {
              player: pusher,
              dx: b.x - cellX,
              dy: b.y - cellY,
              fromX: shown.x,
              fromY: shown.y,
              until: now + delayMs + duration + PUSH_ATTACH_SLACK_MS,
            };
      m.track.moveTo(b.x, b.y, duration, now, { delayMs, far, extend: !!cause });
      // Effets au départ de la glisse (synchronisés avec l'affichage, prédiction comprise).
      const dx = Math.sign(b.x - cellX);
      const dy = Math.sign(b.y - cellY);
      if (Math.abs(b.x - cellX) + Math.abs(b.y - cellY) === 1) {
        if (!cause) this.later(delayMs, () => this.dust(cellX, cellY, dx, dy));
        if (onGoal) {
          m.bounceAt = now + delayMs + duration;
          this.glow(b.x, b.y, delayMs + duration);
        }
      }
    });
    // Caisses disparues : enfoncement dans la lave, la trappe ou le trou, sinon cachées.
    this.boxes.forEach((m, id) => {
      if (present.has(id) || !m.present) return;
      m.present = false;
      const e = sunk.get(id);
      if (animate && e) {
        const delayMs = remoteBoxes.has(id) ? this.remoteDelayMs : 0;
        const duration = forced.boxes.has(id) ? forcedMoveMs(forced.boxes.get(id)!) : moveDurationMs('push');
        m.push = null;
        m.track.moveTo(e.x, e.y, duration, now, { delayMs });
        m.sinkAt = now + delayMs + duration * 0.6;
        m.sinkCause = e.cause;
        // La case change dans le décor une fois la caisse enfoncée.
        this.later(delayMs + duration + SINK_MS, () => this.redrawCells());
      } else {
        m.sinkAt = null;
        m.img.setVisible(false);
        m.gem?.setVisible(false);
      }
    });
    // Fissures cassées, recommencer, retour arrière : le décor suit tout de suite (sinon après l'enfoncement).
    if (!animate || sunk.size === 0) this.redrawCells();

    state.players.forEach((p, i) => {
      const m = this.players[i]!;
      const sameCell = m.track.cellX === p.x && m.track.cellY === p.y;
      if (animate && sameCell && p.facing !== m.facing) m.turnAt = now; // tourné sur place
      m.facing = p.facing;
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
      const cause = forced.players.get(i);
      const power = powers.get(i);
      const far = power === 'teleport';
      let duration = moveDurationMs(p.lastMove ?? 'walk');
      if (cause) {
        duration = forcedMoveMs(cause);
        m.forcedUntil = now + duration + 60;
      } else if (far) duration = TELEPORT_MS;
      if (power) this.powerEffect(power, m.track.cellX, m.track.cellY, p, local ? 0 : this.remoteDelayMs);
      m.track.moveTo(p.x, p.y, duration, now, {
        deferStepBack: this.deferStepBack && local && !cause && !power,
        delayMs: local && localPushedByRemote ? this.remoteDelayMs : 0,
        far,
        extend: !!cause,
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
      } else if (e.type === 'died') {
        const m = this.players[e.player];
        if (!m) continue;
        m.alive = false;
        m.deathAt = now;
        m.deathCause = e.cause;
        const p = state.players[e.player]!;
        this.deathBurst(p.x, p.y, e.cause);
      } else if (e.type === 'revived') {
        const m = this.players[e.player];
        if (!m) continue;
        m.alive = true;
        m.deathAt = -Infinity;
        m.deathCause = null;
        const p = state.players[e.player]!;
        this.sparkle(p.x, p.y, 0xff8787, 0);
      } else if (e.type === 'itemTaken') {
        const s = this.items[e.item];
        if (s) this.takeItem(s, e.player === this.localPlayer || this.remoteDelayMs === 0 ? 0 : this.remoteDelayMs);
      } else if (e.type === 'shot') {
        this.shotEffect(e.x, e.y, state);
      } else if (e.type === 'cracked') {
        this.crumble(e.x, e.y);
      }
    }
    // Joueurs : vie, départ (sans animation de mort s'ils n'ont pas d'événement).
    state.players.forEach((p, i) => {
      const m = this.players[i]!;
      m.gone = !!p.gone;
      if (m.alive !== p.alive) {
        m.alive = p.alive;
        m.deathAt = -Infinity;
        m.deathCause = null;
      }
    });
    this.syncItems(state);
  }

  /**
   * Joueur qui vient de pousser la caisse de (fromX, fromY) à (toX, toY) : il occupe maintenant
   * la case qu'elle a quittée et arrive de la case derrière. -1 : aucun (glace, pouvoir…).
   */
  private pusherOf(state: GameState, fromX: number, fromY: number, toX: number, toY: number): number {
    const dx = toX - fromX;
    const dy = toY - fromY;
    if (Math.abs(dx) + Math.abs(dy) !== 1) return -1;
    return state.players.findIndex((p, i) => {
      const t = this.players[i]?.track;
      return p.alive && p.x === fromX && p.y === fromY && !!t && t.cellX === fromX - dx && t.cellY === fromY - dy;
    });
  }

  /** Position affichée d'une caisse (en cases) : collée à son pousseur pendant une poussée. */
  private boxPosition(m: BoxSprite, now: number): { x: number; y: number } {
    const own = m.track.position(now);
    const a = m.push;
    const pusher = a ? this.players[a.player] : undefined;
    if (!a || !pusher) return own;
    const p = attachedBoxAt(a, own, pusher.external ?? pusher.track.position(now), m.track.cellX, m.track.cellY, now);
    if (p.done) {
      m.push = null;
      // Arrivée : la glisse propre de la caisse s'arrête là aussi (pas de retour en arrière).
      if (p.x === m.track.cellX && p.y === m.track.cellY) m.track.place(p.x, p.y);
    }
    return p;
  }

  /** Cases changées : le décor est redessiné avec celles du dernier état. */
  private redrawCells(): void {
    if (cellsKey(this.state.cells) === cellsKey(this.drawnCells)) return;
    this.drawnCells = this.state.cells;
    this.layoutDecor();
  }

  /**
   * Objets : présents tant qu'ils sont dans l'état. Un objet ramassé avec son événement s'envole
   * (takeItem) ; sans événement, il disparaît ; revenu (recommencer), il réapparaît.
   */
  private syncItems(state: GameState): void {
    const left = new Set(state.items.map((it) => it.id));
    for (const s of this.items) {
      const here = left.has(s.item.id);
      if (here && !s.present) {
        s.present = true;
        this.scene.tweens.killTweensOf(s.img);
        s.img.setVisible(true).setAlpha(1);
      } else if (!here && s.present) {
        s.present = false;
        s.img.setVisible(false);
      }
    }
  }

  /** Place les sprites pour l'instant `now` (à appeler à chaque image). */
  update(now: number): void {
    this.lastNow = Math.max(this.lastNow, now);
    const { tile } = this.current;

    this.updateOverlays(now);
    this.updateItems(now);

    for (const m of this.boxes) {
      m.track.update(now);
      const p = this.boxPosition(m, now);
      const s = m.bounceAt === null ? 1 : boxBounce(now - m.bounceAt);
      if (m.bounceAt !== null && now - m.bounceAt >= BOX_BOUNCE_MS) m.bounceAt = null;
      let size = (tile - BOX_MARGIN) * s;
      let sink = 0;
      let alpha = 1;
      if (m.sinkAt !== null && now >= m.sinkAt) {
        const k = Math.min(1, (now - m.sinkAt) / SINK_MS);
        size *= 1 - 0.55 * k;
        sink = 0.2 * k;
        alpha = 1 - k;
        m.img.setTint(m.sinkCause === 'lava' ? 0xff7a3d : 0x6b5a50);
        if (k >= 1) {
          m.sinkAt = null;
          m.img.setVisible(false);
          m.gem?.setVisible(false);
        }
      }
      const boxDepth = this.depthAt(p.y + 1);
      m.img.setPosition(this.px(p.x + 0.5), this.py(p.y + 0.5 + sink)).setDisplaySize(size, size).setAlpha(alpha);
      setDepthIfChanged(m.img, boxDepth);
      if (m.gem) {
        m.gem.setPosition(this.px(p.x + 0.5), this.py(p.y + 0.5 + sink)).setDisplaySize(size * 0.5, size * 0.5).setAlpha(alpha);
        setDepthIfChanged(m.gem, boxDepth + 0.001);
      }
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
      const forced = now < m.forcedUntil;
      // À l'arrêt, le rebond repart d'un pas entier (pas de saut au prochain départ).
      if (!moving) m.travel = Math.round(m.travel);

      let sx = 1;
      let sy = 1;
      let lift = 0;
      let angle = 0;
      let lean = 0;
      let blink = false;
      if (moving && !forced) {
        const bob = stepBob(m.travel % 1);
        const side = Math.floor(m.travel) % 2 === 0 ? 1 : -1;
        lift = bob.lift * 0.07;
        sy = 1 + 0.05 * bob.stretch;
        sx = 1 - 0.03 * bob.stretch;
        angle = 0.05 * bob.lift * side;
      } else if (!moving) {
        const idle = idlePose(now - m.lastMovedAt, now, i);
        sy = idle.breath * (idle.blink ? 0.985 : 1);
        blink = idle.blink;
        angle = idle.fidget;
      }
      const pushPose = m.pushing && !forced && now - m.lastMovedAt < PUSH_POSE_HOLD_MS;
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

      // Mort puis fantôme.
      let alpha = 1;
      let tint = m.tint;
      let fill = false;
      let shake = i === this.localPlayer ? shakeOffset(now - m.shakeAt) : 0;
      let depth = this.depthAt(p.y + 1) + 0.01;
      if (!m.alive) {
        const t = now - m.deathAt;
        if (t < DEATH_MS && m.deathCause) {
          const k = t / DEATH_MS;
          if (m.deathCause === 'spikes' || m.deathCause === 'shot') {
            fill = t < 110;
            tint = fill ? 0xffffff : 0xff8a8a;
            shake = Math.sin(t / 18) * 4 * (1 - k);
            sy *= 1 - 0.25 * k;
            alpha = 1 - 0.9 * k;
          } else {
            // Chute : le perso rapetisse en s'enfonçant.
            sx *= 1 - 0.7 * k;
            sy *= 1 - 0.7 * k;
            lean = 0.25 * k;
            angle = 0.6 * k * (i % 2 === 0 ? 1 : -1);
            tint = m.deathCause === 'lava' ? 0xff6a2a : 0x5a5a66;
            alpha = 1 - k;
          }
        } else {
          const g = Math.min(1, (t - DEATH_MS) / GHOST_FADE_MS);
          alpha = (m.gone ? GONE_ALPHA : GHOST_ALPHA) * (Number.isFinite(g) ? g : 1);
          tint = GHOST_TINT;
          lift = 0.1 + 0.05 * Math.sin(now / 450 + i * 1.7);
          angle = 0.04 * Math.sin(now / 700 + i);
          depth = DEPTH.ghost + i * 0.01;
        }
      }

      const key = this.playerTexture(i, m.facing, playerPose({ pushing: pushPose, moving: moving && !forced, travel: m.travel, blink }));
      const frame = this.visibleFrame(key);
      const fit = fitInBox(frame.w, frame.h, tile * PLAYER_WIDTH * this.playerScale, tile * PLAYER_HEIGHT * this.playerScale);
      // Texture changée seulement au changement de pose ou de direction (setTexture recalcule le cadre).
      if (m.img.texture.key !== key || (frame.name !== undefined && m.img.frame.name !== frame.name)) m.img.setTexture(key, frame.name);
      m.img
        .setDisplaySize(fit.w * sx, fit.h * sy)
        .setPosition(this.px(p.x + 0.5) + shake, this.py(p.y + 1 + lean - lift))
        .setRotation(angle)
        .setAlpha(alpha);
      setDepthIfChanged(m.img, depth);
      if (tint === 0xffffff && !fill) m.img.clearTint();
      else m.img.setTint(tint).setTintMode(fill ? Phaser.TintModes.FILL : Phaser.TintModes.MULTIPLY);
    });
    this.updateLabels();
  }

  /** Images des cases animées, selon le dernier état et l'heure (lave, tapis). */
  private updateOverlays(now: number): void {
    if (!this.overlayTexture) return;
    const { tile } = this.current;
    const lavaStep = Math.floor(now / LAVA_STEP_MS);
    const belt = CONVEYOR_NAMES[conveyorFrame(now, CONVEYOR_FRAMES)]!;
    for (const o of this.overlays) {
      const look = o.look;
      if (!look) {
        if (o.img.visible) o.img.setVisible(false);
        continue;
      }
      const frame = look === 'lava' ? LAVA_NAMES[(lavaStep + o.phase) % LAVA_FRAMES]! : look === 'conveyor' ? belt : look;
      if (frame !== o.frame) {
        o.img.setFrame(frame);
        o.frame = frame;
      }
      if (!o.img.visible) o.img.setVisible(true);
      if (o.placedFor !== this.layoutVersion) {
        o.placedFor = this.layoutVersion;
        o.img.setPosition(this.px(o.x + 0.5), this.py(o.y + 0.5)).setDisplaySize(tile, tile * OVERLAY_H);
      }
      const standing = look === 'doorClosed' || look === 'turret' || look === 'turretCharge' || look === 'spikesOut';
      setDepthIfChanged(o.img, standing ? this.depthAt(o.y + 1) - (look === 'spikesOut' ? 0.02 : 0.005) : DEPTH.floor);
    }
  }

  /** Objets : flottent doucement ; cachés sous une caisse. */
  private updateItems(now: number): void {
    const { tile } = this.current;
    for (const s of this.items) {
      const visible = s.present && !itemHidden(this.state, s.item);
      s.shadow.setVisible(visible);
      s.halo?.setVisible(visible);
      if (!s.present) continue;
      s.img.setVisible(visible);
      if (!visible) continue;
      const { x, y, id } = s.item;
      const bob = 0.06 * Math.sin(now / 380 + id * 1.3);
      const size = tile * ITEM_SIZE;
      const cx = this.px(x + 0.5);
      const cy = this.py(y + 0.45 - bob);
      const depth = this.depthAt(y + 1) - 0.01;
      // Échelle plutôt que setSize / setRadius, qui reconstruisent la forme (allocations) à chaque image.
      s.shadow.setPosition(cx, this.py(y + 0.82)).setScale((size * (0.75 - bob)) / SHADOW_W, (size * 0.22) / SHADOW_H);
      setDepthIfChanged(s.shadow, depth - 0.001);
      if (s.halo) {
        s.halo.setPosition(cx, cy).setScale((size * (0.55 + 0.08 * Math.sin(now / 260 + id))) / HALO_RADIUS);
        setDepthIfChanged(s.halo, depth - 0.0005);
      }
      s.img.setPosition(cx, cy).setDisplaySize(size, size);
      setDepthIfChanged(s.img, depth);
    }
  }

  /**
   * Cadre limité à la partie visible d'une texture (les images actuelles ont de larges marges
   * transparentes), créé à la première demande. Texture illisible : cadre d'origine.
   */
  private visibleFrame(key: string): { name: string | undefined; w: number; h: number } {
    const cached = this.frames.get(key);
    // Une texture d'avatar libérée puis recréée garde la même clé et le même cadre.
    if (cached && this.scene.textures.exists(key)) return cached;
    const found = this.measureFrame(key);
    if (found.name !== undefined) this.frames.set(key, found);
    return found;
  }

  private measureFrame(key: string): { name: string | undefined; w: number; h: number } {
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

  // --- Effets ----------------------------------------------------------------------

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

  /**
   * Effet d'un pouvoir réussi : icône au-dessus du joueur, et selon le pouvoir, ondes de
   * l'aimant vers le joueur, onde de choc devant lui, ou étincelles aux deux bouts du saut.
   */
  private powerEffect(power: PowerId, fromX: number, fromY: number, to: { x: number; y: number; facing: Dir }, delayMs: number): void {
    this.later(delayMs, () => {
      const { tile } = this.current;
      const color = POWER_COLOR[power];
      // Icône qui monte au-dessus de la tête.
      const icon = this.scene.add
        .image(this.px(to.x + 0.5), this.py(to.y - 0.1), ICONS_KEY, power)
        .setDisplaySize(tile * 0.5, tile * 0.5)
        .setDepth(DEPTH.label - 1);
      this.track(icon);
      this.scene.tweens.add({
        targets: icon,
        y: this.py(to.y - 0.55),
        alpha: { from: 1, to: 0 },
        duration: 750,
        ease: 'Quad.easeOut',
        onComplete: () => this.untrack(icon),
      });
      if (power === 'aimant') {
        // Ondes en arc qui vont de la caisse (ancienne case du joueur) vers le joueur.
        const angle = Math.atan2(to.y - fromY, to.x - fromX);
        for (let k = 0; k < 3; k++) {
          const g = this.scene.add.graphics().setDepth(DEPTH.label - 2).setAlpha(0);
          g.lineStyle(Math.max(2, tile * 0.06), k % 2 === 0 ? color : 0x74c0fc, 1);
          g.beginPath();
          g.arc(0, 0, tile * 0.3, angle - 0.7, angle + 0.7);
          g.strokePath();
          g.setPosition(this.px(fromX + 0.5), this.py(fromY + 0.5));
          this.track(g);
          this.scene.tweens.add({
            targets: g,
            x: this.px(to.x + 0.5),
            y: this.py(to.y + 0.5),
            alpha: { from: 0.9, to: 0 },
            delay: k * 70,
            duration: 300,
            ease: 'Quad.easeOut',
            onComplete: () => this.untrack(g),
          });
        }
      } else if (power === 'double') {
        const [dx, dy] = DELTA[to.facing];
        const ring = this.scene.add
          .circle(this.px(to.x + 0.5 + dx * 0.6), this.py(to.y + 0.5 + dy * 0.6), tile * 0.3)
          .setStrokeStyle(Math.max(2, tile * 0.07), color, 1)
          .setDepth(DEPTH.label - 2);
        this.track(ring);
        this.scene.tweens.add({
          targets: ring,
          scale: 2.4,
          alpha: 0,
          duration: 380,
          ease: 'Quad.easeOut',
          onComplete: () => this.untrack(ring),
        });
      } else {
        this.sparkle(fromX, fromY, color, 0);
        this.sparkle(to.x, to.y, color, TELEPORT_MS * 0.6);
      }
    });
  }

  /** Anneau et étincelles carrées autour de la case (x, y). */
  private sparkle(x: number, y: number, color: number, delayMs: number): void {
    const { tile } = this.current;
    const cx = this.px(x + 0.5);
    const cy = this.py(y + 0.5);
    const ring = this.scene.add
      .circle(cx, cy, tile * 0.45)
      .setStrokeStyle(Math.max(2, tile * 0.05), color, 1)
      .setAlpha(0)
      .setDepth(DEPTH.label - 2);
    this.track(ring);
    this.scene.tweens.add({
      targets: ring,
      scale: { from: 1.2, to: 0.3 },
      alpha: { from: 0.9, to: 0 },
      delay: delayMs,
      duration: 320,
      onComplete: () => this.untrack(ring),
    });
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const s = Math.max(2, tile * 0.07);
      const bit = this.scene.add.rectangle(cx, cy, s, s, k % 2 ? color : 0xffffff, 1).setAlpha(0).setDepth(DEPTH.label - 2);
      this.track(bit);
      this.scene.tweens.add({
        targets: bit,
        x: cx + Math.cos(a) * tile * 0.6,
        y: cy + Math.sin(a) * tile * 0.6,
        alpha: { from: 1, to: 0 },
        delay: delayMs,
        duration: 420,
        ease: 'Quad.easeOut',
        onComplete: () => this.untrack(bit),
      });
    }
  }

  /** Éclats autour d'un joueur qui meurt (braises, poussière, étincelles). */
  private deathBurst(x: number, y: number, cause: DeathCause): void {
    const { tile } = this.current;
    const color = cause === 'lava' ? 0xffa94d : cause === 'shot' ? 0xff6b6b : cause === 'spikes' ? 0xdee2e6 : 0x8d7b6f;
    const cx = this.px(x + 0.5);
    const cy = this.py(y + 0.7);
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.4;
      const dist = tile * (0.3 + Math.random() * 0.4);
      const s = Math.max(2, tile * (0.05 + Math.random() * 0.04));
      const bit = this.scene.add.rectangle(cx, cy, s, s, color, 1).setDepth(DEPTH.label - 2);
      this.track(bit);
      this.scene.tweens.add({
        targets: bit,
        x: cx + Math.cos(a) * dist,
        y: cy + Math.sin(a) * dist,
        alpha: 0,
        duration: 450 + Math.random() * 250,
        ease: 'Quad.easeOut',
        onComplete: () => this.untrack(bit),
      });
    }
  }

  /** Tir de tourelle : rayons sur ses lignes (calculées sur l'état du tir). */
  private shotEffect(x: number, y: number, state: GameState): void {
    const { tile } = this.current;
    const shot = turretShots(this.level, state).find((s) => s.x === x && s.y === y);
    if (!shot) return;
    const g = this.scene.add.graphics().setDepth(DEPTH.label - 2).setBlendMode(Phaser.BlendModes.ADD);
    // Une ligne par direction : de la tourelle à la dernière case touchée.
    const ends = new Map<string, { x: number; y: number }>();
    for (const c of shot.cells) {
      const key = `${Math.sign(c.x - x)},${Math.sign(c.y - y)}`;
      const prev = ends.get(key);
      if (!prev || Math.abs(c.x - x) + Math.abs(c.y - y) > Math.abs(prev.x - x) + Math.abs(prev.y - y)) ends.set(key, c);
    }
    const sx = this.px(x + 0.5);
    const sy = this.py(y + 0.45);
    for (const [key, end] of ends) {
      const [dx, dy] = key.split(',').map(Number) as [number, number];
      const ex = this.px(end.x + 0.5 + dx * 0.5);
      const ey = this.py(end.y + 0.45 + dy * 0.5);
      g.lineStyle(tile * 0.22, 0xff3b30, 0.35);
      g.lineBetween(sx, sy, ex, ey);
      g.lineStyle(tile * 0.07, 0xffd8a8, 1);
      g.lineBetween(sx, sy, ex, ey);
    }
    const flash = this.scene.add.circle(sx, sy, tile * 0.35, 0xff6b4a, 0.8).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH.label - 2);
    this.track(g);
    this.track(flash);
    this.scene.tweens.add({ targets: [g, flash], alpha: 0, duration: 320, ease: 'Quad.easeIn', onComplete: () => {
      this.untrack(g);
      this.untrack(flash);
    } });
  }

  /** Sol fissuré qui casse : éclats qui tombent dans le trou. */
  private crumble(x: number, y: number): void {
    const { tile } = this.current;
    for (let k = 0; k < 8; k++) {
      const s = Math.max(2, tile * (0.06 + Math.random() * 0.05));
      const bx = this.px(x + 0.2 + Math.random() * 0.6);
      const by = this.py(y + 0.2 + Math.random() * 0.6);
      const bit = this.scene.add.rectangle(bx, by, s, s, 0x8a7766, 1).setDepth(DEPTH.floor + 0.5);
      this.track(bit);
      this.scene.tweens.add({
        targets: bit,
        y: by + tile * 0.2,
        scale: 0.2,
        alpha: 0,
        duration: 380 + Math.random() * 200,
        ease: 'Quad.easeIn',
        onComplete: () => this.untrack(bit),
      });
    }
  }

  /** Objet ramassé : il monte, grossit et disparaît, avec un petit texte. */
  private takeItem(s: ItemSprite, delayMs: number): void {
    if (!s.present) return;
    s.present = false;
    this.later(delayMs, () => {
      const { tile } = this.current;
      s.shadow.setVisible(false);
      s.halo?.setVisible(false);
      s.img.setVisible(true).setDepth(DEPTH.label - 1);
      this.scene.tweens.add({
        targets: s.img,
        y: s.img.y - tile * 0.5,
        scale: s.img.scale * 1.4,
        alpha: 0,
        duration: 450,
        ease: 'Quad.easeOut',
        onComplete: () => s.img.setVisible(false).setAlpha(1),
      });
      // Sans limite de temps, le sablier ne donne rien : pas de « +30 s ».
      if (s.item.kind === 'sablier' && this.state.ticksLeft === null) return;
      const label = s.item.kind === 'sablier' ? '+30 s' : '+1';
      const t = this.scene.add
        .text(s.img.x, s.img.y - tile * 0.2, label, {
          fontFamily: 'Segoe UI, Arial, sans-serif',
          fontStyle: 'bold',
          fontSize: `${Math.round(Math.max(12, tile * 0.32))}px`,
          color: '#ffffff',
          stroke: '#000000',
          strokeThickness: 3,
        })
        .setOrigin(0.5)
        .setDepth(DEPTH.label);
      this.track(t);
      this.scene.tweens.add({
        targets: t,
        y: t.y - tile * 0.6,
        alpha: { from: 1, to: 0 },
        duration: 900,
        ease: 'Quad.easeOut',
        onComplete: () => this.untrack(t),
      });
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
    for (const m of [...this.boxes, ...this.players]) m.img.destroy();
    for (const m of this.boxes) m.gem?.destroy();
    for (const s of this.items) {
      this.scene.tweens.killTweensOf(s.img);
      s.img.destroy();
      s.shadow.destroy();
      s.halo?.destroy();
    }
    for (const o of this.overlays) o.img.destroy();
    this.decor?.destroy();
    this.decor = null;
    if (this.decorTexture) this.scene.textures.remove(this.decorKey);
    this.decorTexture = null;
    if (this.overlayTexture) this.scene.textures.remove(this.overlayKey);
    this.overlayTexture = null;
  }
}
