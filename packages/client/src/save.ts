// Sauvegarde locale (progression, score, temps des niveaux solo, pouvoirs déjà annoncés, dernier
// monde joué). Pur : pas de Phaser.

import { COOP_TIME_CHOICES_SEC, parsePowers, WORLDS } from '@sokoban/core';
import type { PowerId, WorldId } from '@sokoban/core';

export interface SaveData {
  /** Nombre de niveaux principaux accessibles (1 = seulement le niveau 1). */
  unlockedMain: number;
  completed: string[];
  score: number;
  /** Temps d'un niveau solo : une valeur de `COOP_TIME_CHOICES_SEC` (secondes), ou null = sans limite. */
  timeLimitSec: number | null;
  /** Pouvoirs déjà annoncés par « Nouveau pouvoir : … ! » (une seule fois chacun). */
  seenPowers: PowerId[];
  /** Monde du dernier niveau joué (fond des menus) ; null : aucun encore. */
  lastWorld: WorldId | null;
}

export const SAVE_KEY = 'sokoban-online/save/v1';
export const WIN_POINTS = 10;
/** Temps solo par défaut : 5 min. */
export const DEFAULT_SOLO_TIME_SEC = 300;

function defaults(): SaveData {
  return { unlockedMain: 1, completed: [], score: 0, timeLimitSec: DEFAULT_SOLO_TIME_SEC, seenPowers: [], lastWorld: null };
}

/** Durées proposées (sans « Sans limite »), dans l'ordre croissant. */
const TIMED_CHOICES = COOP_TIME_CHOICES_SEC.filter((t): t is number => t !== null);

/**
 * Temps solo lu depuis la sauvegarde. null : sans limite. Un nombre hors des choix (ancien curseur,
 * de 30 s à 10 min) prend le choix le plus proche ; à égale distance, le plus long. Absent ou
 * illisible : 5 min.
 */
export function parseSoloTime(v: unknown): number | null {
  if (v === null) return null;
  if (typeof v !== 'number' || !Number.isFinite(v)) return DEFAULT_SOLO_TIME_SEC;
  let best = TIMED_CHOICES[0]!;
  for (const t of TIMED_CHOICES) if (Math.abs(t - v) <= Math.abs(best - v)) best = t;
  return best;
}

/** Choix suivant du bouton « Temps » : 3, 5, 10, 20 min, sans limite, puis de nouveau 3 min. */
export function nextSoloTime(sec: number | null): number | null {
  const i = COOP_TIME_CHOICES_SEC.indexOf(sec);
  const next = COOP_TIME_CHOICES_SEC[(i + 1) % COOP_TIME_CHOICES_SEC.length];
  return next === undefined ? DEFAULT_SOLO_TIME_SEC : next;
}

function defaultStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function resolve(storage: Storage | null | undefined): Storage | null {
  return storage === undefined ? defaultStorage() : storage;
}

function int(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : fallback;
}

export function loadSave(storage?: Storage | null): SaveData {
  const out = defaults();
  try {
    const raw = resolve(storage)?.getItem(SAVE_KEY);
    if (!raw) return out;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return out;
    const p = parsed as Record<string, unknown>;
    out.unlockedMain = Math.max(1, int(p.unlockedMain, 1));
    out.score = Math.max(0, int(p.score, 0));
    out.timeLimitSec = parseSoloTime(p.timeLimitSec);
    out.seenPowers = parsePowers(p.seenPowers);
    out.lastWorld = (WORLDS as readonly unknown[]).includes(p.lastWorld) ? (p.lastWorld as WorldId) : null;
    if (Array.isArray(p.completed)) {
      out.completed = [...new Set(p.completed.filter((x): x is string => typeof x === 'string'))];
    }
    return out;
  } catch {
    return defaults();
  }
}

export function writeSave(data: SaveData, storage?: Storage | null): void {
  try {
    resolve(storage)?.setItem(SAVE_KEY, JSON.stringify(data));
  } catch {
    // Stockage indisponible (navigation privée, quota) : on joue sans sauvegarde.
  }
}

/** Enregistre une victoire : +10 points la première fois, débloque le niveau suivant. */
export function recordWin(data: SaveData, levelId: string, mainCount: number): SaveData {
  const first = !data.completed.includes(levelId);
  const next: SaveData = {
    ...data,
    completed: first ? [...data.completed, levelId] : data.completed,
    score: first ? data.score + WIN_POINTS : data.score,
  };
  const m = /^main\/(\d+)$/.exec(levelId);
  if (m) {
    const n = Number(m[1]);
    next.unlockedMain = Math.max(data.unlockedMain, Math.min(mainCount, n + 1));
  }
  return next;
}

/** Note des pouvoirs comme annoncés (sans doublon). */
export function markPowersSeen(data: SaveData, powers: readonly PowerId[]): SaveData {
  return { ...data, seenPowers: parsePowers([...data.seenPowers, ...powers]) };
}
