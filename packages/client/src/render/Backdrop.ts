// Fond d'écran animé d'un monde (couches peintes par render/decor/backdrop.ts). Chaque couche est
// peinte une fois dans un petit canvas, affichée agrandie sans lissage ; les nuages, étoiles et
// flocons défilent en déplaçant seulement la texture (TileSprite) : peu coûteux sur téléphone.
// Se met à jour tout seul à chaque image et se détruit avec la scène.

import * as Phaser from 'phaser';
import type { WorldId } from '@sokoban/core';
import { artSize, backdropLayers, layerSize, paintBackdropLayer, type BackdropLayer } from './decor/backdrop';

const PREFIX = 'backdrop';

interface Part {
  layer: BackdropLayer;
  obj: Phaser.GameObjects.Image | Phaser.GameObjects.TileSprite;
}

/** Texture d'une couche, peinte si elle n'existe pas encore ; les tailles périmées sont retirées. */
function layerTexture(textures: Phaser.Textures.TextureManager, world: WorldId, layer: BackdropLayer, w: number, h: number): string {
  const key = `${PREFIX}-${world}-${layer.id}-${w}x${h}`;
  if (textures.exists(key)) return key;
  const stale = `${PREFIX}-${world}-${layer.id}-`;
  for (const k of textures.getTextureKeys()) if (k.startsWith(stale)) textures.remove(k);
  const tex = textures.createCanvas(key, w, h);
  if (!tex) return key;
  paintBackdropLayer(tex.context, world, layer.id, w, h);
  tex.refresh();
  tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
  return key;
}

export class Backdrop {
  private parts: Part[] = [];
  private time = 0;
  private alive = true;

  constructor(
    private readonly scene: Phaser.Scene,
    private world: WorldId,
    private readonly depth = -10,
  ) {
    scene.events.on(Phaser.Scenes.Events.UPDATE, this.tick, this);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.destroy, this);
    this.layout();
  }

  /** Change de monde (ex. onglet du choix des niveaux). */
  setWorld(world: WorldId): void {
    if (world === this.world) return;
    this.world = world;
    this.layout();
  }

  /** (Re)construit les couches pour la taille actuelle de l'écran. */
  layout(): void {
    if (!this.alive) return;
    this.clear();
    const { width, height } = this.scene.scale;
    const art = artSize(width, height);
    backdropLayers(this.world).forEach((layer, i) => {
      const size = layerSize(layer, art.w, art.h);
      const key = layerTexture(this.scene.textures, this.world, layer, size.w, size.h);
      const obj =
        layer.kind === 'far'
          ? this.scene.add.image(0, 0, key)
          : this.scene.add.tileSprite(0, 0, art.w, art.h, key);
      obj.setOrigin(0).setScale(art.s).setDepth(this.depth - 0.5 + i * 0.1);
      this.parts.push({ layer, obj });
    });
    this.tick(0, 0);
  }

  private tick(_time: number, delta: number): void {
    this.time += delta / 1000;
    for (const { layer, obj } of this.parts) {
      if (!obj.active) continue;
      if (obj instanceof Phaser.GameObjects.TileSprite) {
        obj.tilePositionX = -layer.vx * this.time;
        obj.tilePositionY = -layer.vy * this.time;
      }
      if (layer.twinkle) obj.setAlpha(0.45 + 0.55 * (0.5 + 0.5 * Math.sin(this.time * 1.6)));
    }
  }

  private clear(): void {
    for (const p of this.parts) p.obj.destroy();
    this.parts = [];
  }

  destroy(): void {
    if (!this.alive) return;
    this.alive = false;
    this.scene.events.off(Phaser.Scenes.Events.UPDATE, this.tick, this);
    this.scene.events.off(Phaser.Scenes.Events.SHUTDOWN, this.destroy, this);
    this.clear();
  }
}
