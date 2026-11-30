// Partie : plateau, barre du haut, entrées et fins de niveau.
// Solo (LocalSession) : pause qui fige le temps, dialogues de fin.
// En ligne (RemoteSession) : le serveur fait foi ; Échap ouvre un menu sans figer le temps,
// votes et bandeaux d'information. En fin de partie, une boîte reste affichée : l'hôte relance
// (le serveur a déjà présélectionné le niveau suivant) ou va choisir un niveau, les autres
// attendent ; un nouveau 'level' fait entrer tout le monde dans la partie suivante.

import * as Phaser from 'phaser';
import { AVATAR_PRESETS, DEFAULT_AVATAR, nextLevelId, parsePowers, unlockedPowers } from '@sokoban/core';
import type {
  AvatarConfig,
  DeathCause,
  ErrorMessage,
  GameEvent,
  GameState,
  LevelMessage,
  LostReason,
  PowerId,
  VotesMessage,
} from '@sokoban/core';
import { deathText, lostTitle } from '../gameTexts';
import { InputController, type GameAction, type PadButton } from '../input';
import { POWER_KEYS, POWER_NAMES, powerSlots, powersToAnnounce } from '../powerUi';
import { ICONS_KEY } from '../render/icons';
import { computeBoardLayout } from '../layout';
import {
  controlSizes,
  freeArea,
  IDLE_ALPHA,
  loadControls,
  NO_INSETS,
  placeControls,
  type ControlSettings,
  type Rect,
} from '../touchControls';
import {
  boardRect,
  centerOn,
  deadZone,
  easeScroll,
  followTarget,
  scrollBounds,
  touchBoardView,
  type Scroll,
  type ScrollBounds,
} from '../camera';
import { readInsets } from '../safeArea';
import { installScreenSpace } from '../render/screenSpace';
import { drawLoupe } from '../ui/padGraphics';
import { getLevel, getLevelSet, hasLevel } from '../levels';
import { CONNECTION_LOST } from '../net';
import { loadAvatar } from '../avatar/storage';
import { avatarTexture, ensureAvatarTextures } from '../avatar/textures';
import { Backdrop } from '../render/Backdrop';
import { BoardView, defaultPlayerTexture } from '../render/BoardView';
import { loadSave, markPowersSeen, recordWin, writeSave } from '../save';
import { endChoices, ignoreOnlineError, keepEndError } from '../session/endChoices';
import { gateIntent } from '../session/intentGate';
import { LocalSession } from '../session/LocalSession';
import { INTERPOLATION_DELAY_MS, RemoteSession } from '../session/RemoteSession';
import { gamePlayerAvatars, gamePlayerNames, lobbyOrder, type RoomLink } from '../session/RoomLink';
import type { Session } from '../session/Session';
import { ControlsEditor } from '../ui/ControlsEditor';
import { createButton, Dialog, FONT } from '../ui/Dialog';
import { Hud, hudHeight } from '../ui/Hud';
import { PowerBar } from '../ui/PowerBar';
import type { LobbySceneData } from './LobbyScene';

export interface GameSceneData {
  levelId: string;
  /** Partie en ligne : salle ouverte et message 'level' reçu du serveur. */
  online?: { link: RoomLink; level: LevelMessage };
}

/** 'editor' : écran « Commandes tactiles » ouvert depuis la pause ou le menu en ligne. */
type DialogKind = 'pause' | 'end' | 'menu' | 'editor';

const SPECTATOR_TEXT = 'Spectateur — tu rejoindras au prochain redémarrage';
const DANGER = '#ff7b7b';
/** Solo : l'écran de mort attend la fin de l'animation, puis le niveau repart tout seul. */
const DEATH_SCREEN_DELAY_MS = 750;
const DEATH_RESTART_MS = 2600;
/** Durée du message « Nouveau pouvoir ». */
const UNLOCK_MS = 4500;

/** Vue entière choisie avec le bouton « Vue » : gardée d'un niveau à l'autre jusqu'au rechargement. */
let preferWholeView = false;

/** Caméra de l'écran tactile : où elle peut aller, où elle vise, où elle est. */
interface TouchCamera {
  zoomed: boolean;
  bounds: ScrollBounds;
  /** Zone morte, en coordonnées écran. */
  zone: Rect;
  target: Scroll;
  cur: Scroll;
}

