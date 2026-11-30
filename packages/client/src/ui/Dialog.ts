// Éléments d'interface réutilisables : bouton et boîte de dialogue modale.

import * as Phaser from 'phaser';

export const FONT = 'Segoe UI, Arial, sans-serif';
export const ACCENT = '#ffd15c';

export interface ButtonOptions {
  enabled?: boolean;
  fontSize?: number;
  fill?: number;
  textColor?: string;
}

/** Bouton rectangulaire centré en (x, y). Désactivé : grisé et sans réaction. */
export function createButton(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  onClick: () => void,
  opts: ButtonOptions = {},
): Phaser.GameObjects.Container {
  const enabled = opts.enabled ?? true;
  const fill = opts.fill ?? 0x1d3a5c;
  const bg = scene.add
    .rectangle(0, 0, w, h, fill, enabled ? 0.95 : 0.45)
    .setStrokeStyle(2, 0xffffff, enabled ? 0.55 : 0.2);
  const text = scene.add
    .text(0, 0, label, {
      fontFamily: FONT,
      fontStyle: 'bold',
      fontSize: `${opts.fontSize ?? Math.round(h * 0.42)}px`,
      color: opts.textColor ?? (enabled ? '#ffffff' : '#7d8da0'),
      align: 'center',
    })
    .setOrigin(0.5);
  const button = scene.add.container(x, y, [bg, text]).setSize(w, h);
  if (enabled) {
    bg.setInteractive({ useHandCursor: true });
    bg.on('pointerover', () => bg.setFillStyle(fill, 1).setStrokeStyle(2, 0xffd15c, 1));
    bg.on('pointerout', () => bg.setFillStyle(fill, 0.95).setStrokeStyle(2, 0xffffff, 0.55));
    bg.on('pointerup', onClick);
  }
  return button;
}

export interface DialogButton {
  label: string;
  onClick: () => void;
}

export interface DialogOptions {
  title: string;
  titleColor?: string;
  message?: string;
  buttons: DialogButton[];
}

/** Boîte modale : assombrit l'écran, bloque les clics en dessous, boutons empilés. */
export class Dialog {
  private root: Phaser.GameObjects.Container | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly options: DialogOptions,
  ) {
    scene.scale.on(Phaser.Scale.Events.RESIZE, this.build, this);
    this.build();
  }

  private build(): void {
    this.root?.destroy();
    const { scene, options } = this;
    const { width, height } = scene.scale;
    const panelW = Math.min(420, width - 32);
    const btnH = Math.max(44, Math.min(56, height * 0.08));
    const gap = 12;
    const titleSize = Math.round(Math.max(28, Math.min(48, width * 0.07)));
    const msgSize = Math.round(Math.max(14, Math.min(20, width * 0.035)));
    const hasMsg = !!options.message;
    const panelH =
      28 + titleSize + (hasMsg ? msgSize * 1.6 + 8 : 0) + 24 + options.buttons.length * (btnH + gap) + 12;

    const shade = scene.add.rectangle(0, 0, width, height, 0x000000, 0.55).setOrigin(0).setInteractive();
    const panel = scene.add
      .rectangle(width / 2, height / 2, panelW, panelH, 0x10233a, 0.96)
      .setStrokeStyle(3, 0xffffff, 0.5);
    const items: Phaser.GameObjects.GameObject[] = [shade, panel];
    let y = height / 2 - panelH / 2 + 28 + titleSize / 2;
    const title = scene.add
      .text(width / 2, y, options.title, {
        fontFamily: FONT,
        fontStyle: 'bold',
        fontSize: `${titleSize}px`,
        color: options.titleColor ?? ACCENT,
      })
      .setOrigin(0.5);
    // Titre long (« Tu es tombé dans la lave ») : réduit pour tenir dans la boîte.
    title.setScale(Math.min(1, (panelW - 32) / Math.max(1, title.width)));
    items.push(title);
    y += titleSize / 2;
    if (hasMsg) {
      y += 8 + msgSize * 0.8;
      items.push(
        scene.add
          .text(width / 2, y, options.message!, {
            fontFamily: FONT,
            fontSize: `${msgSize}px`,
            color: '#c9d6e4',
            align: 'center',
            wordWrap: { width: panelW - 32 },
          })
          .setOrigin(0.5),
      );
      y += msgSize * 0.8;
    }
    y += 24 + btnH / 2;
    for (const b of options.buttons) {
      items.push(createButton(scene, width / 2, y, panelW - 48, btnH, b.label, b.onClick));
      y += btnH + gap;
    }
    this.root = scene.add.container(0, 0, items).setDepth(200);
  }

  /** Bouton principal (le premier) : validé à la manette avec A. */
  activatePrimary(): void {
    this.options.buttons[0]?.onClick();
  }

  destroy(): void {
    this.scene.scale.off(Phaser.Scale.Events.RESIZE, this.build, this);
    this.root?.destroy();
    this.root = null;
  }
}
