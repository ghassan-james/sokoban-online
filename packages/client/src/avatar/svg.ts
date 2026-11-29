// Dessin d'un avatar en SVG, composé par le code (aucun fichier d'image) : style « chibi »
// rond, pastel, contours foncés doux. Logique pure : produit du texte SVG, testable sous Node.
//
// Une image fait FRAME_W × FRAME_H unités (100 × 125) : toute la largeur de la case, et 25 %
// de plus vers le haut. La tête et les cheveux vont d'un bord à l'autre, si bien que deux
// joueurs voisins se touchent. Les pieds touchent le bas de l'image.
// La vue de droite est la vue de gauche retournée.

import type { AvatarConfig } from '@sokoban/core';
import { FRAME_H, FRAME_W, type AvatarFrame, type AvatarPose, type AvatarView } from './frames';
import { HAIR_COLORS, INK, mix, OUTFIT_COLORS, outline, SKIN_TONES } from './palette';

type Attrs = Record<string, string | number>;

/** Forme élémentaire ; `w` : épaisseur d'un trait (membres), sinon forme pleine. */
interface Shape {
  tag: 'path' | 'circle' | 'ellipse' | 'rect' | 'line';
  a: Attrs;
  w?: number;
}

/** Épaisseur visible du contour. */
const OUT = 2.5;
const SHOE = '#6b5260';
const WHITE = '#fffaf2';
const CHEEK = '#ff9aa2';
const HAT = '#f3d48a';
const BAND = '#4f4660';

const fmt = (v: string | number): string => (typeof v === 'number' ? String(Math.round(v * 100) / 100) : v);
const el = (tag: string, a: Attrs): string =>
  `<${tag} ${Object.entries(a)
    .map(([k, v]) => `${k}="${fmt(v)}"`)
    .join(' ')}/>`;

const path = (d: string): Shape => ({ tag: 'path', a: { d } });
const circle = (cx: number, cy: number, r: number): Shape => ({ tag: 'circle', a: { cx, cy, r } });
const ellipse = (cx: number, cy: number, rx: number, ry: number): Shape => ({ tag: 'ellipse', a: { cx, cy, rx, ry } });
const rect = (x: number, y: number, width: number, height: number, rx = 2): Shape => ({
  tag: 'rect',
  a: { x, y, width, height, rx },
});
const line = (x1: number, y1: number, x2: number, y2: number, w: number): Shape => ({ tag: 'line', a: { x1, y1, x2, y2 }, w });

/**
 * Groupe à contour commun : on dessine d'abord toutes les formes épaissies dans la couleur du
 * contour, puis toutes les formes pleines par-dessus. Seul le bord extérieur reste visible,
 * comme un trait d'encre autour d'une silhouette.
 */
