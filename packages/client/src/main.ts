// Point d'entrée : configuration Phaser et choix du niveau de départ.
// `?niveau=main/001` lance directement ce niveau (par défaut : main/001).

import * as Phaser from 'phaser';
import { hasLevel } from './levels';
import { BootScene } from './scenes/BootScene';
import { GameScene } from './scenes/GameScene';

const DEFAULT_LEVEL = 'main/001';

function startLevelId(): string {
  const asked = new URLSearchParams(window.location.search).get('niveau');
  if (asked && hasLevel(asked)) return asked;
  if (asked) console.warn(`Niveau inconnu « ${asked} », lancement de ${DEFAULT_LEVEL}.`);
  return DEFAULT_LEVEL;
}

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'jeu',
  backgroundColor: '#0b1726',
  scale: {
    mode: Phaser.Scale.RESIZE,
    parent: 'jeu',
    width: '100%',
    height: '100%',
  },
  scene: [new BootScene(startLevelId()), GameScene],
});

// En développement seulement : accès depuis la console du navigateur.
if (import.meta.env.DEV) (window as unknown as { game: Phaser.Game }).game = game;
