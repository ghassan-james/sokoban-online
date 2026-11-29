// Codes de salle : 5 caractères faciles à dicter.

import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@sokoban/core';

/** `random` renvoie un nombre dans [0, 1) (ex. Math.random) ; 1 est toléré. */
export function generateRoomCode(random: () => number): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    const r = Math.min(Math.max(random(), 0), 1);
    const k = Math.min(Math.floor(r * ROOM_CODE_ALPHABET.length), ROOM_CODE_ALPHABET.length - 1);
    code += ROOM_CODE_ALPHABET[k];
  }
  return code;
}
