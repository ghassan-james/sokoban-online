// Palettes douces des 7 mondes pour le décor dessiné par le code (sol, murs, cadre, objectifs).

import type { WorldId } from '@sokoban/core';

/** Petits détails semés selon le monde. */
export type DetailKind = 'pebbles' | 'grass' | 'rocks' | 'embers' | 'crystals' | 'clouds' | 'stars';

/** Motif de la face avant des murs. */
export type FrontPattern = 'bricks' | 'dirt' | 'strata' | 'cracks' | 'ice' | 'puffs' | 'panels';

export interface DecorPalette {
  /** Sol extérieur (cadre et cases hors du plateau). */
  ground: { base: string; light: string; dark: string; detail: string; detailAlt: string };
  /** Sol de jeu. */
  floor: { base: string; light: string; dark: string; speck: string };
  wall: {
    /** Dessus du mur (plus clair). */
    top: string;
    topLight: string;
    topDark: string;
    /** Face avant. */
    side: string;
    sideDark: string;
    /** Motif de la face avant (joints, strates, fissures…). */
    mortar: string;
    outline: string;
  };
  /** Bordure arrondie du cadre. */
  rim: { base: string; light: string; dark: string };
  goal: { main: string; outline: string; glow: string };
  /** Ombre portée des murs (couleur rgb sans alpha) et son opacité. */
  shadow: { rgb: string; alpha: number };
  detail: DetailKind;
  front: FrontPattern;
  /** Petit rebord sur le dessus des murs (herbe, neige) ; null : aucun. */
  lip: string | null;
}

