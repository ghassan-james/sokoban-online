import type { Dir } from '@sokoban/core';

/**
 * Filtre les intentions du clavier / de la croix tactile : tant qu'une fenêtre (pause, menu)
 * est ouverte, elles sont ignorées, et celles-ci ne sont pas rejouées à sa fermeture.
 */
export function gateIntent(
  isBlocked: () => boolean,
  send: (dir: Dir | null) => void,
): (dir: Dir | null) => void {
  return (dir) => {
    if (isBlocked()) return;
    send(dir);
  };
}
