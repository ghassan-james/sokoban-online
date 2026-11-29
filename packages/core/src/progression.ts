// Progression entre niveaux, partagée par le client et le serveur (fonctions pures).

/** Liste d'un niveau : « main », « coop »… (ce qui précède le « / » de son identifiant). */
const listOf = (levelId: string): string => levelId.slice(0, levelId.indexOf('/') + 1);

/**
 * Niveau qui suit `levelId` dans sa propre liste, dans l'ordre de `ids` (celui du manifeste).
 * Dernier de sa liste ou niveau inconnu : `levelId` lui-même.
 */
export function nextLevelId(levelId: string, ids: readonly string[]): string {
  const list = listOf(levelId);
  const same = ids.filter((id) => listOf(id) === list);
  const i = same.indexOf(levelId);
  return i >= 0 && i + 1 < same.length ? same[i + 1]! : levelId;
}

/**
 * Nombre de niveaux principaux débloqués après une victoire sur `levelId` :
 * main/NNN débloque main/NNN+1 (au plus `maxMain`) ; jamais de recul, rien pour les autres listes.
 */
export function unlockedAfterWin(unlockedMain: number, levelId: string, maxMain: number): number {
  const main = /^main\/(\d+)$/.exec(levelId);
  if (!main) return unlockedMain;
  return Math.max(unlockedMain, Math.min(maxMain, Number(main[1]) + 1));
}
