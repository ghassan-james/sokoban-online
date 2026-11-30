// Pouvoirs : déblocage par la progression et charges par niveau (fonctions pures).

import { POWER_IDS, WORLDS } from './types';
import type { LevelDef, PowerId, WorldId } from './types';

/** Premier niveau principal qui débloque chaque pouvoir (Prairie, Volcan, Ciel). */
export const POWER_UNLOCK_LEVEL: Readonly<Record<PowerId, number>> = { aimant: 21, double: 61, teleport: 101 };

/** Monde à partir duquel chaque pouvoir a des charges par défaut. */
const POWER_WORLD: Readonly<Record<PowerId, WorldId>> = { aimant: 'prairie', double: 'volcan', teleport: 'ciel' };

/** Charges par défaut dans un monde où le pouvoir existe déjà. */
const DEFAULT_CHARGES: Readonly<Record<PowerId, number>> = { aimant: 2, double: 1, teleport: 1 };

/** Pouvoirs débloqués quand les niveaux principaux 1 à `unlockedMain` sont atteints. */
export function unlockedPowers(unlockedMain: number): PowerId[] {
  return POWER_IDS.filter((p) => unlockedMain >= POWER_UNLOCK_LEVEL[p]);
}

/** Charges de chaque pouvoir dans ce niveau : en-tête `powers:`, sinon valeur par défaut de son monde. */
export function levelCharges(level: LevelDef): Record<PowerId, number> {
  const w = WORLDS.indexOf(level.world);
  const out = { aimant: 0, double: 0, teleport: 0 };
  for (const p of POWER_IDS) {
    out[p] = level.powers?.[p] ?? (w >= WORLDS.indexOf(POWER_WORLD[p]) ? DEFAULT_CHARGES[p] : 0);
  }
  return out;
}
