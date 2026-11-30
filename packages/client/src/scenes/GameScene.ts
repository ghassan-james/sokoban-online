// Partie : plateau, barre du haut, entrées et fins de niveau.
// Solo (LocalSession) : pause qui fige le temps, dialogues de fin.
// En ligne (RemoteSession) : le serveur fait foi ; Échap ouvre un menu sans figer le temps,
// votes et bandeaux d'information. En fin de partie, une boîte reste affichée : l'hôte relance
// (le serveur a déjà présélectionné le niveau suivant) ou va choisir un niveau, les autres
// attendent ; un nouveau 'level' fait entrer tout le monde dans la partie suivante.

import * as Phaser from 'phaser';
import { AVATAR_PRESETS, DEFAULT_AVATAR, nextLevelId, parsePowers, unlockedPowers } from '@sokoban/core';
import type { AvatarConfig, ErrorMessage, GameEvent, GameState, LevelMessage, VotesMessage } from '@sokoban/core';
import { dpadReserve, InputController, type PadButton } from '../input';
import { computeBoardLayout } from '../layout';
import { getLevel, getLevelSet, hasLevel } from '../levels';
import { CONNECTION_LOST } from '../net';
import { loadAvatar } from '../avatar/storage';
import { avatarTexture, ensureAvatarTextures } from '../avatar/textures';
import { BoardView, defaultPlayerTexture } from '../render/BoardView';
import { loadSave, recordWin, writeSave } from '../save';
import { endChoices, ignoreOnlineError, keepEndError } from '../session/endChoices';
import { gateIntent } from '../session/intentGate';
import { LocalSession } from '../session/LocalSession';
import { INTERPOLATION_DELAY_MS, RemoteSession } from '../session/RemoteSession';
import { gamePlayerAvatars, gamePlayerNames, lobbyOrder, type RoomLink } from '../session/RoomLink';
import type { Session } from '../session/Session';
import { BACKGROUND_KEY } from '../themes';
import { createButton, Dialog, FONT } from '../ui/Dialog';
import { Hud, hudHeight } from '../ui/Hud';
import type { LobbySceneData } from './LobbyScene';

export interface GameSceneData {
  levelId: string;
  /** Partie en ligne : salle ouverte et message 'level' reçu du serveur. */
  online?: { link: RoomLink; level: LevelMessage };
}

type DialogKind = 'pause' | 'end' | 'menu';

const SPECTATOR_TEXT = 'Spectateur — tu rejoindras au prochain redémarrage';
const DANGER = '#ff7b7b';

export class GameScene extends Phaser.Scene {
  private levelId = '';
  private session!: Session;
  private background!: Phaser.GameObjects.Image;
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
  private noticeText: Phaser.GameObjects.Text | null = null;
  private votesText: Phaser.GameObjects.Text | null = null;
  private noticeTimer: Phaser.Time.TimerEvent | null = null;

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
    this.onlineOffs = [];
    this.noticeTimer = null;
    this.noticeText = null;
    this.votesText = null;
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
    this.background = this.add.image(0, 0, BACKGROUND_KEY).setDepth(-10);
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
        );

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
  }

  /** Horloge du rendu : celle de la session en ligne (othersView, prédiction), sinon performance.now(). */
  private now(): number {
    return this.session instanceof RemoteSession ? this.session.now() : performance.now();
  }

  override update(_time: number, delta: number): void {
    // La manette est lue même en pause (Start, A et B y répondent).
    this.controls?.update();
    if (this.dialogKind !== 'pause') this.session.update(delta);
    const now = this.now();
    if (this.session instanceof RemoteSession) this.board.setExternalPositions(this.session.othersView(now));
    this.board.update(now);
  }

  private handleChange(state: GameState, events: GameEvent[]): void {
    // tick 0 = état initial (restart) : on replace sans animation. En ligne, le premier état
    // reçu (ex. après une reconnexion en pleine partie) est aussi posé sans animation.
    this.board.sync(state, state.tick > 0 && !this.firstSync, events, this.now());
    this.firstSync = false;
    this.hud.update(this.session.serverState);
    for (const e of events) {
      if (e.type === 'won') this.onWon();
      // « Pas assez de joueurs » : le serveur annonce le redémarrage (message notEnoughPlayers).
      else if (e.type === 'lost' && e.reason !== 'notEnoughPlayers') this.onLost();
    }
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
      { label: 'Quitter la salle', onClick: () => this.quitRoom() },
    ];
    this.showDialog('menu', new Dialog(this, { title: 'Menu', buttons }));
  }

  /** Calcule la place du plateau pour la taille actuelle de la fenêtre et repositionne tout. */
  private relayout(): void {
    const { width, height } = this.scale;
    this.cameras.main.setSize(width, height);

    // Fond « cover » : remplit l'écran sans se déformer.
    const src = this.background.texture.getSourceImage();
    this.background
      .setPosition(width / 2, height / 2)
      .setScale(Math.max(width / src.width, height / src.height));

    const hudH = hudHeight(width);
    // Sur écran tactile, on laisse la place de la croix (en bas en portrait, à droite en paysage).
    let boardW = width;
    let boardH = height;
    if (this.controls?.touch) {
      if (height >= width) boardH -= dpadReserve(width, height);
      else boardW -= dpadReserve(width, height);
    }
    const { level } = this.session;
    this.board.layout(computeBoardLayout(boardW, boardH, level.width, level.height, hudH));
    this.hud.layout(width);
    this.controls?.layout(width, height);
    const small = width < 600;
    this.noticeText?.setPosition(width / 2, hudH + 10).setFontSize(small ? 15 : 18);
    this.votesText?.setPosition(width / 2, hudH + (small ? 46 : 54)).setFontSize(small ? 15 : 18);

    this.pauseButton?.destroy();
    const size = width < 600 ? 44 : 48;
    this.pauseButton = createButton(this, 12 + size / 2, height - 12 - size / 2, size, size, 'II', () => this.openPause(), {
      fontSize: Math.round(size * 0.45),
    }).setDepth(60);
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

  private onLost(): void {
    if (this.online) {
      this.ended = 'lost';
      this.votesText?.setVisible(false);
      this.showEndDialog();
      return;
    }
    this.showDialog(
      'end',
      new Dialog(this, {
        title: 'Temps écoulé',
        titleColor: '#ff5c5c',
        buttons: [
          { label: 'Recommencer', onClick: () => this.restart() },
          { label: 'Menu', onClick: () => this.scene.start('menu') },
        ],
      }),
    );
  }

  /** Raccourci R : seulement en cours de partie (sans boîte de dialogue ouverte). */
  private quickRestart(): void {
    if (this.dialogKind === null) this.restart();
  }

  private restart(): void {
    this.closeDialog();
    // En ligne, recommencer est un vote ; un spectateur ne vote pas.
    if (this.online && (this.spectator || this.ended)) return;
    this.session.restart();
  }

  private cleanup(): void {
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
    this.hud.destroy();
    this.board.destroy();
    this.session.dispose();
  }
}
