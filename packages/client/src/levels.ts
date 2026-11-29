// Chargement des niveaux du dépôt (levels/) : intégrés au bundle par Vite.

import { parseLevel } from '@sokoban/core';
import type { LevelDef } from '@sokoban/core';
import manifest from '../../../levels/manifest.json';

export interface LevelManifest {
  main: string[];
  coop: string[];
}

export interface LevelSet {
  main: LevelDef[];
  coop: LevelDef[];
}

/**
 * Construit le jeu de niveaux à partir du manifeste et du texte des fichiers.
 * `files` est indexé par chemin relatif à levels/ (ex. « main/001.txt »).
 */
export function buildLevelSet(m: LevelManifest, files: Record<string, string>): LevelSet {
  const load = (path: string): LevelDef => {
    const text = files[path];
    if (text === undefined) throw new Error(`Niveau ${path} : fichier introuvable`);
    return parseLevel(path.replace(/\.txt$/, ''), text);
  };
  return { main: m.main.map(load), coop: m.coop.map(load) };
}

let cache: { set: LevelSet; byId: Map<string, LevelDef> } | null = null;

function loaded(): { set: LevelSet; byId: Map<string, LevelDef> } {
  if (!cache) {
    const raw = import.meta.glob<string>('../../../levels/**/*.txt', {
      query: '?raw',
      eager: true,
      import: 'default',
    });
    const files: Record<string, string> = {};
    for (const [key, text] of Object.entries(raw)) {
      files[key.slice(key.lastIndexOf('levels/') + 'levels/'.length)] = text;
    }
    const set = buildLevelSet(manifest as LevelManifest, files);
    const byId = new Map<string, LevelDef>();
    for (const l of [...set.main, ...set.coop]) byId.set(l.id, l);
    cache = { set, byId };
  }
  return cache;
}

export function getLevelSet(): LevelSet {
  return loaded().set;
}

/** Niveau par identifiant (« main/001 », « coop/002 »…). */
export function getLevel(id: string): LevelDef {
  const level = loaded().byId.get(id);
  if (!level) throw new Error(`Niveau inconnu : ${id}`);
  return level;
}

export function hasLevel(id: string): boolean {
  return loaded().byId.has(id);
}
