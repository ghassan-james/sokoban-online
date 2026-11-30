// Menu d'accueil : Solo, salles en ligne (créer / rejoindre), « Mon personnage », « Réglages »
// (commandes tactiles) et réglage du chrono.
// `?salle=CODE` dans l'URL ouvre directement « Rejoindre » avec ce code.

import * as Phaser from 'phaser';
import type { Room } from '@colyseus/sdk';
import { COOP_TIME_CHOICES_SEC, MAX_NAME_LENGTH, ROOM_CODE_LENGTH } from '@sokoban/core';
import { codeFromUrl, coopTimeLabel, coopTimeValue, createRoom, joinRoom, loadCoopTime, loadPseudo, parseCoopTimeValue, saveCoopTime, savePseudo } from '../net';
import { loadAvatar } from '../avatar/storage';
import { ensureAvatarTextures } from '../avatar/textures';
import { RoomLink } from '../session/RoomLink';
import { DomForm } from '../ui/DomForm';
import { loadSave, MAX_TIME_SEC, MIN_TIME_SEC, writeSave } from '../save';
import type { SaveData } from '../save';
import { Backdrop } from '../render/Backdrop';
import { menuWorld } from '../themes';
import { ControlsEditor } from '../ui/ControlsEditor';
import { ACCENT, createButton, FONT } from '../ui/Dialog';
import { formatClock } from '../ui/Hud';

const TIME_STEP_SEC = 30;
const CONNECTING = 'Connexion au serveur…';

/** L'URL `?salle=` n'est utilisée qu'au premier affichage du menu. */
let urlCodeHandled = false;

export interface MenuSceneData {
  /** Message à afficher en arrivant (ex. salle fermée). */
  message?: string;
}

/** Valeur du sélecteur de temps : les secondes, ou « none » pour « Sans limite ». */
export class MenuScene extends Phaser.Scene {
  private save!: SaveData;
  private notice: string | null = null;
  private form: DomForm | null = null;
  /** Incrémenté à chaque connexion lancée ou abandonnée : une réponse périmée est ignorée. */
  private attempt = 0;
  private editor: ControlsEditor | null = null;
  private backdrop: Backdrop | null = null;

  constructor() {
    super('menu');
  }

  init(data?: MenuSceneData): void {
    this.save = loadSave();
    this.notice = data?.message ?? null;
    this.form = null;
    this.editor = null;
  }