export class GameScene extends Phaser.Scene {
  private levelId = '';
  private session!: Session;
  private background!: Backdrop;
  private board!: BoardView;
  private hud!: Hud;
  private controls: InputController | null = null;
  private pauseButton!: Phaser.GameObjects.Container;
  private dialog: Dialog | null = null;
  private dialogKind: DialogKind | null = null;
  private unsubscribe: (() => void) | null = null;
  /** Partie en ligne (null en solo). */
  private online: { link: RoomLink; level: LevelMessage; names: string[] } | null = null;
  /** Personnage de chaque joueur de la partie (par index dans GameState.players). */
  private avatars: AvatarConfig[] = [];
  private onlineOffs: (() => void)[] = [];
  /** Fin de partie vue dans les 'state' (en ligne) : la boîte de fin reste jusqu'à une action. */
  private ended: 'won' | 'lost' | null = null;
  /** Dernier refus du serveur pendant la boîte de fin (ex. plus assez de joueurs pour relancer). */
  private endError: string | null = null;
  /** Joueurs connectés au moment de ce refus (il est effacé dès que ce nombre change). */
  private endErrorPlayers: number | null = null;
  /** 'start' déjà envoyé depuis la boîte de fin (un double clic n'en renvoie pas un second). */
  private startRequested = false;
  /** Changement de scène déjà demandé (les messages suivants sont ignorés). */
  private leaving = false;
  private firstSync = false;
  /** Instant de l'image précédente (horloge du rendu), pour le temps réel écoulé. */
  private lastFrameAt: number | null = null;
  private noticeText: Phaser.GameObjects.Text | null = null;
  private votesText: Phaser.GameObjects.Text | null = null;
  private noticeTimer: Phaser.Time.TimerEvent | null = null;
  private powerBar: PowerBar | null = null;
  /** Solo : écran de mort et redémarrage automatique en attente. */
  private deathTimers: Phaser.Time.TimerEvent[] = [];
  /** Message « Nouveau pouvoir » affiché. */
  private unlockBanner: Phaser.GameObjects.Container | null = null;
  /** Réglages des commandes tactiles (joystick ou flèches, taille, positions). */
  private controlSettings!: ControlSettings;
  private editor: ControlsEditor | null = null;
  /** Écran tactile : caméra qui suit le joueur local (null au clavier et à la souris). */
  private camera: TouchCamera | null = null;
  /** Bouton « Vue » (loupe), seulement si le niveau entier aurait de petites cases. */
  private viewButton: Phaser.GameObjects.Container | null = null;
  private stopScreenSpace: (() => void) | null = null;

  constructor() {
    super('game');
  }

  init(data: GameSceneData): void {
    this.levelId = data.levelId;
    this.dialog = null;
    this.dialogKind = null;
    this.ended = null;
    this.endError = null;
    this.endErrorPlayers = null;
    this.startRequested = false;
    this.leaving = false;
    this.firstSync = !!data.online;
    this.lastFrameAt = null;
    this.onlineOffs = [];
    this.noticeTimer = null;
    this.noticeText = null;
    this.votesText = null;
    this.powerBar = null;
    this.deathTimers = [];
    this.unlockBanner = null;
    this.controlSettings = loadControls();
    this.editor = null;
    this.camera = null;
    this.viewButton = null;
    const online = data.online;
    if (online) {
      const { link, level } = online;
      this.online = { link, level, names: gamePlayerNames(level, link.lobby) };
      this.avatars = gamePlayerAvatars(level, link.lobby);
      // Niveau inconnu de ce client (versions différentes) : plateau de secours, create() repart au menu.
      const def = getLevel(hasLevel(level.levelId) ? level.levelId : 'coop/001');
      // Pouvoirs de la partie : ceux de l'hôte, envoyés par le serveur (validés : autre version possible).
      const powers = parsePowers(level.powers);
      this.session = new RemoteSession(link, def, level.yourIndex, level.playerCount, undefined, link.lobby?.timeLimitSec, powers);
    } else {
      this.online = null;
      const save = loadSave();
      // Pouvoirs débloqués par la progression solo (section 7).
      this.session = new LocalSession(getLevel(data.levelId), save.timeLimitSec, unlockedPowers(save.unlockedMain));
      // Solo : son propre personnage (les éventuels autres départs prennent des personnages tout faits).
      const mine = loadAvatar() ?? DEFAULT_AVATAR;
      this.avatars = this.session.state.players.map((_, i) => (i === 0 ? mine : AVATAR_PRESETS[i % AVATAR_PRESETS.length]!.avatar));
    }
  }

  private get spectator(): boolean {
    return this.session.localPlayer < 0;
  }

