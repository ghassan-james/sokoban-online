// Chargement des niveaux du dépôt (levels/) depuis le disque.

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseLevel } from '@sokoban/core';
import type { LevelDef } from '@sokoban/core';

/** Dossier levels/ à la racine du dépôt, résolu depuis ce fichier (pas depuis cwd). */
export const LEVELS_DIR = resolve(import.meta.dirname, '../../../levels');

interface LevelManifest {
  main: string[];
  coop: string[];
}

/** Lit le manifeste et tous les niveaux ; l'id d'un niveau est son chemin sans « .txt ». */
export function loadLevels(dir: string = LEVELS_DIR): Map<string, LevelDef> {
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as LevelManifest;
  const levels = new Map<string, LevelDef>();
  for (const file of [...manifest.main, ...manifest.coop]) {
    const id = file.replace(/\.txt$/, '');
    levels.set(id, parseLevel(id, readFileSync(join(dir, file), 'utf8')));
  }
  return levels;
}

let cache: Map<string, LevelDef> | null = null;

/** Niveaux chargés une seule fois par processus. */
export function getLevels(): Map<string, LevelDef> {
  cache ??= loadLevels();
  return cache;
}
