// Entrées du joueur : flèches et ZQSD au clavier, joystick ou croix tactile à 8 directions, manette.
// Au clavier, toutes les touches orthogonales enfoncées se combinent (deux touches voisines
// donnent une diagonale, voir combineDirs). La manette est lue à chaque image (update).
// Actions : pouvoirs (1, 2, 3 ; manette X, Y, RB) et retour arrière (U ou Retour arrière ;
// manette LB). Les boutons tactiles des pouvoirs sont dans ui/PowerBar.ts.

import * as Phaser from 'phaser';
import type { Dir, OrthoDir, PowerId } from '@sokoban/core';
import { mergePads, noButtons, pressedNow, readPad, stickToDir, type PadButtons, type PadLike } from './gamepad';
import { powerForKey } from './powerUi';
import { combineDirs } from './render/motion';
import { arrowDir, IDLE_ALPHA, type Rect, type TouchMode } from './touchControls';
import { FONT } from './ui/Dialog';
import { drawArrowPad } from './ui/padGraphics';

/** Touches par valeur de `KeyboardEvent.key` (indépendant de la disposition). */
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

/** Touches par position physique (ZQSD en AZERTY = WASD en QWERTY). */
const CODE_DIRS: Record<string, OrthoDir> = {
  KeyW: 'up',
  KeyA: 'left',
  KeyS: 'down',
  KeyD: 'right',
};

const CAPTURED_KEYS = 'UP,DOWN,LEFT,RIGHT';

/** Zone morte du joystick tactile (fraction du rayon). */
const JOYSTICK_DEADZONE = 0.25;
/** Le doigt peut se poser un peu hors du disque pour l'attraper. */
const JOYSTICK_GRAB = 1.15;
const TOAST_MS = 2200;

/** Bouton de manette transmis à la scène (Start = pause, A = valider, B = retour). */
export type PadButton = 'start' | 'a' | 'b';

/** Action ponctuelle du joueur : un pouvoir, ou le retour arrière. */
export type GameAction = PowerId | 'undo';

/** Boutons de manette des actions. */
const PAD_ACTIONS: Partial<Record<keyof PadButtons, GameAction>> = { x: 'aimant', y: 'double', rb: 'teleport', lb: 'undo' };

interface TouchPad {
  mode: TouchMode;
  base: Phaser.GameObjects.Arc | null;
  knob: Phaser.GameObjects.Arc | null;
  arrows: Phaser.GameObjects.Graphics | null;
  cx: number;
  cy: number;
  /** Côté du carré englobant. */
  side: number;
  pointerId: number | null;
  dir: Dir | null;
  visible: boolean;
}

