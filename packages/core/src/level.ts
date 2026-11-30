import { POWER_IDS, WORLDS } from './types';
import type { BoxDef, LevelDef, PowerId, Terrain, Vec, WorldId } from './types';

const HEAVY: Record<string, 2 | 3 | 4> = { A: 2, B: 3, C: 4, a: 2, b: 3, c: 4 };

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
    if (key !== 'name' && key !== 'world' && key !== 'time' && key !== 'powers') {
      fail(`clé d'en-tête inconnue « ${key} » (ligne ${i + 1})`);
    }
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

  const rows = lines.slice(sep + 1);
  while (rows.length > 0 && rows[rows.length - 1]!.trim() === '') rows.pop();
  if (rows.length === 0) fail('grille vide');

  const width = Math.max(...rows.map((r) => r.length));
  const height = rows.length;
  const terrain: Terrain[] = new Array<Terrain>(width * height).fill('floor');
  const boxes: BoxDef[] = [];
  let player1: Vec | null = null;
  const extra: (Vec | null)[] = [null, null, null]; // joueurs 2..4
  let goals = 0;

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
          if (w === undefined) {
            fail(`symbole inconnu « ${ch} » ${at()}`);
            break;
          }
          boxes.push({ x, y, weight: w });
          if (ch >= 'a') t = 'goal';
        }
      }
      terrain[y * width + x] = t;
      if (t === 'goal') goals++;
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
  if (boxes.length !== goals) {
    fail(`${boxes.length} caisse(s) pour ${goals} objectif(s) : les nombres doivent être égaux`);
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
  };
}

export function terrainAt(level: LevelDef, x: number, y: number): Terrain {
  if (x < 0 || y < 0 || x >= level.width || y >= level.height) return 'wall';
  return level.terrain[y * level.width + x]!;
}