function merged(items: readonly (readonly [Shape, string])[], ink: string): string {
  const round = { 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
  const back = items.map(([s]) =>
    s.w !== undefined
      ? el(s.tag, { ...s.a, fill: 'none', stroke: ink, 'stroke-width': s.w + OUT * 2, ...round })
      : el(s.tag, { ...s.a, fill: ink, stroke: ink, 'stroke-width': OUT * 2, ...round }),
  );
  const front = items.map(([s, fill]) =>
    s.w !== undefined ? el(s.tag, { ...s.a, fill: 'none', stroke: fill, 'stroke-width': s.w, ...round }) : el(s.tag, { ...s.a, fill }),
  );
  return back.join('') + front.join('');
}

/** Une seule forme avec son contour. */
const solo = (s: Shape, fill: string, ink = outline(fill)): string => merged([[s, fill]], ink);

// --- Pose ------------------------------------------------------------------------

interface Rig {
  view: AvatarView;
  /** Marche : +1 = jambe A en avant (image 0), -1 = jambe B en avant (image 2), 0 = pieds joints. */
  stride: number;
  push: boolean;
  blink: boolean;
}

function rigFor(view: AvatarView, pose: AvatarPose): Rig {
  const stride = pose === 'walk0' ? 1 : pose === 'walk2' ? -1 : 0;
  return { view, stride, push: pose === 'push', blink: pose === 'blink' };
}

// --- Couleurs de l'avatar ------------------------------------------------------------

interface Colors {
  skin: string;
  hair: string;
  outfit: string;
  /** Bas (pantalon, short) ; null pour la robe (jambes nues). */
  pants: string | null;
  /** Haut sous la tenue (manches, chemise), si différent de la tenue. */
  shirt: string;
  /** Manches longues (bras couverts jusqu'au poignet). */
  longSleeves: boolean;
}

function colorsFor(a: AvatarConfig): Colors {
  const skin = SKIN_TONES[a.skin] ?? SKIN_TONES[0];
  const hair = HAIR_COLORS[a.hairColor] ?? HAIR_COLORS[0];
  const outfit = OUTFIT_COLORS[a.outfitColor] ?? OUTFIT_COLORS[0];
  switch (a.outfit) {
    case 1: // salopette sur un t-shirt blanc
      return { skin, hair, outfit, pants: outfit, shirt: WHITE, longSleeves: false };
    case 2: // sweat à capuche
      return { skin, hair, outfit, pants: '#8d8aa0', shirt: outfit, longSleeves: true };
    case 3: // robe
      return { skin, hair, outfit, pants: null, shirt: outfit, longSleeves: false };
    case 4: // marinière
      return { skin, hair, outfit, pants: '#5f6c9c', shirt: WHITE, longSleeves: true };
    case 5: // veste
      return { skin, hair, outfit, pants: '#6a6077', shirt: outfit, longSleeves: true };
    default: // t-shirt et jean
      return { skin, hair, outfit, pants: '#7b8cc4', shirt: outfit, longSleeves: false };
  }
}

// --- Corps ---------------------------------------------------------------------------

/** Jambes et chaussures, de face ou de dos. */
function legsFront(c: Colors, rig: Rig): string {
  const legColor = c.pants ?? c.skin;
  const w = c.pants ? 11 : 8.5;
  return [41, 59]
    .map((x, i) => {
      const lift = (i === 0 ? rig.stride > 0 : rig.stride < 0) ? 4 : 0;
      const ankle = 114 - lift;
      return merged(
        [
          [line(x, 100, x, ankle, w), legColor],
          [ellipse(x, ankle + 4, 8, 5), SHOE],
        ],
        outline(legColor),
      );
    })
    .join('');
}

/** Jambes de profil (regard vers la gauche) : en ciseaux pendant la marche, écartées pour pousser. */
function legsSide(c: Colors, rig: Rig): string {
  const legColor = c.pants ?? c.skin;
  const w = c.pants ? 11 : 8.5;
  // Jambe A (côté regard) puis jambe B ; x de la cheville.
  let feet: [number, number];
  if (rig.push) feet = [38, 62];
  else if (rig.stride > 0) feet = [40, 60];
  else if (rig.stride < 0) feet = [60, 40];
  else feet = [47, 53];
  const leg = (hipX: number, footX: number, shade: number): string => {
    const color = mix(legColor, INK, shade);
    const ankle = 114 - (footX === 47 || footX === 53 ? 0 : 1);
    return merged(
      [
        [line(hipX, 99, footX, ankle, w), color],
        [ellipse(footX - 3, ankle + 4, 9, 5), mix(SHOE, INK, shade)],
      ],
      outline(legColor),
    );
  };
  // La jambe du fond d'abord, un peu plus sombre.
  return leg(53, feet[1], 0.12) + leg(47, feet[0], 0);
}

const TORSO_FRONT = 'M31,79 C31,77 34,76 38,76 L62,76 C66,76 69,77 69,79 L72,101 C72,104 70,106 67,106 L33,106 C30,106 28,104 28,101 Z';
const DRESS_FRONT = 'M33,78 C33,76 36,76 40,76 L60,76 C64,76 67,76 67,78 L76,106 C77,109 74,111 71,111 L29,111 C26,111 23,109 24,106 Z';
const TORSO_SIDE = 'M38,79 C38,77 41,76 44,76 L57,76 C60,76 62,77 62,79 L65,101 C65,104 63,106 61,106 L39,106 C37,106 35,104 35,101 Z';
const DRESS_SIDE = 'M39,78 C39,76 42,76 45,76 L56,76 C59,76 61,76 61,78 L70,106 C71,109 68,111 65,111 L35,111 C32,111 29,109 30,106 Z';

/** Tronc et détails de la tenue. `side` : de profil ; `back` : de dos. */
function torso(a: AvatarConfig, c: Colors, view: AvatarView): string {
  const side = view === 'left' || view === 'right';
  const back = view === 'up';
  const dress = a.outfit === 3;
  const body = path(dress ? (side ? DRESS_SIDE : DRESS_FRONT) : side ? TORSO_SIDE : TORSO_FRONT);
  const main = a.outfit === 1 || a.outfit === 4 ? c.shirt : c.outfit;
  let out = solo(body, main);
  const light = mix(c.outfit, '#ffffff', 0.45);
  const dark = mix(c.outfit, INK, 0.25);
  switch (a.outfit) {
    case 0: // t-shirt : petit cœur imprimé devant
      if (!back && !side) out += el('path', { d: 'M50,98 C44,93 45,88 50,91 C55,88 56,93 50,98 Z', fill: light, stroke: dark, 'stroke-width': 1.2 });
      if (side) out += el('circle', { cx: 42, cy: 92, r: 3, fill: light });
      break;
    case 1: // salopette : plastron, bretelles et boutons
      if (side) {
        out += el('rect', { x: 36, y: 88, width: 27, height: 18, rx: 3, fill: c.outfit, stroke: outline(c.outfit), 'stroke-width': 1.5 });
        out += el('line', { x1: 44, y1: 77, x2: 42, y2: 89, stroke: c.outfit, 'stroke-width': 3.5, 'stroke-linecap': 'round' });
      } else if (back) {
        out += el('path', { d: 'M37,77 L63,95 M63,77 L37,95', stroke: c.outfit, 'stroke-width': 4, 'stroke-linecap': 'round', fill: 'none' });
        out += el('rect', { x: 31, y: 94, width: 39, height: 12, rx: 3, fill: c.outfit, stroke: outline(c.outfit), 'stroke-width': 1.5 });
      } else {
        out += el('rect', { x: 37, y: 85, width: 26, height: 21, rx: 4, fill: c.outfit, stroke: outline(c.outfit), 'stroke-width': 1.5 });
        out += el('path', { d: 'M38,86 L36,77 M62,86 L64,77', stroke: c.outfit, 'stroke-width': 4, 'stroke-linecap': 'round', fill: 'none' });
        out += el('circle', { cx: 41, cy: 89, r: 1.8, fill: WHITE });
        out += el('circle', { cx: 59, cy: 89, r: 1.8, fill: WHITE });
        out += el('rect', { x: 44, y: 93, width: 12, height: 7, rx: 2, fill: dark, opacity: 0.35 });
      }
      break;
    case 2: // sweat : poche ventrale et cordons, capuche dans le dos
      if (back) out += solo(ellipse(50, 83, 17, 7), dark);
      else if (side) out += solo(ellipse(58, 82, 7, 8), dark) + el('rect', { x: 37, y: 94, width: 14, height: 9, rx: 3, fill: dark, opacity: 0.35 });
      else {
        out += el('rect', { x: 39, y: 94, width: 22, height: 10, rx: 4, fill: dark, opacity: 0.35 });
        out += el('path', { d: 'M46,81 L45,91 M54,81 L55,91', stroke: WHITE, 'stroke-width': 1.8, 'stroke-linecap': 'round', fill: 'none' });
      }
      break;
    case 3: // robe : ourlet clair et ceinture
      out += el('path', {
        d: side ? 'M31,107 L69,107' : 'M25,107 L75,107',
        stroke: light,
        'stroke-width': 2.5,
        'stroke-linecap': 'round',
        fill: 'none',
      });
      out += el('path', { d: side ? 'M38,90 L63,90' : 'M31,90 L69,90', stroke: dark, 'stroke-width': 2.2, 'stroke-linecap': 'round', fill: 'none' });
      break;
    case 4: {
      // marinière : rayures dans la couleur choisie
      const [l, r] = side ? [37, 63] : [30.5, 69.5];
      for (const [i, y] of [85, 92, 99].entries()) {
        out += el('rect', { x: l - i * 0.5, y, width: r - l + i, height: 3.2, rx: 1, fill: c.outfit });
      }
      break;
    }
    case 5: // veste ouverte sur une chemise blanche, boutons
      if (side) {
        out += el('path', { d: 'M37,80 L44,80 L42,104 L36,104 Z', fill: WHITE });
        out += el('line', { x1: 44, y1: 80, x2: 42, y2: 104, stroke: dark, 'stroke-width': 1.5 });
      } else if (!back) {
        out += el('path', { d: 'M44,77 L56,77 L54,106 L46,106 Z', fill: WHITE });
        out += el('path', { d: 'M44,77 L50,88 L56,77', fill: 'none', stroke: dark, 'stroke-width': 1.6, 'stroke-linejoin': 'round' });
        out += el('path', { d: 'M46,79 L46,106 M54,79 L54,106', stroke: dark, 'stroke-width': 1.5, fill: 'none' });
        out += el('circle', { cx: 50, cy: 95, r: 1.6, fill: dark });
        out += el('circle', { cx: 50, cy: 101, r: 1.6, fill: dark });
      } else {
        out += el('line', { x1: 50, y1: 84, x2: 50, y2: 106, stroke: dark, 'stroke-width': 1.5 });
      }
      break;
  }
  return out;
}

/** Bras d'épaule à main : manche (courte ou longue) puis peau, main ronde. */
function arm(c: Colors, sx: number, sy: number, hx: number, hy: number): string {
  const ex = sx + (hx - sx) * 0.45;
  const ey = sy + (hy - sy) * 0.45;
  const items: [Shape, string][] = c.longSleeves
    ? [[line(sx, sy, hx, hy, 9), c.shirt]]
    : [
        [line(ex, ey, hx, hy, 7.5), c.skin],
        [line(sx, sy, ex, ey, 9.5), c.shirt],
      ];
  items.push([circle(hx, hy + 1, 5.2), c.skin]);
  return merged(items, outline(c.shirt));
}

/** Bras de face ou de dos ; balancement pendant la marche, mains en avant pour pousser. */
function armsFront(c: Colors, rig: Rig): string {
  if (rig.push && rig.view === 'down') {
    // Vers le spectateur : mains devant le ventre.
    return arm(c, 33, 83, 39, 97) + arm(c, 67, 83, 61, 97);
  }
  if (rig.push) {
    // De dos, vers le haut : bras levés de chaque côté.
    return arm(c, 33, 83, 21, 80) + arm(c, 67, 83, 79, 80);
  }
  const swing = rig.stride * 3;
  return arm(c, 32, 83, 24, 98 - swing) + arm(c, 68, 83, 76, 98 + swing);
}

/** Bras de profil (regard vers la gauche). Pour pousser, les deux bras tendus vers la caisse. */
function armSide(c: Colors, rig: Rig, far: boolean): string {
  if (rig.push) return far ? arm(mixed(c, 0.12), 48, 82, 11, 86) : arm(c, 50, 84, 9, 92);
  if (far) return '';
  const swing = rig.stride * 8;
  return arm(c, 50, 83, 50 - swing, 98);
}

/** Couleurs assombries (membre du fond, de profil). */
function mixed(c: Colors, t: number): Colors {
  return { ...c, skin: mix(c.skin, INK, t), shirt: mix(c.shirt, INK, t) };
}

// --- Tête ------------------------------------------------------------------------------

const HEAD = ellipse(50, 45, 46, 36);

function faceFront(rig: Rig): string {
  let out = '';
  for (const x of [34, 66]) {
    if (rig.blink) {
      out += el('path', { d: `M${x - 5.5},52 Q${x},56 ${x + 5.5},52`, fill: 'none', stroke: INK, 'stroke-width': 2.4, 'stroke-linecap': 'round' });
    } else {
      out += el('ellipse', { cx: x, cy: 51, rx: 5.5, ry: 7, fill: INK });
      out += el('circle', { cx: x + 1.8, cy: 48.3, r: 2.2, fill: '#ffffff' });
      out += el('circle', { cx: x - 1.8, cy: 54, r: 1, fill: '#ffffff' });
    }
  }
  out += el('ellipse', { cx: 21, cy: 62, rx: 7, ry: 4, fill: CHEEK, opacity: 0.5 });
  out += el('ellipse', { cx: 79, cy: 62, rx: 7, ry: 4, fill: CHEEK, opacity: 0.5 });
  out += el('path', { d: 'M45,63 Q50,68 55,63', fill: 'none', stroke: INK, 'stroke-width': 2.2, 'stroke-linecap': 'round' });
  return out;
}

function faceSide(rig: Rig): string {
  let out = '';
  if (rig.blink) out += el('path', { d: 'M20,53 Q25,57 30,53', fill: 'none', stroke: INK, 'stroke-width': 2.4, 'stroke-linecap': 'round' });
  else {
    out += el('ellipse', { cx: 25, cy: 52, rx: 4.8, ry: 7, fill: INK });
    out += el('circle', { cx: 23.4, cy: 49.3, r: 2, fill: '#ffffff' });
  }
  out += el('ellipse', { cx: 22, cy: 63, rx: 5.5, ry: 3.5, fill: CHEEK, opacity: 0.5 });
  out += el('path', { d: 'M11,63 Q14,66.5 18,64', fill: 'none', stroke: INK, 'stroke-width': 2, 'stroke-linecap': 'round' });
  return out;
}

// --- Cheveux -----------------------------------------------------------------------------

const CAP_FRONT = 'M3,56 C0,22 22,3 50,3 C78,3 100,22 97,56 C92,46 87,40 81,36 C73,41 61,41 55,33 C48,41 34,43 22,37 C15,41 8,48 3,56 Z';
const CAP_BACK = 'M3,54 C0,22 22,3 50,3 C78,3 100,22 97,54 C98,64 92,74 83,77 C70,81 30,81 17,77 C8,74 2,64 3,54 Z';
const CAP_SIDE = 'M5,50 C1,22 24,3 52,3 C80,3 100,22 97,52 C98,64 94,74 86,78 C79,71 73,63 70,55 C66,47 61,43 56,40 C46,43 34,39 25,34 C17,39 10,44 5,50 Z';
/** Cheveux longs : derrière la tête et les épaules (face), sur le dos (dos et profil). */
const LONG_BEHIND_FRONT = 'M4,48 C2,78 5,96 13,101 L87,101 C95,96 98,78 96,48 Z';
const LONG_BACK = 'M3,54 C0,22 22,3 50,3 C78,3 100,22 97,54 L96,97 C82,104 18,104 4,97 Z';
const LONG_SIDE = 'M56,30 C90,24 100,50 97,98 C88,103 72,103 64,97 C66,80 64,62 56,46 Z';

const SPIKES_FRONT = 'M12,30 L7,12 L24,19 L28,2 L42,15 L52,1 L61,15 L75,3 L77,20 L94,12 L89,31 Z';
const SPIKES_SIDE = 'M14,28 L10,11 L27,16 L33,1 L46,13 L58,1 L66,14 L82,4 L83,20 L98,16 L93,36 Z';

function puffs(view: AvatarView): Shape[] {
  if (view === 'left' || view === 'right') {
    return [
      [10, 40, 8],
      [19, 22, 9],
      [35, 11, 9],
      [55, 9, 9],
      [74, 12, 9],
      [88, 26, 9],
      [92, 46, 7.5],
      [91, 63, 8],
      [84, 76, 7],
    ].map(([x, y, r]) => circle(x!, y!, r!));
  }
  const top = [
    [8, 44, 7.5],
    [14, 27, 9],
    [28, 13, 9],
    [50, 9.5, 9],
    [72, 13, 9],
    [86, 27, 9],
    [92, 44, 7.5],
  ];
  const nape = view === 'up' ? [[12, 66, 8], [88, 66, 8], [31, 77, 8], [50, 79, 8], [69, 77, 8]] : [];
  return [...top, ...nape].map(([x, y, r]) => circle(x!, y!, r!));
}

/** Cheveux dessinés derrière le corps (cheveux longs, de face). */
function hairBehind(a: AvatarConfig, c: Colors, view: AvatarView): string {
  if (a.hair !== 5 || view !== 'down') return '';
  return solo(path(LONG_BEHIND_FRONT), mix(c.hair, INK, 0.1), outline(c.hair));
}

/** Cheveux par-dessus la tête. Un chapeau cache le chignon et les épis. */
function hairOver(a: AvatarConfig, c: Colors, view: AvatarView): string {
  const side = view === 'left' || view === 'right';
  const back = view === 'up';
  const hat = a.accessory === 2;
  const shapes: Shape[] = [];
  const tie = mix(c.outfit, INK, 0.1);
  let ties = '';
  switch (a.hair) {
    case 1:
      shapes.push(...puffs(view));
      break;
    case 2: // couettes
      if (side) shapes.push(ellipse(90, 64, 8, 13));
      else shapes.push(ellipse(8, 64, 7.5, 13), ellipse(92, 64, 7.5, 13));
      ties = side
        ? el('circle', { cx: 87, cy: 52, r: 3.2, fill: tie })
        : el('circle', { cx: 11, cy: 52, r: 3.2, fill: tie }) + el('circle', { cx: 89, cy: 52, r: 3.2, fill: tie });
      break;
    case 3: // chignon, dessiné par-dessus le reste (plus bas)
      break;
    case 4:
      if (!hat) shapes.push(path(side ? SPIKES_SIDE : SPIKES_FRONT));
      break;
    case 5:
      if (back) shapes.push(path(LONG_BACK));
      else if (side) shapes.push(path(LONG_SIDE));
      break;
  }
  shapes.push(path(side ? CAP_SIDE : back ? CAP_BACK : CAP_FRONT));
  let out = merged(
    shapes.map((s) => [s, c.hair] as const),
    outline(c.hair),
  );
  // Reflet doux sur le dessus.
  out += el('path', {
    d: side ? 'M30,14 Q44,7 58,9' : 'M30,13 Q42,7 54,8',
    fill: 'none',
    stroke: mix(c.hair, '#ffffff', 0.45),
    'stroke-width': 3,
    'stroke-linecap': 'round',
    opacity: 0.8,
  });
  if (a.hair === 3 && !hat) {
    // Chignon posé sur le dessus de la tête, avec un lien dans la couleur de la tenue.
    const [bx, by] = side ? [68, 11] : [50, 10.5];
    out += solo(circle(bx, by, 9.5), c.hair);
    out += el('path', { d: `M${bx - 6},${by + 2} Q${bx - 2},${by - 5} ${bx + 4},${by - 4}`, fill: 'none', stroke: mix(c.hair, '#ffffff', 0.45), 'stroke-width': 2.2, 'stroke-linecap': 'round' });
    out += solo(ellipse(bx, by + 8.5, 7, 2.6), tie);
  }
  return out + ties;
}

// --- Accessoires -----------------------------------------------------------------------------

function bow(cx: number, cy: number, color: string): string {
  const shapes: Shape[] = [
    path(`M${cx},${cy} L${cx - 12},${cy - 8} L${cx - 11},${cy + 8} Z`),
    path(`M${cx},${cy} L${cx + 12},${cy - 8} L${cx + 11},${cy + 8} Z`),
    circle(cx, cy, 4),
  ];
  return merged(shapes.map((s) => [s, color] as const), outline(color)) + el('circle', { cx, cy, r: 2.2, fill: mix(color, INK, 0.2) });
}

function accessory(a: AvatarConfig, c: Colors, view: AvatarView): string {
  const side = view === 'left' || view === 'right';
  const back = view === 'up';
  switch (a.accessory) {
    case 1: {
      // Lunettes rondes (invisibles de dos).
      if (back) return '';
      const frame = { fill: '#ffffff', 'fill-opacity': 0.22, stroke: INK, 'stroke-width': 2.4 };
      if (side) {
        return (
          el('circle', { cx: 25, cy: 52, r: 9, ...frame }) +
          el('path', { d: 'M34,51 L64,49', stroke: INK, 'stroke-width': 2.2, fill: 'none', 'stroke-linecap': 'round' })
        );
      }
      return (
        el('circle', { cx: 34, cy: 51, r: 10, ...frame }) +
        el('circle', { cx: 66, cy: 51, r: 10, ...frame }) +
        el('path', { d: 'M44,50 Q50,46 56,50 M24,50 L6,47 M76,50 L94,47', stroke: INK, 'stroke-width': 2.2, fill: 'none', 'stroke-linecap': 'round' })
      );
    }
    case 2: {
      // Chapeau rond à large bord, ruban dans la couleur de la tenue.
      const crown = side ? 'M28,23 C26,1 82,1 80,23 Z' : 'M22,23 C20,0 80,0 78,23 Z';
      const brim = side ? ellipse(53, 23, 44, 6.5) : ellipse(50, 23, 42, 7);
      const band = side ? 'M29,18 C40,21 68,21 79,18 L80,23 C68,26 40,26 28,23 Z' : 'M22,18 C35,21 65,21 78,18 L78,23 C65,26 35,26 22,23 Z';
      return merged([[brim, HAT], [path(crown), HAT]], outline(HAT)) + el('path', { d: band, fill: c.outfit });
    }
    case 3:
      return side ? bow(64, 10, c.outfit) : back ? bow(25, 13, c.outfit) : bow(75, 13, c.outfit);
    case 4: {
      // Casque audio : arceau par-dessus la tête, écouteurs dans la couleur de la tenue.
      const bandStroke = { fill: 'none', 'stroke-linecap': 'round' };
      if (side) {
        return (
          el('path', { d: 'M64,48 C66,22 60,6 50,3', stroke: outline(BAND), 'stroke-width': 8, ...bandStroke }) +
          el('path', { d: 'M64,48 C66,22 60,6 50,3', stroke: BAND, 'stroke-width': 4, ...bandStroke }) +
          solo(rect(56, 42, 16, 24, 7), c.outfit) +
          el('rect', { x: 60, y: 47, width: 8, height: 14, rx: 4, fill: mix(c.outfit, '#ffffff', 0.4) })
        );
      }
      return (
        el('path', { d: 'M8,50 C4,0 96,0 92,50', stroke: outline(BAND), 'stroke-width': 8, ...bandStroke }) +
        el('path', { d: 'M8,50 C4,0 96,0 92,50', stroke: BAND, 'stroke-width': 4, ...bandStroke }) +
        merged([[rect(1.5, 41, 13, 24, 6), c.outfit], [rect(85.5, 41, 13, 24, 6), c.outfit]], outline(c.outfit))
      );
    }
    default:
      return '';
  }
}

// --- Assemblage -----------------------------------------------------------------------------

/** Image vue de face, de dos ou de gauche (la droite est le miroir de la gauche). */
function drawView(a: AvatarConfig, view: Exclude<AvatarView, 'right'>, pose: AvatarPose): string {
  const c = colorsFor(a);
  const rig = rigFor(view, pose);
  const parts: string[] = [];
  if (view === 'left') {
    parts.push(armSide(c, rig, true), legsSide(c, rig), torso(a, c, view), armSide(c, rig, false));
    parts.push(solo(HEAD, c.skin));
    if (a.hair !== 5) parts.push(solo(circle(64, 55, 6.5), c.skin));
    parts.push(faceSide(rig));
  } else {
    parts.push(hairBehind(a, c, view), legsFront(c, rig), torso(a, c, view), armsFront(c, rig), solo(HEAD, c.skin));
    if (view === 'down') parts.push(faceFront(rig));
  }
  parts.push(hairOver(a, c, view), accessory(a, c, view));
  return parts.join('');
}

/** Contenu SVG d'une image (coordonnées 0 à FRAME_W × 0 à FRAME_H), sans balise <svg>. */
export function frameContent(a: AvatarConfig, view: AvatarView, pose: AvatarPose): string {
  if (view === 'right') return `<g transform="translate(${FRAME_W} 0) scale(-1 1)">${drawView(a, 'left', pose)}</g>`;
  return drawView(a, view, pose);
}

/** Document SVG d'une image seule, de `width` × `height` pixels. */
export function frameSvg(a: AvatarConfig, view: AvatarView, pose: AvatarPose, width = FRAME_W, height = FRAME_H): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${FRAME_W} ${FRAME_H}">` +
    frameContent(a, view, pose) +
    '</svg>'
  );
}

/** Place d'une image dans une planche : colonne et ligne. */
export function sheetCell(index: number, cols: number): { col: number; row: number } {
  return { col: index % cols, row: Math.floor(index / cols) };
}

/**
 * Planche de plusieurs images d'un même avatar, `cols` par ligne, chacune de `cellW` × `cellH`
 * pixels. Chaque image est dans son propre <svg> imbriqué, qui la découpe à son cadre.
 */
export function sheetSvg(a: AvatarConfig, frames: readonly AvatarFrame[], cols: number, cellW: number, cellH: number): string {
  const rows = Math.max(1, Math.ceil(frames.length / cols));
  const width = cols * cellW;
  const height = rows * cellH;
  const cells = frames.map((f, i) => {
    const { col, row } = sheetCell(i, cols);
    return (
      `<svg x="${col * cellW}" y="${row * cellH}" width="${cellW}" height="${cellH}" viewBox="0 0 ${FRAME_W} ${FRAME_H}" overflow="hidden">` +
      frameContent(a, f.view, f.pose) +
      '</svg>'
    );
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${cells.join('')}</svg>`;
}
