// Icônes en pixel art (16 × 16), dessinées par le code à partir de petites cartes de caractères :
// pouvoirs, objets du niveau et emblèmes des caisses de couleur. Une seule texture, affichée
// agrandie sans lissage (bords nets comme les sprites des persos).

import type { BoxColor, PowerId } from '@sokoban/core';

export type IconName = PowerId | 'sablier' | 'retour' | 'coeur' | `gem-${BoxColor}`;

/** Côté d'une icône, en pixels d'art. */
export const ICON_PX = 16;

/** Couleurs des caisses et objectifs colorés (principale, claire, sombre). */
export const BOX_COLOR_HEX: Readonly<Record<BoxColor, { main: string; light: string; dark: string }>> = {
  rouge: { main: '#e5484d', light: '#ff9a9c', dark: '#7a1d22' },
  vert: { main: '#3fbf5a', light: '#9df0ad', dark: '#1b5e2a' },
  bleu: { main: '#3b82f6', light: '#9cc6ff', dark: '#1a3c7a' },
  jaune: { main: '#f5c518', light: '#fff09a', dark: '#7a5d00' },
};

interface PixelIcon {
  rows: readonly string[];
  colors: Readonly<Record<string, string>>;
}

const OUTLINE = '#24161a';

const GEM_ROWS = [
  '................',
  '................',
  '.......kk.......',
  '......kLck......',
  '.....kLLcck.....',
  '....kLLLccck....',
  '...kLLLLcccck...',
  '..kLLLLLccccck..',
  '..kccccccddddk..',
  '...kcccccdddk...',
  '....kccccddk....',
  '.....kcccdk.....',
  '......kcdk......',
  '.......kk.......',
  '................',
  '................',
];

function gem(color: BoxColor): PixelIcon {
  const c = BOX_COLOR_HEX[color];
  return { rows: GEM_ROWS, colors: { k: '#ffffff', L: c.light, c: c.main, d: c.dark } };
}

const ICONS: Readonly<Record<IconName, PixelIcon>> = {
  aimant: {
    rows: [
      '................',
      '..kkkk....kkkk..',
      '..kWwk....kWwk..',
      '..kwwk....kwwk..',
      '..kkkk....kkkk..',
      '..kRrk....kRrk..',
      '..kRrk....kRrk..',
      '..kRrk....kRrk..',
      '..kRrk....kRrk..',
      '..kRrrk..krrdk..',
      '..kRrrrkkrrrdk..',
      '...kRrrrrrrrdk..',
      '....kkrrrrddk...',
      '.....kkkkkkk....',
      '................',
      '................',
    ],
    colors: { k: OUTLINE, W: '#ffffff', w: '#c3ccd6', R: '#ff8787', r: '#e03131', d: '#9c1c1c' },
  },
  double: {
    rows: [
      '................',
      '................',
      '.kk......kk.....',
      '.kyk.....kyk....',
      '.kyyk....kyyk...',
      '..kyyk....kyyk..',
      '...kyyk....kyyk.',
      '....kyyk....kyyk',
      '....kook....kook',
      '...kook....kook.',
      '..kook....kook..',
      '.kook....kook...',
      '.kok.....kok....',
      '.kk......kk.....',
      '................',
      '................',
    ],
    colors: { k: OUTLINE, y: '#ffe066', o: '#f59f00' },
  },
  teleport: {
    rows: [
      '................',
      '.....kkkkkk.....',
      '...kkppppppkk...',
      '..kppPPPPPPppk..',
      '.kpPPkkkkkkPPpk.',
      '.kpPk......kPpk.',
      'kpPk...ww...kPpk',
      'kpPk..wWWw..kPpk',
      'kpPk..wWWw..kPpk',
      'kpPk...ww...kPpk',
      '.kpPk......kPpk.',
      '.kpPPkkkkkkPPpk.',
      '..kppPPPPPPppk..',
      '...kkppppppkk...',
      '.....kkkkkk.....',
      '................',
    ],
    colors: { k: OUTLINE, p: '#7048e8', P: '#b197fc', w: '#e5dbff', W: '#ffffff' },
  },
  sablier: {
    rows: [
      '................',
      '...kkkkkkkkkk...',
      '...kbbbbbbbbk...',
      '...kkkkkkkkkk...',
      '....kgyyyygk....',
      '....kgyyyygk....',
      '.....kgyygk.....',
      '......kyyk......',
      '......kgyk......',
      '.....kgyygk.....',
      '....kgggyggk....',
      '....kgyyyygk....',
      '...kkkkkkkkkk...',
      '...kbbbbbbbbk...',
      '...kkkkkkkkkk...',
      '................',
    ],
    colors: { k: OUTLINE, b: '#b7773f', g: '#e7f5ff', y: '#ffd43b' },
  },
  retour: {
    rows: [
      '................',
      '......kkkkk.....',
      '....kkbBBBbkk...',
      '...kbBkkkkkbbk..',
      '..kbBk.....kbbk.',
      'kkkbBkk.....kbbk',
      'kbbbbbbk....kbbk',
      '.kbbbbk.....kbbk',
      '..kbbk......kbbk',
      '...kk......kbbk.',
      '..........kbbk..',
      '........kkbbk...',
      '......kkbbkk....',
      '.....kbbkk......',
      '.....kkk........',
      '................',
    ],
    colors: { k: OUTLINE, b: '#4dabf7', B: '#a5d8ff' },
  },
  coeur: {
    rows: [
      '................',
      '................',
      '...kkk....kkk...',
      '..kRRrk..kRrrk..',
      '.kRWRrrkkrrrrrk.',
      '.kRRrrrrrrrrrrk.',
      '.krrrrrrrrrrrdk.',
      '..krrrrrrrrrdk..',
      '...krrrrrrrdk...',
      '....krrrrrdk....',
      '.....krrrdk.....',
      '......krdk......',
      '.......kk.......',
      '................',
      '................',
      '................',
    ],
    colors: { k: OUTLINE, R: '#ff8787', W: '#ffffff', r: '#f03e3e', d: '#a51d1d' },
  },
  'gem-rouge': gem('rouge'),
  'gem-vert': gem('vert'),
  'gem-bleu': gem('bleu'),
  'gem-jaune': gem('jaune'),
};

export const ICON_NAMES = Object.keys(ICONS) as IconName[];

/** Dessine l'icône en (x, y), un pixel d'art valant `px` pixels. */
export function paintIcon(ctx: CanvasRenderingContext2D, name: IconName, x: number, y: number, px = 1): void {
  const icon = ICONS[name];
  icon.rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const color = icon.colors[row[i]!];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x + i * px, y + j * px, px, px);
    }
  });
}

/** Les cartes de caractères ont toutes 16 lignes de 16 caractères connus (testé). */
export function iconRows(name: IconName): readonly string[] {
  return ICONS[name].rows;
}

export function iconColors(name: IconName): Readonly<Record<string, string>> {
  return ICONS[name].colors;
}

/** Clé de la texture des icônes (une image par icône, nommée comme l'icône). */
export const ICONS_KEY = 'pixel-icons';
