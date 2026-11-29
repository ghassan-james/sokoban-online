// Salle d'attente : code et lien d'invitation, joueurs, choix du niveau (hôte) et lancement.
// La salle (RoomLink) reste ouverte entre cette scène et la partie.

import * as Phaser from 'phaser';
import { COOP_DEFAULT_TIME_LIMIT_SEC } from '@sokoban/core';
import type { AvatarConfig, ErrorMessage, LevelMessage, LobbyMessage } from '@sokoban/core';
import { CELL_H, CELL_W } from '../avatar/parts';
import { avatarTexture, ensureAvatarTextures } from '../avatar/textures';
import { hasLevel, getLevel, getLevelSet } from '../levels';
import { CONNECTION_LOST, coopTimeLabel, roomLink } from '../net';
import { playerColorCss } from '../render/BoardView';
import { loadSave } from '../save';
import { lobbyOrder, type RoomLink } from '../session/RoomLink';
import { BACKGROUND_KEY } from '../themes';
import { ACCENT, createButton, FONT } from '../ui/Dialog';
import { DomForm, type DomOption } from '../ui/DomForm';
import type { GameSceneData } from './GameScene';

const MIN_PLAYERS = 2;
const NOTICE_MS = 4000;
const MUTED = '#c9d6e4';
const DANGER = '#ff7b7b';

export interface LobbySceneData {
  link: RoomLink;
  /** Fin de la partie précédente, affichée en tête de la salle. */
  result?: 'won' | 'lost';
}

export class LobbyScene extends Phaser.Scene {
  private link!: RoomLink;
  private result: 'won' | 'lost' | null = null;
  private form: DomForm | null = null;
  private notice: { text: string; color: string } | null = null;
  private noticeTimer: Phaser.Time.TimerEvent | null = null;
  private offs: (() => void)[] = [];
  private leaving = false;

  constructor() {
    super('lobby');
  }

  init(data: LobbySceneData): void {
    this.link = data.link;
    this.result = data.result ?? null;
    this.form = null;
    this.notice = null;
    this.noticeTimer = null;
    this.offs = [];
    this.leaving = false;
  }