const PALETTES: Record<WorldId, DecorPalette> = {
  classique: {
    ground: { base: '#8b6c52', light: '#a38264', dark: '#6f543f', detail: '#c2a88c', detailAlt: '#7fa35a' },
    floor: { base: '#efe3cc', light: '#fbf3e3', dark: '#dfcfb2', speck: '#cdb999' },
    wall: {
      top: '#e9946b',
      topLight: '#f7b893',
      topDark: '#d47b55',
      side: '#b75d40',
      sideDark: '#8f4430',
      mortar: '#9a4a33',
      outline: '#56281d',
    },
    rim: { base: '#c97a50', light: '#f3c27c', dark: '#56281d' },
    goal: { main: '#36b5a3', outline: '#1b5a52', glow: '#7fe8d6' },
    shadow: { rgb: '70,35,20', alpha: 0.65 },
    detail: 'pebbles',
    front: 'bricks',
    lip: null,
  },
  prairie: {
    ground: { base: '#3f7a3a', light: '#4f8c45', dark: '#336a30', detail: '#79b85a', detailAlt: '#fff3a8' },
    floor: { base: '#d3e8a4', light: '#e3f1bc', dark: '#c0da8e', speck: '#a6cb76' },
    wall: {
      top: '#80c65c',
      topLight: '#a7e07c',
      topDark: '#6aae4b',
      side: '#a9774e',
      sideDark: '#87593a',
      mortar: '#c69c70',
      outline: '#463020',
    },
    rim: { base: '#9b6b43', light: '#c99a64', dark: '#463020' },
    goal: { main: '#ff6f8e', outline: '#8a2a45', glow: '#ffb3c4' },
    shadow: { rgb: '30,60,20', alpha: 0.61 },
    detail: 'grass',
    front: 'dirt',
    lip: '#80c65c',
  },
  canyon: {
    ground: { base: '#a95a3a', light: '#bb6c48', dark: '#924a2e', detail: '#7f3e25', detailAlt: '#dc9563' },
    floor: { base: '#f6dbb2', light: '#fbe8cb', dark: '#ebc99b', speck: '#d9b07f' },
    wall: {
      top: '#eba56c',
      topLight: '#f8c38f',
      topDark: '#d88c55',
      side: '#c26e44',
      sideDark: '#9b5333',
      mortar: '#dc8f5c',
      outline: '#5c2d1b',
    },
    rim: { base: '#b8693e', light: '#f0b56a', dark: '#5c2d1b' },
    goal: { main: '#3aa6cc', outline: '#1b4f63', glow: '#8fd8f0' },
    shadow: { rgb: '90,40,15', alpha: 0.58 },
    detail: 'rocks',
    front: 'strata',
    lip: null,
  },
  volcan: {
    ground: { base: '#3c2a34', light: '#4d3743', dark: '#2b1e26', detail: '#ff7a3d', detailAlt: '#ffc65c' },
    floor: { base: '#bba3a1', light: '#cbb6b2', dark: '#a68e8b', speck: '#8d7472' },
    wall: {
      top: '#6e5160',
      topLight: '#8a6a7c',
      topDark: '#5c4250',
      side: '#4a323e',
      sideDark: '#36232d',
      mortar: '#ff8443',
      outline: '#1b1016',
    },
    rim: { base: '#5a2028', light: '#ff7139', dark: '#1b1016' },
    goal: { main: '#ffd15c', outline: '#7a4a10', glow: '#ffe9a3' },
    shadow: { rgb: '20,8,12', alpha: 0.77 },
    detail: 'embers',
    front: 'cracks',
    lip: null,
  },
  glace: {
    ground: { base: '#6fa6cc', light: '#82b6d8', dark: '#5f96bd', detail: '#ffffff', detailAlt: '#cdeeff' },
    floor: { base: '#c6e4f2', light: '#d7eef8', dark: '#b4d9ea', speck: '#a2cde2' },
    wall: {
      top: '#f4fbff',
      topLight: '#ffffff',
      topDark: '#dcedf7',
      side: '#8ac6e5',
      sideDark: '#69acd2',
      mortar: '#b8def2',
      outline: '#357399',
    },
    rim: { base: '#65b9db', light: '#e3f8ff', dark: '#2f6a8e' },
    goal: { main: '#ff76a6', outline: '#8a2c55', glow: '#ffbdd5' },
    shadow: { rgb: '30,80,120', alpha: 0.51 },
    detail: 'crystals',
    front: 'ice',
    lip: '#ffffff',
  },
  ciel: {
    ground: { base: '#a6d9f6', light: '#c2e7fb', dark: '#8fcbef', detail: '#ffffff', detailAlt: '#fff6d8' },
    floor: { base: '#f7dfb8', light: '#fbe9cc', dark: '#efd2a4', speck: '#e2c08c' },
    wall: {
      top: '#ffffff',
      topLight: '#ffffff',
      topDark: '#eef3fc',
      side: '#c8d8f2',
      sideDark: '#a9bde3',
      mortar: '#dde7f8',
      outline: '#6a82b5',
    },
    rim: { base: '#7cc8f5', light: '#ffffff', dark: '#3c7cae' },
    goal: { main: '#9a6bff', outline: '#47288a', glow: '#cdb6ff' },
    shadow: { rgb: '50,90,150', alpha: 0.48 },
    detail: 'clouds',
    front: 'puffs',
    lip: null,
  },
  espace: {
    ground: { base: '#251b4a', light: '#31265e', dark: '#1a1237', detail: '#ffffff', detailAlt: '#83f5ff' },
    floor: { base: '#6f65a8', light: '#7d74b6', dark: '#615899', speck: '#9088cc' },
    wall: {
      top: '#9d8de2',
      topLight: '#bdb0f4',
      topDark: '#887ad0',
      side: '#6858b8',
      sideDark: '#524398',
      mortar: '#83f5ff',
      outline: '#1d153d',
    },
    rim: { base: '#7c5cff', light: '#83f5ff', dark: '#1d153d' },
    goal: { main: '#83f5ff', outline: '#1b5a66', glow: '#c6fbff' },
    shadow: { rgb: '10,5,30', alpha: 0.71 },
    detail: 'stars',
    front: 'panels',
    lip: null,
  },
};

export function decorPalette(world: WorldId): DecorPalette {
  return PALETTES[world];
}