  create(): void {
    // Écran tactile : la caméra défile sur le plateau, l'interface reste fixe (avant tout objet).
    if (this.sys.game.device.input.touch) this.stopScreenSpace = installScreenSpace(this);
    // Fond du monde du niveau ; il devient aussi celui des menus.
    this.background = new Backdrop(this, this.session.level.world);
    if (!this.spectator) {
      const save = loadSave();
      if (save.lastWorld !== this.session.level.world) writeSave({ ...save, lastWorld: this.session.level.world });
    }
    this.board = new BoardView(this, this.session.level, this.session.state, {
      localPlayer: this.session.localPlayer,
      // En ligne, un recul du joueur local peut n'être qu'une prédiction démentie : il attend un peu.
      deferStepBack: !!this.online,
      remoteDelayMs: this.online ? INTERPOLATION_DELAY_MS : 0,
      // Avatars composés à partir du perso de base ; tant que leurs textures ne sont pas prêtes, les images d'origine.
      playerTexture: (player, facing, pose) => {
        const avatar = this.avatars[player];
        return (avatar && avatarTexture(this.textures, avatar, facing, pose)) ?? defaultPlayerTexture(player, facing, pose);
      },
      tintPlayers: false,
      now: this.now(),
    });
    for (const avatar of this.avatars) void ensureAvatarTextures(this.textures, avatar);
    this.hud = new Hud(this, this.session.level);
    this.hud.setScore(loadSave().score);
    // Un spectateur ne contrôle personne : ni clavier, ni joystick tactile, ni manette.
    this.controls = this.spectator ? null : new InputController(
          this,
          gateIntent(
            () => this.dialogKind !== null,
            (dir) => this.session.setIntent(dir),
          ),
          (button) => this.onPadButton(button),
          (action) => this.onAction(action),
          this.controlSettings.mode,
        );
    if (!this.spectator) this.powerBar = new PowerBar(this, this.controls?.touch ?? false, (action) => this.onAction(action));
    this.updatePowerBar(this.session.state, false);

    this.unsubscribe = this.session.onChange((state, events) => this.handleChange(state, events));
    this.input.keyboard?.on('keydown-R', this.quickRestart, this);
    this.input.keyboard?.on('keydown-ESC', this.onEscape, this);
    // Solo : fenêtre ou onglet masqué → pause automatique, reprise uniquement par le joueur.
    // En ligne le serveur continue : pas de pause (InputController relâche déjà les touches).
    if (!this.online) {
      this.game.events.on(Phaser.Core.Events.BLUR, this.autoPause, this);
      this.game.events.on(Phaser.Core.Events.HIDDEN, this.autoPause, this);
    }

    this.scale.on(Phaser.Scale.Events.RESIZE, this.relayout, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
    if (this.online) this.setupOnline();
    this.relayout();
    this.hud.update(this.session.serverState);
    this.announcePowers();
  }

  /** Barre des pouvoirs : charges du joueur local, retours arrière en solo. */
  private updatePowerBar(state: GameState, relayout = true): void {
    const bar = this.powerBar;
    if (!bar) return;
    const before = bar.topReserve;
    bar.update(powerSlots(state, this.session.localPlayer), this.online ? null : (state.players[0]?.undos ?? 0));
    if (relayout && bar.topReserve !== before) this.relayout();
  }

  /** Pouvoir (1, 2, 3, X, Y, RB, bouton rond) ou retour arrière (U, LB) : seulement en jeu. */
  private onAction(action: GameAction): void {
    if (this.dialogKind !== null || this.spectator) return;
    const state = this.session.state;
    if (state.status !== 'playing') return;
    if (action === 'undo') {
      if (!this.session.undo()) this.powerBar?.refuse('undo');
      return;
    }
    const slot = powerSlots(state, this.session.localPlayer).find((s) => s.power === action);
    if (!slot) return;
    if (!slot.enabled) return this.powerBar?.refuse(action);
    this.session.usePower(action);
  }

  /** « Nouveau pouvoir : … ! » au premier niveau où un pouvoir débloqué a des charges. */
  private announcePowers(): void {
    if (this.spectator) return;
    const save = loadSave();
    const fresh = powersToAnnounce(save.seenPowers, this.session.state, this.session.localPlayer);
    if (fresh.length === 0) return;
    writeSave(markPowersSeen(save, fresh));
    this.showUnlock(fresh);
  }

  private showUnlock(powers: readonly PowerId[]): void {
    const { width, height } = this.scale;
    const small = width < 600;
    const touch = this.controls?.touch ?? false;
    const lines = powers.map((p) => `Nouveau pouvoir : ${POWER_NAMES[p]} !`);
    const hint = touch
      ? 'Appuie sur son bouton rond : il agit dans la direction où tu regardes.'
      : `Touche ${powers.map((p) => POWER_KEYS[p]).join(', ')} (manette : X, Y, RB) : il agit dans la direction où tu regardes.`;
    const title = this.add
      .text(0, 0, lines.join('\n'), {
        fontFamily: FONT,
        fontStyle: 'bold',
        fontSize: small ? '20px' : '28px',
        color: '#ffd15c',
        align: 'center',
        stroke: '#06101c',
        strokeThickness: 4,
      })
      .setOrigin(0.5, 0);
    const sub = this.add
      .text(0, 0, hint, {
        fontFamily: FONT,
        fontSize: small ? '14px' : '17px',
        color: '#ffffff',
        align: 'center',
        wordWrap: { width: Math.min(560, width - 64) },
      })
      .setOrigin(0.5, 0);
    const iconSize = small ? 44 : 64;
    const icons = powers.map((p, i) =>
      this.add
        .image((i - (powers.length - 1) / 2) * (iconSize + 12), 0, ICONS_KEY, p)
        .setDisplaySize(iconSize, iconSize)
        .setOrigin(0.5, 0),
    );
    const pad = 18;
    title.setY(iconSize + 10);
    sub.setY(title.y + title.height + 8);
    const w = Math.min(width - 24, Math.max(title.width, sub.width) + pad * 2);
    const h = sub.y + sub.height + pad;
    const bg = this.add.rectangle(0, -pad, w, h + pad, 0x06101c, 0.88).setOrigin(0.5, 0).setStrokeStyle(2, 0xffd15c, 0.8);
    const banner = this.add
      .container(width / 2, Math.max(hudHeight(width) + 24, height * 0.28), [bg, ...icons, title, sub])
      .setDepth(70)
      .setAlpha(0);
    this.unlockBanner = banner;
    this.tweens.chain({
      targets: banner,
      tweens: [
        { alpha: 1, y: banner.y - 10, duration: 300, ease: 'Quad.easeOut' },
        { alpha: 0, duration: 500, delay: UNLOCK_MS, ease: 'Quad.easeIn' },
      ],
      onComplete: () => {
        banner.destroy();
        if (this.unlockBanner === banner) this.unlockBanner = null;
      },
    });
  }

  /** Horloge du rendu : celle de la session en ligne (othersView, prédiction), sinon performance.now(). */
  private now(): number {
    return this.session instanceof RemoteSession ? this.session.now() : performance.now();
  }

  override update(): void {
    // La manette est lue même en pause (Start, A et B y répondent).
    this.controls?.update();
    // Temps réel écoulé, sur l'horloge du rendu : le delta de Phaser est lissé et dériverait des
    // instants passés aux glisses (pas irréguliers). Pendant une pause, l'horloge continue mais
    // la session n'avance pas : à la reprise, seul le temps d'une image compte.
    const now = this.now();
    const delta = this.lastFrameAt === null ? 0 : Math.max(0, now - this.lastFrameAt);
    this.lastFrameAt = now;
    // Pause et écran des commandes en solo : le temps est figé.
    if (this.dialogKind !== 'pause' && !(this.dialogKind === 'editor' && !this.online)) this.session.update(delta, now);
    if (this.session instanceof RemoteSession) this.board.setExternalPositions(this.session.othersView(now));
    this.board.update(now);
    this.followPlayer(delta);
  }

  /**
   * Écran tactile : la caméra suit la position affichée du joueur local (glisse comprise), avec
   * une zone morte et une glisse douce, bornée aux bords du niveau. Défilement en pixels entiers :
   * le décor (une texture) ne tremble pas. Rien n'est touché si le défilement ne change pas.
   */
  private followPlayer(deltaMs: number): void {
    const cam = this.camera;
    if (!cam || this.spectator) return;
    const focus = this.board.focusPoint(this.session.localPlayer);
    if (!focus) return;
    cam.target = followTarget(cam.target, focus, cam.zone, cam.bounds);
    cam.cur = easeScroll(cam.cur, cam.target, deltaMs);
    this.applyScroll();
  }

  private applyScroll(): void {
    const cam = this.camera;
    const main = this.cameras.main;
    const x = cam ? Math.round(cam.cur.x) : 0;
    const y = cam ? Math.round(cam.cur.y) : 0;
    if (main.scrollX !== x || main.scrollY !== y) main.setScroll(x, y);
  }

  private handleChange(state: GameState, events: GameEvent[], at?: number): void {
    // tick 0 = état initial (restart) : on replace sans animation. En ligne, le premier état
    // reçu (ex. après une reconnexion en pleine partie) est aussi posé sans animation.
    // Les glisses partent à l'instant du tick (`at`), pas à celui de l'image qui l'a calculé.
    this.board.sync(state, state.tick > 0 && !this.firstSync, events, at ?? this.now());
    this.firstSync = false;
    this.hud.update(this.session.serverState);
    this.updatePowerBar(state);
    let cause: DeathCause | null = null;
    for (const e of events) {
      if (e.type === 'died') {
        if (e.player === this.session.localPlayer) cause = e.cause;
        if (this.online) this.announceDeath(e.player, e.cause);
      } else if (e.type === 'revived' && this.online && e.player === this.session.localPlayer) {
        this.setNotice('Un cœur t’a ramené !', '#8ce99a', 3000);
      }
    }
    for (const e of events) {
      if (e.type === 'won') this.onWon();
      // « Pas assez de joueurs » : le serveur annonce le redémarrage (message notEnoughPlayers).
      else if (e.type === 'lost' && e.reason !== 'notEnoughPlayers') this.onLost(e.reason, cause);
    }
  }

  /** En ligne : bandeau quand un joueur meurt (le joueur local devient un fantôme). */
  private announceDeath(player: number, cause: DeathCause): void {
    if (player === this.session.localPlayer) {
      this.setNotice(`${deathText(cause)} — tu es un fantôme`, DANGER, 4000);
      return;
    }
    const name = this.online?.names[player] ?? `Joueur ${player + 1}`;
    this.setNotice(deathText(cause, name), DANGER, 3000);
  }

  // --- En ligne -------------------------------------------------------------------

  private setupOnline(): void {
    const online = this.online!;
    const { link, level } = online;
    if (link.closed) return this.toMenu(CONNECTION_LOST);
    // Retour en salle d'attente pendant le changement de scène : on y va.
    if (link.phase === 'lobby') {
      this.scene.start('lobby', { link } satisfies LobbySceneData);
      this.leaving = true;
      return;
    }
    if (!hasLevel(level.levelId)) {
      void link.leave();
      return this.toMenu(`Niveau inconnu : ${level.levelId}`);
    }
    this.board.setNames(online.names);
    const banner = (): Phaser.GameObjects.Text =>
      this.add
        .text(0, 0, '', {
          fontFamily: FONT,
          fontStyle: 'bold',
          fontSize: '18px',
          color: '#ffffff',
          align: 'center',
          backgroundColor: 'rgba(6,16,28,0.8)',
          padding: { x: 12, y: 6 },
        })
        .setOrigin(0.5, 0)
        .setDepth(55)
        .setVisible(false);
    this.noticeText = banner();
    this.votesText = banner();
    if (this.spectator) this.setNotice(SPECTATOR_TEXT, '#ffffff');

    this.onlineOffs.push(
      link.onMessage('level', (msg: LevelMessage) => this.restartWith(msg)),
      // En fin de partie, le 'lobby' annonce la salle d'après-partie : on reste sur la boîte
      // de fin (l'hôte a pu changer), sinon (joueurs partis…) on retourne à la salle.
      link.onMessage('lobby', () => (this.ended ? this.onEndLobby() : this.backToLobby())),
      link.onMessage('votes', (msg: VotesMessage) => this.showVotes(msg)),
      link.onMessage('notEnoughPlayers', () => this.setNotice('Pas assez de joueurs — on recommence', DANGER)),
      link.onMessage('error', (msg: ErrorMessage) => this.onError(msg)),
      link.onConnection((up) =>
        up ? this.setNotice('Reconnecté', '#ffffff', 2000) : this.setNotice('Connexion perdue, reconnexion…', DANGER),
      ),
      link.onClosed(() => this.toMenu(CONNECTION_LOST)),
    );
  }

  private onError(msg: ErrorMessage): void {
    if (ignoreOnlineError(msg.message, !!this.ended)) return;
    if (!this.ended) return this.setNotice(msg.message, DANGER, 4000);
    // Relance refusée : l'hôte peut réessayer.
    this.startRequested = false;
    this.endError = msg.message;
    this.endErrorPlayers = this.connectedCount();
    this.showEndDialog();
  }

  /** 'lobby' pendant la boîte de fin : un refus devenu caduc (joueur arrivé ou parti) est effacé. */
  private onEndLobby(): void {
    if (this.endError && !keepEndError(this.endErrorPlayers, this.connectedCount())) {
      this.endError = null;
      this.endErrorPlayers = null;
    }
    this.showEndDialog();
  }

  private connectedCount(): number {
    const lobby = this.online?.link.lobby;
    return lobby ? lobbyOrder(lobby).length : 0;
  }

  /** Bandeau sous la barre du haut ; sans durée, il reste jusqu'au suivant. */
  private setNotice(message: string, color: string, durationMs?: number): void {
    const t = this.noticeText;
    if (!t) return;
    this.noticeTimer?.remove();
    this.noticeTimer = null;
    t.setText(message).setColor(color).setVisible(true);
    if (durationMs) {
      this.noticeTimer = this.time.delayedCall(durationMs, () => {
        this.noticeTimer = null;
        if (this.spectator) this.setNotice(SPECTATOR_TEXT, '#ffffff');
        else t.setVisible(false);
      });
    }
  }

  private showVotes(msg: VotesMessage): void {
    this.votesText?.setText(`Recommencer : ${msg.count}/${msg.needed}`).setVisible(msg.count > 0);
  }

  /** Nouveau départ décidé par le serveur (vote, manque de joueurs, relance de l'hôte après la fin). */
  private restartWith(level: LevelMessage): void {
    if (this.leaving || !this.online) return;
    this.leaving = true;
    const data: GameSceneData = { levelId: level.levelId, online: { link: this.online.link, level } };
    this.scene.restart(data);
  }

  /** Vers la salle d'attente : le serveur y est revenu (joueurs partis) ou le joueur l'a choisi en fin de partie. */
  private backToLobby(): void {
    if (this.leaving || !this.online) return;
    this.leaving = true;
    const data: LobbySceneData = { link: this.online.link, ...(this.ended ? { result: this.ended } : {}) };
    this.scene.start('lobby', data);
  }

  /** Boîte de fin en ligne, reconstruite à chaque 'lobby' (l'hôte peut avoir changé). */
  private showEndDialog(): void {
    const online = this.online;
    if (!online || !this.ended || this.leaving) return;
    const lobby = online.link.lobby;
    const set = getLevelSet();
    const ids = [...set.main, ...set.coop].map((l) => l.id);
    const isHost = !!lobby && lobby.hostIndex === lobby.yourIndex;
    const choices = endChoices({
      result: this.ended,
      isHost,
      isSpectator: this.spectator,
      isLastLevel: nextLevelId(this.levelId, ids) === this.levelId,
    });
    const message = choices.message ?? (isHost ? (this.endError ?? undefined) : undefined);
    this.showDialog(
      'end',
      new Dialog(this, {
        title: choices.title,
        ...(this.ended === 'lost' ? { titleColor: '#ff5c5c' } : {}),
        ...(message ? { message } : {}),
        buttons: choices.buttons.map((b) => ({
          label: b.label,
          onClick: b.action === 'start' ? () => this.requestNextGame() : () => this.backToLobby(),
        })),
      }),
    );
  }

  /** L'hôte relance : le serveur répond par un 'level' (→ restartWith) ou par une erreur. */
  private requestNextGame(): void {
    if (this.startRequested) return;
    this.startRequested = true;
    this.endError = null;
    this.endErrorPlayers = null;
    this.online?.link.send('start', {});
  }

  private toMenu(message?: string): void {
    this.leaving = true;
    this.scene.start('menu', message ? { message } : {});
  }

  private quitRoom(): void {
    if (this.online) void this.online.link.leave();
    this.toMenu();
  }

  /** Menu en ligne : le temps continue de s'écouler. */
  private openOnlineMenu(): void {
    if (this.dialogKind !== null) return;
    this.session.setIntent(null);
    const buttons = [
      { label: 'Reprendre', onClick: () => this.closeDialog() },
      ...(this.spectator ? [] : [{ label: 'Recommencer (vote)', onClick: () => this.restart() }]),
      ...(this.controls?.touch ? [{ label: 'Commandes tactiles', onClick: () => this.openControlsEditor() }] : []),
      { label: 'Quitter la salle', onClick: () => this.quitRoom() },
    ];
    this.showDialog('menu', new Dialog(this, { title: 'Menu', buttons }));
  }

  /** Calcule la place du plateau pour la taille actuelle de la fenêtre et repositionne tout. */
  private relayout(): void {
    const { width, height } = this.scale;
    this.cameras.main.setSize(width, height);

    this.background.layout();

    const touch = this.controls?.touch ?? false;
    // Encoches : seulement sur écran tactile (au clavier et à la souris, rien ne change).
    const insets = touch ? readInsets() : NO_INSETS;
    const hudH = hudHeight(width) + insets.top;
    const { level } = this.session;
    const barH = this.powerBar?.topReserve ?? 0;
    // Écran tactile : le plateau prend toute la place sous la barre du haut, commandes par-dessus.
    const area = { x: 0, y: hudH + barH, w: width, h: height - hudH - barH };
    const canZoom = touch && touchBoardView(area, level.width, level.height, width, height, false).canZoom;
    const placed = touch
      ? placeControls(this.controlSettings, {
          viewW: width,
          viewH: height,
          top: hudH,
          powers: this.spectator ? 0 : powerSlots(this.session.state, this.session.localPlayer).length,
          undo: this.reservesUndo(),
          view: canZoom && !this.spectator,
          insets,
        })
      : null;
    if (placed) {
      // Un spectateur ne suit personne : il voit tout le niveau.
      const view = touchBoardView(area, level.width, level.height, width, height, preferWholeView || this.spectator);
      this.board.layout(view);
      const safe = { x: insets.left, y: hudH, w: width - insets.left - insets.right, h: height - hudH - insets.bottom };
      const zone = deadZone(freeArea(Object.values(placed), safe), view.tile, view.zoomed);
      const bounds = scrollBounds(boardRect(view, level.width, level.height), area);
      // Nouvelle mise en page (rotation, « Vue ») : la caméra se pose tout de suite sur le perso.
      const focus = this.spectator ? null : this.board.focusPoint(this.session.localPlayer);
      const start = !focus
        ? centerOn({ x: 0, y: 0 }, { x: 0, y: 0, w: 0, h: 0 }, bounds)
        : view.zoomed
          ? centerOn(focus, zone, bounds)
          : followTarget({ x: 0, y: 0 }, focus, zone, bounds);
      this.camera = { zoomed: view.zoomed, bounds, zone, target: start, cur: start };
    } else {
      const lay = computeBoardLayout(area.w, area.y + area.h, level.width, level.height, area.y);
      this.board.layout({ ...lay, x: lay.x + area.x });
      this.camera = null;
    }
    this.applyScroll();
    this.hud.layout(width, insets);
    if (placed?.pad) this.controls?.layout(placed.pad);
    this.powerBar?.layout(
      width,
      height,
      hudH,
      placed ? { powers: placed.powers, undo: placed.undo, button: controlSizes(width, height, this.controlSettings.scale).button } : null,
    );
    const small = width < 600;
    this.noticeText?.setPosition(width / 2, hudH + barH + 10).setFontSize(small ? 15 : 18);
    this.votesText?.setPosition(width / 2, hudH + barH + (small ? 46 : 54)).setFontSize(small ? 15 : 18);

    this.pauseButton?.destroy();
    const pause = placed?.pause;
    const size = pause ? pause.w : width < 600 ? 44 : 48;
    const px = pause ? pause.x + size / 2 : 12 + size / 2;
    const py = pause ? pause.y + size / 2 : height - 12 - size / 2;
    this.pauseButton = createButton(this, px, py, size, size, 'II', () => this.openPause(), {
      fontSize: Math.round(size * 0.45),
    })
      .setDepth(60)
      .setVisible(this.dialogKind !== 'editor');
    if (placed) lightOnTouch(this.pauseButton);

    this.viewButton?.destroy();
    this.viewButton = placed?.view ? this.createViewButton(placed.view) : null;
  }

  /** Bouton « Vue » : loupe « − » en vue proche (montre tout le niveau), « + » sinon. */
  private createViewButton(r: Rect): Phaser.GameObjects.Container {
    const d = Math.min(r.w, r.h);
    const bg = this.add.circle(0, 0, d / 2, 0x06101c, 0.78).setStrokeStyle(2, 0xffffff, 0.6);
    const loupe = this.add.graphics();
    drawLoupe(loupe, d, !preferWholeView);
    const button = this.add
      .container(r.x + r.w / 2, r.y + r.h / 2, [bg, loupe])
      .setDepth(60)
      .setVisible(this.dialogKind !== 'editor');
    bg.setInteractive({ useHandCursor: true });
    bg.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, e: Phaser.Types.Input.EventData) => {
      e.stopPropagation();
      if (this.dialogKind !== null) return;
      preferWholeView = !preferWholeView;
      this.relayout();
    });
    lightOnTouch(button, bg);
    return button;
  }

  /** Solo tactile : place du retour arrière gardée si le niveau en a (le plateau ne saute pas au premier ramassé). */
  private reservesUndo(): boolean {
    if (this.online || this.spectator) return false;
    return (this.session.state.players[0]?.undos ?? 0) > 0 || this.session.level.items.some((i) => i.kind === 'retour');
  }

  /** Écran « Commandes tactiles » : les vraies commandes sont cachées pendant qu'on les place. */
  private openControlsEditor(): void {
    if (this.dialogKind === 'editor') return;
    this.closeDialog();
    this.session.setIntent(null);
    this.dialogKind = 'editor';
    this.controls?.setPadVisible(false);
    this.powerBar?.setVisible(false);
    this.pauseButton?.setVisible(false);
    this.viewButton?.setVisible(false);
    this.editor = new ControlsEditor(this, {
      onClose: () => {
        this.editor = null;
        this.dialogKind = null;
        this.controlSettings = loadControls();
        this.controls?.setMode(this.controlSettings.mode);
        this.controls?.setPadVisible(true);
        this.powerBar?.setVisible(true);
        this.relayout();
        if (this.ended) return this.showEndDialog();
        if (this.online) this.openOnlineMenu();
        else this.openPause();
      },
    });
  }

  private showDialog(kind: DialogKind, dialog: Dialog): void {
    this.dialog?.destroy();
    this.dialog = dialog;
    this.dialogKind = kind;
  }

  private closeDialog(): void {
    this.dialog?.destroy();
    this.dialog = null;
    this.dialogKind = null;
  }

  /** Manette : Start = pause (comme Échap), A = bouton principal de la fenêtre, B = retour. */
  private onPadButton(button: PadButton): void {
    if (this.dialogKind === 'editor') return;
    if (button === 'start') this.onEscape();
    else if (button === 'a') this.dialog?.activatePrimary();
    else if (this.dialogKind === 'pause') this.resume();
    else if (this.dialogKind === 'menu') this.closeDialog();
  }

  private onEscape(): void {
    if (this.dialogKind === 'pause') this.resume();
    else if (this.dialogKind === 'menu') this.closeDialog();
    else if (this.dialogKind === null) this.openPause();
  }

  private autoPause(): void {
    if (this.dialogKind === null) this.openPause();
  }

  private openPause(): void {
    if (this.online) return this.openOnlineMenu();
    if (this.dialogKind !== null || this.session.state.status !== 'playing') return;
    this.session.setIntent(null);
    this.showDialog(
      'pause',
      new Dialog(this, {
        title: 'Pause',
        buttons: [
          { label: 'Reprendre', onClick: () => this.resume() },
          { label: 'Recommencer', onClick: () => this.restart() },
          ...(this.controls?.touch ? [{ label: 'Commandes tactiles', onClick: () => this.openControlsEditor() }] : []),
          { label: 'Quitter', onClick: () => this.scene.start('menu') },
        ],
      }),
    );
  }

  private resume(): void {
    if (this.dialogKind === 'pause') this.closeDialog();
  }

  private onWon(): void {
    const mainLevels = getLevelSet().main;
    if (this.online) {
      this.ended = 'won';
      // Seuls les niveaux principaux comptent pour la progression ; un spectateur n'a rien gagné.
      if (!this.spectator && this.levelId.startsWith('main/')) {
        const saved = recordWin(loadSave(), this.levelId, mainLevels.length);
        writeSave(saved);
        this.hud.setScore(saved.score);
      }
      this.votesText?.setVisible(false);
      this.showEndDialog();
      return;
    }
    const saved = recordWin(loadSave(), this.levelId, mainLevels.length);
    writeSave(saved);
    this.hud.setScore(saved.score);

    const index = mainLevels.findIndex((l) => l.id === this.levelId);
    const next = index >= 0 ? mainLevels[index + 1] : undefined;
    this.showDialog(
      'end',
      new Dialog(this, {
        title: 'Victoire !',
        buttons: [
          {
            label: 'Niveau suivant',
            onClick: () =>
              next ? this.scene.start('game', { levelId: next.id }) : this.scene.start('picker', { world: 6 }),
          },
          { label: 'Menu', onClick: () => this.scene.start('menu') },
        ],
      }),
    );
  }

  private onLost(reason: LostReason, cause: DeathCause | null): void {
    if (this.online) {
      this.ended = 'lost';
      this.votesText?.setVisible(false);
      this.showEndDialog();
      return;
    }
    const show = (): void =>
      this.showDialog(
        'end',
        new Dialog(this, {
          title: lostTitle(reason, cause),
          titleColor: '#ff5c5c',
          ...(reason === 'death' ? { message: 'On recommence…' } : {}),
          buttons: [
            { label: 'Recommencer', onClick: () => this.restart() },
            { label: 'Menu', onClick: () => this.scene.start('menu') },
          ],
        }),
      );
    if (reason !== 'death') return show();
    // Mort en solo : on voit l'animation, puis l'écran, puis le niveau repart tout seul.
    this.clearDeathTimers();
    this.deathTimers.push(
      this.time.delayedCall(DEATH_SCREEN_DELAY_MS, () => {
        if (this.dialogKind === null && this.session.state.status === 'lost') show();
      }),
      this.time.delayedCall(DEATH_SCREEN_DELAY_MS + DEATH_RESTART_MS, () => {
        if (this.dialogKind === 'end' && this.session.state.status === 'lost') this.restart();
      }),
    );
  }

  private clearDeathTimers(): void {
    for (const t of this.deathTimers) t.remove();
    this.deathTimers = [];
  }

  /** Raccourci R : seulement en cours de partie (sans boîte de dialogue ouverte). */
  private quickRestart(): void {
    if (this.dialogKind === null) this.restart();
  }

  private restart(): void {
    this.clearDeathTimers();
    this.closeDialog();
    // En ligne, recommencer est un vote ; un spectateur ne vote pas.
    if (this.online && (this.spectator || this.ended)) return;
    this.session.restart();
  }

  private cleanup(): void {
    this.clearDeathTimers();
    this.editor?.destroy();
    this.editor = null;
    this.unlockBanner?.destroy();
    this.unlockBanner = null;
    this.powerBar?.destroy();
    this.powerBar = null;
    for (const off of this.onlineOffs) off();
    this.onlineOffs = [];
    this.noticeTimer?.remove();
    this.noticeTimer = null;
    this.noticeText?.destroy();
    this.votesText?.destroy();
    this.noticeText = null;
    this.votesText = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.scale.off(Phaser.Scale.Events.RESIZE, this.relayout, this);
    this.game.events.off(Phaser.Core.Events.BLUR, this.autoPause, this);
    this.game.events.off(Phaser.Core.Events.HIDDEN, this.autoPause, this);
    this.input.keyboard?.off('keydown-R', this.quickRestart, this);
    this.input.keyboard?.off('keydown-ESC', this.onEscape, this);
    this.closeDialog();
    this.controls?.destroy();
    this.controls = null;
    this.viewButton?.destroy();
    this.viewButton = null;
    this.camera = null;
    this.cameras.main.setScroll(0, 0);
    this.stopScreenSpace?.();
    this.stopScreenSpace = null;
    this.hud.destroy();
    this.board.destroy();
    this.session.dispose();
  }
}

/**
 * Bouton posé sur le plateau (écran tactile) : léger au repos, plein sous le doigt.
 * `hit` : l'objet interactif (par défaut, le fond du bouton créé par createButton).
 */
function lightOnTouch(button: Phaser.GameObjects.Container, hit?: Phaser.GameObjects.GameObject): void {
  const target = hit ?? button.list[0];
  button.setAlpha(IDLE_ALPHA);
  target?.on('pointerdown', () => button.setAlpha(1));
  target?.on('pointerup', () => button.setAlpha(IDLE_ALPHA));
  target?.on('pointerout', () => button.setAlpha(IDLE_ALPHA));
}
