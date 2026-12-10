import { DEFAULT_RHYTHM, POWER_IDS, WORLDS } from './types';
import type { BoxColor, BoxDef, ItemDef, LevelDef, PowerId, Rhythm, Terrain, Vec, WorldId } from './types';

const HEAVY: Record<string, 2 | 3 | 4> = { A: 2, B: 3, C: 4, a: 2, b: 3, c: 4 };

/**
 * Terrains spéciaux : lave, trappe, piques (et en contretemps), bouton, porte, glace, sol fissuré,
 * tourelle, tapis roulants (haut, droite, bas, gauche).
 */
const TERRAIN_SYMBOLS: Readonly<Record<string, Terrain>> = {
  '~': 'lava',
  _: 'trap',
  '!': 'spikes',
  ':': 'trapOffbeat',
  '?': 'spikesOffbeat',
  o: 'button',
  '|': 'door',
  '=': 'ice',
  '%': 'crack',
  '&': 'turret',
  '^': 'conveyorUp',
  '>': 'conveyorRight',
  ',': 'conveyorDown',
  '<': 'conveyorLeft',
};

/** Objets : en minuscule posés sur le sol, en majuscule cachés sous une caisse ordinaire. */
const ITEM_SYMBOLS: Readonly<Record<string, Omit<ItemDef, 'x' | 'y'>>> = {
  s: { kind: 'sablier' },
  u: { kind: 'retour' },
  h: { kind: 'coeur' },
  m: { kind: 'charge', power: 'aimant' },
  d: { kind: 'charge', power: 'double' },
  t: { kind: 'charge', power: 'teleport' },
};

/** Couleurs : en minuscule l'objectif, en majuscule la caisse. */
const COLOR_SYMBOLS: Readonly<Record<string, BoxColor>> = { r: 'rouge', v: 'vert', l: 'bleu', j: 'jaune' };

const HEADER_KEYS = ['name', 'world', 'time', 'powers', 'rhythm', 'buttons'];

