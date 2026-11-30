// Caméra qui défile sur écran tactile : le plateau bouge avec elle, l'interface reste fixe.
// Plutôt que de marquer chaque objet de l'interface à la main, on les range par profondeur une
// seule fois, juste avant leur premier affichage : le plateau (BoardView) dessine entre 0 et
// UI_DEPTH ; le fond (profondeur négative) et l'interface (barre du haut, commandes, fenêtres…,
// UI_DEPTH et plus) gardent un facteur de défilement nul. Les objets dans un conteneur suivent
// la profondeur du conteneur racine ; tous leurs descendants sont réglés (l'entrée tactile lit le
// facteur de chaque objet). Coût : rien à chaque image, sauf pour les objets nouveaux.

import * as Phaser from 'phaser';

/** Profondeur à partir de laquelle un objet fait partie de l'interface (fixe à l'écran). */
export const UI_DEPTH = 50;

type Obj = Phaser.GameObjects.GameObject & Partial<Phaser.GameObjects.Components.Depth>;

function setFactor(o: Phaser.GameObjects.GameObject, f: number): void {
  const s = o as Partial<Phaser.GameObjects.Components.ScrollFactor>;
  if (s.scrollFactorX !== f || s.scrollFactorY !== f) s.setScrollFactor?.(f);
  if (o instanceof Phaser.GameObjects.Container) for (const c of o.list) setFactor(c, f);
}

/** Vrai si l'objet défile avec le plateau (profondeur du conteneur racine dans [0, UI_DEPTH[). */
export function isWorldObject(o: Phaser.GameObjects.GameObject): boolean {
  let root: Obj = o;
  while (root.parentContainer) root = root.parentContainer;
  const d = root.depth ?? 0;
  return d >= 0 && d < UI_DEPTH;
}

/** Range les objets ajoutés à la scène à partir de maintenant. Renvoie la fonction qui arrête. */
export function installScreenSpace(scene: Phaser.Scene): () => void {
  const pending: Phaser.GameObjects.GameObject[] = [];
  const onAdded = (o: Phaser.GameObjects.GameObject): void => {
    pending.push(o);
  };
  const onPreRender = (): void => {
    if (pending.length === 0) return;
    for (const o of pending) if (o.scene) setFactor(o, isWorldObject(o) ? 1 : 0);
    pending.length = 0;
  };
  const events = scene.sys.events;
  events.on(Phaser.Scenes.Events.ADDED_TO_SCENE, onAdded);
  events.on(Phaser.Scenes.Events.PRE_RENDER, onPreRender);
  return () => {
    events.off(Phaser.Scenes.Events.ADDED_TO_SCENE, onAdded);
    events.off(Phaser.Scenes.Events.PRE_RENDER, onPreRender);
    pending.length = 0;
  };
}