export class InputController {
  /** Touches orthogonales enfoncées, la plus récente en dernier. */
  private readonly pressed: OrthoDir[] = [];
  private readonly keyboard: Phaser.Input.Keyboard.KeyboardPlugin | null;
  /** Commande de déplacement tactile : joystick ou croix à 8 flèches. */
  private stick: TouchPad | null = null;
  private padDir: Dir | null = null;
  /** Boutons de la manette à la lecture précédente (null : pas encore lue). */
  private padPrev: PadButtons | null = null;
  private toast: Phaser.GameObjects.Text | null = null;
  private toastTimer: Phaser.Time.TimerEvent | null = null;
  /** Dernière direction transmise (undefined : rien encore). */
  private sent: Dir | null | undefined = undefined;
  readonly touch: boolean;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly onIntent: (dir: Dir | null) => void,
    private readonly onPadButton: (button: PadButton) => void = () => {},
    private readonly onAction: (action: GameAction) => void = () => {},
    mode: TouchMode = 'joystick',
  ) {
    this.keyboard = scene.input.keyboard;
    this.keyboard?.on('keydown', this.handleKeyDown, this);
    this.keyboard?.on('keyup', this.handleKeyUp, this);
    // Empêche les flèches de faire défiler la page.
    this.keyboard?.addCapture(CAPTURED_KEYS);
    window.addEventListener('blur', this.releaseAll);
    window.addEventListener('gamepadconnected', this.onGamepadConnected);

    this.touch = scene.sys.game.device.input.touch;
    if (this.touch) {
      this.scene.input.addPointer(2);
      this.scene.input.on(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
      this.scene.input.on(Phaser.Input.Events.POINTER_MOVE, this.onPointerMove, this);
      this.scene.input.on(Phaser.Input.Events.POINTER_UP, this.onPointerUp, this);
      this.scene.input.on(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.onPointerUp, this);
      this.createStick(mode);
    }
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!e.repeat) {
      const action: GameAction | null =
        powerForKey(e) ?? (e.key === 'Backspace' || e.key.toLowerCase() === 'u' ? 'undo' : null);
      if (action) {
        if (e.key === 'Backspace') e.preventDefault();
        this.onAction(action);
        return;
      }
    }
    const dir = this.keyDir(e);
    if (!dir) return;
    const i = this.pressed.indexOf(dir);
    if (i >= 0) this.pressed.splice(i, 1);
    this.pressed.push(dir);
    this.emit();
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    // Pas de filtre ctrl/meta/alt ici : sinon une direction reste coincée si on appuie sur un modificateur en cours de route.
    const dir = this.keyDir(e);
    if (!dir) return;
    const i = this.pressed.indexOf(dir);
    if (i < 0) return;
    this.pressed.splice(i, 1);
    this.emit();
  };

  private keyDir(e: KeyboardEvent): OrthoDir | undefined {
    return KEY_DIRS[e.key] ?? KEY_DIRS[e.key.toLowerCase()] ?? CODE_DIRS[e.code];
  }

  private readonly releaseAll = (): void => {
    this.pressed.length = 0;
    if (this.stick) this.releaseStick();
    this.emit();
  };

  /** Direction voulue : clavier, sinon joystick tactile, sinon manette. */
  private emit(): void {
    const dir = combineDirs(this.pressed) ?? this.stick?.dir ?? this.padDir;
    if (dir === this.sent) return;
    this.sent = dir;
    this.onIntent(dir);
  }

  // --- Manette ----------------------------------------------------------------------

  /** À appeler à chaque image (même en pause : Start et B doivent répondre). */
  update(): void {
    let pads: readonly (PadLike | null)[] = [];
    try {
      pads = Array.from(navigator.getGamepads?.() ?? []);
    } catch {
      return; // API refusée (politique de permissions)
    }
    const reading = mergePads(pads.filter((p): p is PadLike => !!p).map(readPad));
    // Première lecture : un bouton déjà tenu (celui qui a lancé la partie) ne compte pas.
    const fired = this.padPrev ? pressedNow(this.padPrev, reading) : [];
    const { dir, ...buttons } = reading;
    this.padPrev = { ...noButtons(), ...buttons };
    if (dir !== this.padDir) {
      this.padDir = dir;
      this.emit();
    }
    for (const b of fired) {
      const action = PAD_ACTIONS[b];
      if (action) this.onAction(action);
      else if (b === 'start' || b === 'a' || b === 'b') this.onPadButton(b);
    }
  }

  private readonly onGamepadConnected = (): void => {
    this.showToast('Manette connectée');
  };

  private showToast(message: string): void {
    const { width, height } = this.scene.scale;
    this.toastTimer?.remove();
    this.toast?.destroy();
    this.toast = this.scene.add
      .text(width / 2, height - 24, message, {
        fontFamily: FONT,
        fontStyle: 'bold',
        fontSize: width < 600 ? '15px' : '18px',
        color: '#ffffff',
        backgroundColor: 'rgba(6,16,28,0.85)',
        padding: { x: 12, y: 6 },
      })
      .setOrigin(0.5, 1)
      .setDepth(150);
    this.toastTimer = this.scene.time.delayedCall(TOAST_MS, () => {
      this.toast?.destroy();
      this.toast = null;
      this.toastTimer = null;
    });
  }

  // --- Joystick tactile -----------------------------------------------------------

  private createStick(mode: TouchMode): void {
    const keep = this.stick;
    const s: TouchPad = {
      mode,
      base: null,
      knob: null,
      arrows: null,
      cx: keep?.cx ?? 0,
      cy: keep?.cy ?? 0,
      side: keep?.side ?? 60,
      pointerId: null,
      dir: null,
      visible: keep?.visible ?? true,
    };
    if (mode === 'arrows') {
      s.arrows = this.scene.add.graphics().setDepth(100);
    } else {
      s.base = this.scene.add.circle(0, 0, 10, 0x06101c, 0.35).setStrokeStyle(2, 0xffffff, 0.5).setDepth(100);
      s.knob = this.scene.add.circle(0, 0, 10, 0xffffff, 0.4).setStrokeStyle(2, 0xffffff, 0.7).setDepth(101);
    }
    this.stick = s;
    this.setStickAlpha(IDLE_ALPHA);
    this.placeStick(s.cx, s.cy, s.side);
    this.setPadVisible(s.visible);
  }

  private destroyStick(): void {
    const s = this.stick;
    if (!s) return;
    s.base?.destroy();
    s.knob?.destroy();
    s.arrows?.destroy();
    this.stick = null;
  }

  /** Joystick ou flèches (réglage « Commandes tactiles »). */
  setMode(mode: TouchMode): void {
    if (!this.stick || this.stick.mode === mode) return;
    const hadDir = this.stick.dir !== null;
    this.destroyStick();
    this.createStick(mode);
    if (hadDir) this.emit();
  }

  /** Cache la commande de déplacement (écran de placement des commandes ouvert). */
  setPadVisible(visible: boolean): void {
    const s = this.stick;
    if (!s) return;
    s.visible = visible;
    s.base?.setVisible(visible);
    s.knob?.setVisible(visible);
    s.arrows?.setVisible(visible);
    if (!visible && s.pointerId !== null) this.releaseStick();
  }

  private onPointerDown(pointer: Phaser.Input.Pointer): void {
    const s = this.stick;
    if (!s || !s.visible || s.pointerId !== null) return;
    const dx = pointer.x - s.cx;
    const dy = pointer.y - s.cy;
    const reach = (s.side / 2) * JOYSTICK_GRAB;
    if (s.mode === 'arrows' ? Math.max(Math.abs(dx), Math.abs(dy)) > reach : Math.hypot(dx, dy) > reach) return;
    s.pointerId = pointer.id;
    this.setStickAlpha(1);
    this.moveStick(pointer);
  }

  /** Commande posée sur le plateau : légère au repos, pleine pendant l'appui. */
  private setStickAlpha(alpha: number): void {
    const s = this.stick;
    if (!s) return;
    for (const o of [s.base, s.knob, s.arrows]) o?.setAlpha(alpha);
  }

  private onPointerMove(pointer: Phaser.Input.Pointer): void {
    if (this.stick?.pointerId === pointer.id) this.moveStick(pointer);
  }

  private onPointerUp(pointer: Phaser.Input.Pointer): void {
    if (this.stick?.pointerId === pointer.id) this.releaseStick();
    // Filet de sécurité : plus aucun doigt posé → plus aucune direction tactile.
    else if (this.stick && !this.scene.input.manager.pointers.some((p) => p.isDown)) this.releaseStick();
  }

  /** Joystick : angle découpé en 8 secteurs, la boule suit le doigt. Flèches : case sous le doigt. */
  private moveStick(pointer: Phaser.Input.Pointer): void {
    const s = this.stick!;
    const dx = pointer.x - s.cx;
    const dy = pointer.y - s.cy;
    let dir: Dir | null;
    if (s.mode === 'arrows') {
      dir = arrowDir(dx, dy, s.side);
      if (dir !== s.dir) drawArrowPad(s.arrows!, s.side, dir);
    } else {
      const radius = s.side / 2 - 4;
      const len = Math.hypot(dx, dy);
      const k = len > radius ? radius / len : 1;
      s.knob!.setPosition(s.cx + dx * k, s.cy + dy * k);
      dir = stickToDir(dx / radius, dy / radius, JOYSTICK_DEADZONE);
      s.base!.setFillStyle(dir ? 0x16304c : 0x06101c, dir ? 0.5 : 0.35);
    }
    s.dir = dir;
    this.emit();
  }

  private releaseStick(): void {
    const s = this.stick!;
    s.pointerId = null;
    this.setStickAlpha(IDLE_ALPHA);
    const had = s.dir;
    s.dir = null;
    s.knob?.setPosition(s.cx, s.cy);
    s.base?.setFillStyle(0x06101c, 0.35);
    if (s.arrows && had) drawArrowPad(s.arrows, s.side, null);
    this.emit();
  }

  private placeStick(cx: number, cy: number, side: number): void {
    const s = this.stick!;
    s.cx = cx;
    s.cy = cy;
    s.side = side;
    s.base?.setPosition(cx, cy).setRadius(side / 2 - 4);
    s.knob?.setPosition(cx, cy).setRadius(side / 6 - 2);
    if (s.arrows) {
      s.arrows.setPosition(cx, cy);
      drawArrowPad(s.arrows, side, null);
    }
  }

  /** Place la commande de déplacement dans son carré (voir touchControls.placeControls). */
  layout(rect: Rect): void {
    const s = this.stick;
    if (!s) return;
    if (s.pointerId !== null) this.releaseStick();
    this.placeStick(rect.x + rect.w / 2, rect.y + rect.h / 2, Math.min(rect.w, rect.h));
  }

  destroy(): void {
    this.keyboard?.off('keydown', this.handleKeyDown, this);
    this.keyboard?.off('keyup', this.handleKeyUp, this);
    this.keyboard?.removeCapture(CAPTURED_KEYS);
    window.removeEventListener('blur', this.releaseAll);
    window.removeEventListener('gamepadconnected', this.onGamepadConnected);
    if (this.touch) {
      this.scene.input.off(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
      this.scene.input.off(Phaser.Input.Events.POINTER_MOVE, this.onPointerMove, this);
      this.scene.input.off(Phaser.Input.Events.POINTER_UP, this.onPointerUp, this);
      this.scene.input.off(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.onPointerUp, this);
      this.destroyStick();
    }
    this.toastTimer?.remove();
    this.toast?.destroy();
    this.toast = null;
    this.pressed.length = 0;
  }
}
