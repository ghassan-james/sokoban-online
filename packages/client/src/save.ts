// Sauvegarde locale (progression, score, réglage du chrono, pouvoirs déjà annoncés, dernier monde
// joué). Pur : pas de Phaser.

import { parsePowers, WORLDS } from '@sokoban/core';
import type { PowerId, WorldId } from '@sokoban/core';

export interface SaveData {
  /** Nombre de niveaux principaux accessibles (1 = seulement le niveau 1). */
  unlockedMain: number;
  completed: string[];
  score: number;
  timeLimitSec: number;
  /** Pouvoirs déjà annoncés par « Nouveau pouvoir : … ! » (une seule fois chacun). */
  seenPowers: PowerId[];
  /** Monde du dernier niveau joué (fond des menus) ; null : aucun encore. */
  lastWorld: WorldId | null;
}

export const SAVE_KEY = 'sokoban-online/save/v1';
export const MIN_TIME_SEC = 30;
export const MAX_TIME_SEC = 600;
export const WIN_POINTS = 10;

function defaults(): SaveData {
  return { unlockedMain: 1, completed: [], score: 0, timeLimitSec: 180, seenPowers: [], lastWorld: null };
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
    out.timeLimitSec = Math.min(MAX_TIME_SEC, Math.max(MIN_TIME_SEC, int(p.timeLimitSec, 180)));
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