export function parseLevel(id: string, text: string): LevelDef {
  const fail = (msg: string): never => {
    throw new Error(`Niveau ${id} : ${msg}`);
  };

  const lines = text.split(/\r?\n/);
  const sep = lines.findIndex((l) => l.trim() === '---');
  if (sep < 0) fail('séparateur « --- » introuvable');

  const header = new Map<string, string>();
  for (let i = 0; i < sep; i++) {
    const line = lines[i]!;
    if (line.trim() === '') continue;
    const c = line.indexOf(':');
    if (c < 0) fail(`ligne d'en-tête invalide « ${line} » (ligne ${i + 1})`);
    const key = line.slice(0, c).trim();
    if (!HEADER_KEYS.includes(key)) {
      fail(`clé d'en-tête inconnue « ${key} » (ligne ${i + 1})`);
    }
    if (header.has(key)) fail(`clé d'en-tête en double « ${key} » (ligne ${i + 1})`);
    header.set(key, line.slice(c + 1).trim());
  }

  const name = header.get('name');
  if (!name) fail('en-tête « name » manquant');
  const world = header.get('world');
  if (!world) fail('en-tête « world » manquant');
  if (!(WORLDS as readonly string[]).includes(world!)) fail(`monde inconnu « ${world} »`);
  let timeLimitSec: number | null = null;
  const time = header.get('time');
  if (time !== undefined) {
    if (!/^\d+$/.test(time) || Number(time) <= 0) fail(`durée invalide « ${time} »`);
    timeLimitSec = Number(time);
  }

  // powers: aimant=3 double=0 teleport=1 (chaque pouvoir au plus une fois, charges entières >= 0)
  let powers: Partial<Record<PowerId, number>> | undefined;
  const powersText = header.get('powers');
  if (powersText !== undefined) {
    powers = {};
    for (const token of powersText.split(/\s+/).filter((t) => t !== '')) {
      const m = /^([a-z]+)=(\d+)$/.exec(token);
      if (!m) fail(`charge de pouvoir invalide « ${token} » (attendu : aimant=2)`);
      const power = m![1]! as PowerId;
      if (!POWER_IDS.includes(power)) fail(`pouvoir inconnu « ${m![1]} »`);
      if (powers[power] !== undefined) fail(`pouvoir « ${power} » en double`);
      powers[power] = Number(m![2]);
    }
  }

  // rhythm: 40,40 (ticks dangereux, ticks calmes ; entiers > 0)
  let rhythm: Rhythm = { ...DEFAULT_RHYTHM };
  const rhythmText = header.get('rhythm');
  if (rhythmText !== undefined) {
    const m = /^(\d+)\s*,\s*(\d+)$/.exec(rhythmText);
    if (!m || Number(m[1]) <= 0 || Number(m[2]) <= 0) {
      fail(`rythme invalide « ${rhythmText} » (attendu : 40,40 en ticks)`);
    }
    rhythm = { on: Number(m![1]), off: Number(m![2]) };
  }

  // buttons: 1,1,2,2 (pour 1 à 4 joueurs) ou une seule valeur pour tous
  let buttonsText: number[] | null = null;
  const bt = header.get('buttons');
  if (bt !== undefined) {
    if (!/^\d+(\s*,\s*\d+){3}$/.test(bt) && !/^\d+$/.test(bt)) {
      fail(`boutons requis invalides « ${bt} » (attendu : 1,1,2,2 ou un seul nombre)`);
    }
    buttonsText = bt.split(',').map((v) => Number(v.trim()));
  }

  const rows = lines.slice(sep + 1);
  while (rows.length > 0 && rows[rows.length - 1]!.trim() === '') rows.pop();
  if (rows.length === 0) fail('grille vide');

  const width = Math.max(...rows.map((r) => r.length));
  const height = rows.length;
  const terrain: Terrain[] = new Array<Terrain>(width * height).fill('floor');
  const boxes: BoxDef[] = [];
  const items: ItemDef[] = [];
  const goalColors: Record<number, BoxColor> = {};
  let player1: Vec | null = null;
  const extra: (Vec | null)[] = [null, null, null]; // joueurs 2..4
  const goals = new Map<string, number>(); // couleur ('' = ordinaire) → nombre d'objectifs

  for (let y = 0; y < height; y++) {
    const row = rows[y]!;
    for (let x = 0; x < row.length; x++) {
      const ch = row[x]!;
      const at = (): string => `(ligne ${y + 1}, colonne ${x + 1})`;
      let t: Terrain = 'floor';
      switch (ch) {
        case '#':
          t = 'wall';
          break;
        case ' ':
        case '-':
          break;
        case '.':
          t = 'goal';
          break;
        case '$':
          boxes.push({ x, y, weight: 1 });
          break;
        case '*':
          t = 'goal';
          boxes.push({ x, y, weight: 1 });
          break;
        case '@':
        case '+':
          if (player1) fail(`plusieurs joueurs 1 ${at()}`);
          player1 = { x, y };
          if (ch === '+') t = 'goal';
          break;
        case '2':
        case '3':
        case '4': {
          const k = Number(ch) - 2;
          if (extra[k]) fail(`joueur ${ch} en double ${at()}`);
          extra[k] = { x, y };
          break;
        }
        default: {
          const w = HEAVY[ch];
          const lower = ch.toLowerCase();
          if (w !== undefined) {
            boxes.push({ x, y, weight: w });
            if (ch >= 'a') t = 'goal';
          } else if (TERRAIN_SYMBOLS[ch] !== undefined) {
            t = TERRAIN_SYMBOLS[ch]!;
          } else if (ITEM_SYMBOLS[lower] !== undefined) {
            items.push({ x, y, ...ITEM_SYMBOLS[lower]! });
            if (ch !== lower) boxes.push({ x, y, weight: 1 }); // objet caché sous une caisse
          } else if (COLOR_SYMBOLS[lower] !== undefined) {
            const color = COLOR_SYMBOLS[lower]!;
            if (ch === lower) {
              t = 'goal';
              goalColors[y * width + x] = color;
            } else {
              boxes.push({ x, y, weight: 1, color });
            }
          } else {
            fail(`symbole inconnu « ${ch} » ${at()}`);
          }
        }
      }
      terrain[y * width + x] = t;
      if (t === 'goal') {
        const c = goalColors[y * width + x] ?? '';
        goals.set(c, (goals.get(c) ?? 0) + 1);
      }
    }
  }

  if (!player1) fail('joueur 1 (« @ » ou « + ») manquant');
  const starts: Vec[] = [player1!];
  let missing = false;
  for (let k = 0; k < 3; k++) {
    const p = extra[k];
    if (p) {
      if (missing) fail(`joueur ${k + 2} présent alors qu'un joueur précédent manque`);
      starts.push(p);
    } else {
      missing = true;
    }
  }
  // Au moins autant de caisses que d'objectifs, couleur par couleur (les caisses en trop servent
  // à boucher la lave ou les trappes).
  for (const [c, n] of goals) {
    const b = boxes.filter((box) => (box.color ?? '') === c).length;
    if (b < n) {
      const what = c === '' ? '' : ` ${c}`;
      fail(`${b} caisse(s)${what} pour ${n} objectif(s)${what} : il faut au moins autant de caisses que d'objectifs`);
    }
  }

  const buttons = terrain.filter((t) => t === 'button').length;
  const doors = terrain.filter((t) => t === 'door').length;
  if (doors > 0 && buttons === 0) fail('porte sans bouton');
  if (buttons > 0 && doors === 0) fail('bouton sans porte');
  let buttonsNeeded: [number, number, number, number] = [buttons, buttons, buttons, buttons];
  if (buttonsText) {
    if (buttons === 0) fail('en-tête « buttons » sans bouton dans la grille');
    const v = buttonsText.length === 1 ? [0, 0, 0, 0].map(() => buttonsText![0]!) : buttonsText;
    if (v.some((n) => n > buttons)) fail(`boutons requis « ${bt} » : le niveau n'a que ${buttons} bouton(s)`);
    buttonsNeeded = [v[0]!, v[1]!, v[2]!, v[3]!];
  }

  return {
    id,
    name: name!,
    world: world as WorldId,
    timeLimitSec,
    width,
    height,
    terrain,
    boxes,
    starts,
    ...(powers ? { powers } : {}),
    goalColors,
    items,
    rhythm,
    buttonsNeeded,
  };
}

export function terrainAt(level: LevelDef, x: number, y: number): Terrain {
  if (x < 0 || y < 0 || x >= level.width || y >= level.height) return 'wall';
  return level.terrain[y * level.width + x]!;
}
