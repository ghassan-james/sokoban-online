// Point d'entrée : configuration Phaser et choix du niveau de départ.
// `?niveau=main/001` lance directement ce niveau (raccourci de test) ; sinon, menu d'accueil
// (où `?salle=CODE` ouvre directement « Rejoindre »).

import * as Phaser from 'phaser';
import { hasLevel } from './levels';
import { AvatarScene } from './scenes/AvatarScene';
import { BootScene } from './scenes/BootScene';
import { GameScene } from './scenes/GameScene';
import { LevelPickerScene } from './scenes/LevelPickerScene';
import { LobbyScene } from './scenes/LobbyScene';
import { MenuScene } from './scenes/MenuScene';

function startLevelId(): string | null {
  const asked = new URLSearchParams(window.location.search).get('niveau');
  if (asked && hasLevel(asked)) return asked;
  if (asked) console.warn(`Niveau inconnu « ${asked} », ouverture du menu.`);
  return null;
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
  scene: [new BootScene(startLevelId()), MenuScene, LevelPickerScene, LobbyScene, GameScene, AvatarScene],
});

// F11 : plein écran (le geste de l'utilisateur est requis, d'où l'appel direct ici).
window.addEventListener('keydown', (e) => {
  if (e.key !== 'F11') return;
  e.preventDefault();
  game.scale.toggleFullscreen();
});

// Safari (iOS) ignore user-scalable=no : on bloque aussi le zoom par pincement de la page.
document.addEventListener('gesturestart', (e) => e.preventDefault());

// En développement seulement : accès depuis la console du navigateur.
if (import.meta.env.DEV) (window as unknown as { game: Phaser.Game }).game = game;