  create(): void {
    const link = this.link;
    this.offs.push(
      link.onMessage('lobby', () => this.build()),
      link.onMessage('level', (msg: LevelMessage) => this.startGame(msg)),
      link.onMessage('error', (msg: ErrorMessage) => this.showNotice(msg.message, DANGER)),
      link.onConnection((up) => this.showNotice(up ? 'Reconnecté' : 'Connexion perdue, reconnexion…', up ? MUTED : DANGER)),
      link.onClosed(() => this.toMenu(CONNECTION_LOST)),
    );
    this.scale.on(Phaser.Scale.Events.RESIZE, this.build, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
    if (link.closed) {
      this.toMenu(CONNECTION_LOST);
      return;
    }
    // Partie relancée pendant le changement de scène : on la rejoint tout de suite.
    if (link.phase === 'playing' && link.level) {
      this.startGame(link.level);
      return;
    }
    this.build();
  }

  private get lobby(): LobbyMessage | null {
    return this.link.lobby;
  }

  private get isHost(): boolean {
    const l = this.lobby;
    return !!l && l.hostIndex === l.yourIndex;
  }

  private build(): void {
    if (this.leaving) return;
    this.children.removeAll(true);
    const { width, height } = this.scale;
    const bg = this.add.image(width / 2, height / 2, BACKGROUND_KEY).setDepth(-10);
    const src = bg.texture.getSourceImage();
    bg.setScale(Math.max(width / src.width, height / src.height));
    this.add.rectangle(0, 0, width, height, 0x06101c, 0.7).setOrigin(0).setDepth(-9);

    const lobby = this.lobby;
    const small = width < 600;
    const colW = Math.min(440, width - 32);
    const cx = width / 2;
    const btnH = small ? 44 : 50;
    let y = small ? 26 : 40;

    const text = (x: number, ty: number, s: string, size: number, color = '#ffffff', bold = false) =>
      this.add
        .text(x, ty, s, { fontFamily: FONT, fontSize: `${size}px`, color, fontStyle: bold ? 'bold' : 'normal' })
        .setOrigin(0.5);

    text(cx, y, "Salle d'attente", small ? 20 : 24, MUTED);
    y += small ? 40 : 52;
    const codeSize = Math.round(Math.max(40, Math.min(76, width * 0.12)));
    this.add
      .text(cx, y, this.link.code, {
        fontFamily: FONT,
        fontStyle: 'bold',
        fontSize: `${codeSize}px`,
        color: ACCENT,
        stroke: '#000000',
        strokeThickness: Math.round(codeSize / 10),
      })
      .setOrigin(0.5)
      .setLetterSpacing(Math.round(codeSize * 0.12));
    y += codeSize * 0.5 + btnH / 2 + 10;
    createButton(this, cx, y, Math.min(260, colW), btnH, 'Copier le lien', () => this.copyLink(), {
      fontSize: small ? 17 : 19,
    });
    y += btnH / 2 + 22;

    if (this.result) {
      text(cx, y, this.result === 'won' ? 'Victoire !' : 'Temps écoulé', small ? 22 : 26, this.result === 'won' ? ACCENT : DANGER, true);
      y += small ? 32 : 38;
    }

    if (!lobby) {
      text(cx, y + 20, 'Connexion à la salle…', 18);
      this.buildFooter(height, colW, btnH);
      return;
    }

    // Joueurs : connectés dans l'ordre de la partie (donc avec leur couleur en jeu), puis absents.
    const order = lobbyOrder(lobby);
    const absent = lobby.players.filter((p) => !p.connected);
    const rowH = small ? 30 : 36;
    const fontSize = small ? 17 : 20;
    const left = cx - colW / 2 + 12;
    text(cx, y, `Joueurs (${order.length}/${lobby.size})`, small ? 16 : 18, MUTED);
    y += rowH;
    // Portrait de chaque joueur (ses images de jeu sont préparées dès la salle d'attente).
    const portraitW = ((rowH - 2) * CELL_W) / CELL_H;
    const row = (label: string, color: number | null, textColor: string, avatar?: AvatarConfig): void => {
      if (color !== null) this.add.rectangle(left + 9, y, 18, 18, color).setStrokeStyle(2, 0x000000, 0.6);
      let textX = left + 30;
      const key = avatar ? avatarTexture(this.textures, avatar, 'down', 'stand') : null;
      if (key) {
        this.add.image(textX + portraitW / 2, y + (rowH - 2) / 2, key).setOrigin(0.5, 1).setDisplaySize(portraitW, rowH - 2);
        textX += portraitW + 8;
      }
      this.add
        .text(textX, y, label, { fontFamily: FONT, fontSize: `${fontSize}px`, color: textColor })
        .setOrigin(0, 0.5);
      y += rowH;
    };
    order.forEach((p, i) => {
      const tags = [p.index === lobby.hostIndex ? 'hôte' : '', p.index === lobby.yourIndex ? 'toi' : ''].filter(Boolean);
      const color = Number.parseInt(playerColorCss(i).slice(1), 16);
      row(tags.length ? `${p.name} (${tags.join(', ')})` : p.name, color, '#ffffff', p.avatar);
    });
    for (const p of absent) row(`${p.name} (reconnexion…)`, 0x555555, MUTED, p.avatar);
    this.preloadAvatars(lobby);
    for (let i = order.length + absent.length; i < lobby.size; i++) row("En attente d'un joueur…", null, MUTED);

    y += 6;
    const levelName = hasLevel(lobby.levelId) ? getLevel(lobby.levelId).name : lobby.levelId;
    this.add
      .text(cx, y, `Niveau : ${levelName}`, {
        fontFamily: FONT,
        fontSize: `${small ? 17 : 20}px`,
        color: '#ffffff',
        align: 'center',
        wordWrap: { width: colW },
      })
      .setOrigin(0.5);
    this.add
      .text(cx, y + rowH * 0.9, `Temps : ${coopTimeLabel(lobby.timeLimitSec ?? COOP_DEFAULT_TIME_LIMIT_SEC)}`, {
        fontFamily: FONT,
        fontSize: `${small ? 15 : 17}px`,
        color: MUTED,
      })
      .setOrigin(0.5);
    y += rowH * 1.8;

    if (this.isHost) {
      createButton(this, cx, y, colW, btnH, 'Choisir le niveau', () => this.openLevelChoice(), { fontSize: small ? 17 : 19 });
      y += btnH + 10;
      const ready = order.length >= MIN_PLAYERS;
      createButton(this, cx, y, colW, btnH, ready ? 'Lancer' : 'Lancer (2 joueurs minimum)', () => this.start(), {
        enabled: ready,
        fill: 0x2f6b3a,
        fontSize: ready ? (small ? 20 : 22) : small ? 15 : 17,
      });
      y += btnH / 2 + 18;
    } else {
      text(cx, y, "En attente de l'hôte…", small ? 17 : 19, MUTED);
      y += rowH;
    }

    if (this.notice) {
      this.add
        .text(cx, y, this.notice.text, {
          fontFamily: FONT,
          fontSize: `${small ? 16 : 18}px`,
          color: this.notice.color,
          align: 'center',
          wordWrap: { width: colW },
        })
        .setOrigin(0.5, 0);
    }
    this.buildFooter(height, colW, btnH);
  }

  private buildFooter(height: number, colW: number, btnH: number): void {
    const { width } = this.scale;
    createButton(this, width / 2, height - 16 - btnH / 2, Math.min(260, colW), btnH, 'Quitter la salle', () => this.quit(), {
      fontSize: width < 600 ? 17 : 19,
    });
  }

  /** Prépare les images de jeu des joueurs ; la liste est redessinée quand elles arrivent. */
  private preloadAvatars(lobby: LobbyMessage): void {
    for (const p of lobby.players) {
      if (!p.avatar) continue; // serveur d'une version sans avatars
      void ensureAvatarTextures(this.textures, p.avatar).then((created) => {
        if (created && !this.leaving && this.scene.isActive()) this.build();
      });
    }
  }

  // --- Actions -------------------------------------------------------------------

  private copyLink(): void {
    const url = roomLink(window.location.origin, import.meta.env.BASE_URL, this.link.code);
    const fallback = (): void => this.showLinkForm(url);
    try {
      if (!navigator.clipboard) return fallback();
      navigator.clipboard.writeText(url).then(() => this.showNotice('Lien copié !', ACCENT), fallback);
    } catch {
      fallback();
    }
  }

  /** Presse-papiers indisponible (http, ancien navigateur) : le lien est affiché à copier à la main. */
  private showLinkForm(url: string): void {
    this.form?.destroy();
    this.form = new DomForm({
      title: 'Lien de la salle',
      fields: [{ kind: 'text', name: 'lien', label: 'Copie ce lien et envoie-le :', value: url }],
      submitLabel: 'Fermer',
      onSubmit: () => this.closeForm(),
    });
  }

  private openLevelChoice(): void {
    const lobby = this.lobby;
    if (!lobby || this.form) return;
    const players = lobbyOrder(lobby).length;
    const set = getLevelSet();
    const unlocked = loadSave().unlockedMain;
    const option = (id: string, name: string, starts: number): DomOption => ({
      value: id,
      label: starts < players ? `${name} (${starts} départ${starts > 1 ? 's' : ''})` : name,
    });
    const options: DomOption[] = [
      ...set.coop.map((l) => option(l.id, l.name, l.starts.length)),
      ...set.main.slice(0, unlocked).map((l) => option(l.id, l.name, l.starts.length)),
    ];
    this.form = new DomForm({
      title: 'Choisir le niveau',
      fields: [{ kind: 'select', name: 'niveau', label: 'Niveaux coop et niveaux débloqués', options, value: lobby.levelId }],
      submitLabel: 'Valider',
      cancelLabel: 'Annuler',
      onSubmit: (v) => {
        if (v.niveau) this.link.send('chooseLevel', { levelId: v.niveau });
        this.closeForm();
      },
      onCancel: () => this.closeForm(),
    });
  }

  private start(): void {
    this.link.send('start', {});
  }

  private startGame(level: LevelMessage): void {
    if (this.leaving) return;
    this.leaving = true;
    const data: GameSceneData = { levelId: level.levelId, online: { link: this.link, level } };
    this.scene.start('game', data);
  }

  private quit(): void {
    if (this.leaving) return;
    this.leaving = true;
    void this.link.leave();
    this.scene.start('menu');
  }

  private toMenu(message: string): void {
    if (this.leaving) return;
    this.leaving = true;
    this.scene.start('menu', { message });
  }

  private showNotice(text: string, color: string): void {
    this.notice = { text, color };
    this.noticeTimer?.remove();
    this.noticeTimer = this.time.delayedCall(NOTICE_MS, () => {
      this.notice = null;
      this.build();
    });
    this.build();
  }

  private closeForm(): void {
    this.form?.destroy();
    this.form = null;
  }

  private cleanup(): void {
    for (const off of this.offs) off();
    this.offs = [];
    this.scale.off(Phaser.Scale.Events.RESIZE, this.build, this);
    this.noticeTimer?.remove();
    this.noticeTimer = null;
    this.closeForm();
  }
}