  create(): void {
    this.scale.on(Phaser.Scale.Events.RESIZE, this.build, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.build, this);
      this.closeForm();
      this.editor?.destroy();
      this.editor = null;
    });
    this.build();
    // Son personnage est dessiné dès le menu : il est prêt quand la partie commence.
    const avatar = loadAvatar();
    if (avatar) void ensureAvatarTextures(this.textures, avatar);

    const urlCode = urlCodeHandled ? null : codeFromUrl(window.location.search);
    urlCodeHandled = true;
    if (this.notice) this.openNotice(this.notice);
    else if (urlCode) this.openJoin(urlCode);
  }

  private build(): void {
    this.children.removeAll(true);
    const { width, height } = this.scale;
    this.backdrop?.destroy();
    this.backdrop = new Backdrop(this, menuWorld(this.save));

    // Écran bas (téléphone en paysage) : titre plus petit et plus haut pour que tout tienne.
    const short = height < 520;
    const titleSize = Math.round(Math.max(28, Math.min(84, width * 0.09, short ? height * 0.12 : 84)));
    const titleY = short ? 10 + titleSize / 2 : height * 0.18;
    this.add
      .text(width / 2, titleY, 'Sokoban Arcade', {
        fontFamily: FONT,
        fontStyle: 'bold',
        fontSize: `${titleSize}px`,
        color: ACCENT,
        stroke: '#000000',
        strokeThickness: Math.round(titleSize / 8),
      })
      .setOrigin(0.5);

    const btnW = Math.min(360, width - 48);
    const btnH = Math.round(Math.max(40, Math.min(60, height * 0.08)));
    const step = btnH * 1.25;
    // Quatre boutons et le réglage du chrono : on remonte la colonne si l'écran est bas.
    const needed = 3 * step + btnH * 1.6 + 56;
    let y = Math.max(titleY + titleSize * 0.5 + btnH * 0.7, Math.min(height * 0.38, height - needed));
    createButton(this, width / 2, y, btnW, btnH, 'Solo', () => this.openSolo());
    y += step;
    createButton(this, width / 2, y, btnW, btnH, 'Créer une salle', () => this.openCreate());
    y += step;
    createButton(this, width / 2, y, btnW, btnH, 'Rejoindre', () => this.openJoin(''));
    y += step;
    // « Mon personnage » et « Réglages » partagent une ligne : le menu tient sur un téléphone en paysage.
    const halfW = (btnW - 12) / 2;
    const small = halfW < 150;
    const halfFont = Math.round(Math.min(btnH * 0.4, halfW * (small ? 0.13 : 0.112)));
    createButton(this, width / 2 - halfW / 2 - 6, y, halfW, btnH, small ? 'Personnage' : 'Mon personnage', () => this.openAvatar(), {
      fontSize: halfFont,
    });
    createButton(this, width / 2 + halfW / 2 + 6, y, halfW, btnH, 'Réglages', () => this.openSettings(), {
      fontSize: halfFont,
    });
    y += btnH * 1.6;
    this.buildSlider(width / 2, y, btnW);
  }

  /** Réglages : commandes tactiles (joystick ou flèches, taille, placement). */
  private openSettings(): void {
    if (this.form || this.editor) return;
    this.editor = new ControlsEditor(this, { onClose: () => (this.editor = null) });
  }

  private openAvatar(): void {
    if (this.form) return;
    this.scene.start('avatar');
  }

  private openSolo(): void {
    const world = Math.min(6, Math.floor((this.save.unlockedMain - 1) / 20));
    this.scene.start('picker', { world });
  }

  // --- Salles en ligne ---------------------------------------------------------

  private showForm(form: DomForm): void {
    this.closeForm();
    this.form = form;
  }

  private closeForm(): void {
    this.attempt++;
    this.form?.destroy();
    this.form = null;
  }

  private pseudoField() {
    return {
      kind: 'text' as const,
      name: 'pseudo',
      label: 'Ton pseudo',
      value: loadPseudo(),
      placeholder: 'Joueur',
      maxLength: MAX_NAME_LENGTH,
      autocomplete: 'nickname',
    };
  }

  private openCreate(): void {
    if (this.form) return;
    this.showForm(
      new DomForm({
        title: 'Créer une salle',
        fields: [
          this.pseudoField(),
          {
            kind: 'choice',
            name: 'size',
            label: 'Nombre de joueurs',
            options: ['2', '3', '4'].map((v) => ({ value: v, label: v })),
            value: '2',
          },
          {
            kind: 'select',
            name: 'time',
            label: 'Temps',
            options: COOP_TIME_CHOICES_SEC.map((t) => ({ value: coopTimeValue(t), label: coopTimeLabel(t) })),
            value: coopTimeValue(loadCoopTime()),
          },
        ],
        submitLabel: 'Créer',
        cancelLabel: 'Annuler',
        onSubmit: (v) => {
          const name = v.pseudo ?? '';
          savePseudo(name);
          const n = Number(v.size);
          const size = n === 3 || n === 4 ? n : 2;
          // « Sans limite » vaut null : surtout pas de `?? 600` ici.
          const timeLimitSec = parseCoopTimeValue(v.time);
          saveCoopTime(timeLimitSec);
          const avatar = loadAvatar();
          this.connect(() =>
            createRoom({ size, name, unlockedMain: this.save.unlockedMain, timeLimitSec, ...(avatar ? { avatar } : {}) }),
          );
        },
        onCancel: () => this.closeForm(),
      }),
    );
  }

  private openJoin(code: string): void {
    if (this.form) return;
    this.showForm(
      new DomForm({
        title: 'Rejoindre une salle',
        fields: [
          this.pseudoField(),
          {
            kind: 'text',
            name: 'code',
            label: 'Code de la salle',
            value: code,
            placeholder: 'ABCDE',
            maxLength: ROOM_CODE_LENGTH,
            uppercase: true,
          },
        ],
        submitLabel: 'Rejoindre',
        cancelLabel: 'Annuler',
        onSubmit: (v) => {
          const name = v.pseudo ?? '';
          savePseudo(name);
          const avatar = loadAvatar();
          this.connect(() => joinRoom(v.code ?? '', { name, ...(avatar ? { avatar } : {}) }));
        },
        onCancel: () => this.closeForm(),
      }),
    );
  }

  /** Lance la connexion ; succès → salle d'attente, échec → message dans le formulaire. */
  private connect(open: () => Promise<Room>): void {
    const form = this.form;
    if (!form) return;
    const attempt = ++this.attempt;
    form.setBusy(CONNECTING);
    open().then(
      (room) => {
        if (attempt !== this.attempt) {
          void room.leave().catch(() => {}); // annulé entre-temps
          return;
        }
        const link = new RoomLink(room);
        this.closeForm();
        this.scene.start('lobby', { link });
      },
      (err: unknown) => {
        if (attempt !== this.attempt) return;
        form.setBusy(null);
        form.setError(err instanceof Error ? err.message : String(err));
      },
    );
  }

  private openNotice(message: string): void {
    this.showForm(
      new DomForm({
        title: 'Partie en ligne',
        message,
        submitLabel: 'OK',
        onSubmit: () => this.closeForm(),
      }),
    );
  }

  private buildSlider(cx: number, y: number, w: number): void {
    const label = this.add
      .text(cx, y, '', { fontFamily: FONT, fontSize: '20px', color: '#ffffff', stroke: '#06101c', strokeThickness: 4 })
      .setOrigin(0.5);
    const trackY = y + 34;
    const left = cx - w / 2;
    this.add.rectangle(cx, trackY, w, 8, 0xffffff, 0.3);
    const knob = this.add.circle(0, trackY, 14, 0xffd15c).setStrokeStyle(2, 0x000000, 0.5);
    const steps = (MAX_TIME_SEC - MIN_TIME_SEC) / TIME_STEP_SEC;

    const apply = (sec: number): void => {
      const v = Math.min(MAX_TIME_SEC, Math.max(MIN_TIME_SEC, sec));
      this.save.timeLimitSec = v;
      knob.setX(left + ((v - MIN_TIME_SEC) / (MAX_TIME_SEC - MIN_TIME_SEC)) * w);
      label.setText(`Chrono par niveau : ${formatClock(v)}`);
    };
    const fromPointer = (px: number): void => {
      const ratio = Math.min(1, Math.max(0, (px - left) / w));
      apply(MIN_TIME_SEC + Math.round(ratio * steps) * TIME_STEP_SEC);
      writeSave({ ...loadSave(), timeLimitSec: this.save.timeLimitSec });
    };
    const zone = this.add.rectangle(cx, trackY, w + 28, 48, 0xffffff, 0.001).setInteractive({ useHandCursor: true });
    zone.on('pointerdown', (p: Phaser.Input.Pointer) => fromPointer(p.x));
    zone.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (p.isDown) fromPointer(p.x);
    });
    apply(this.save.timeLimitSec);
  }
}
