// Résolution des conflits entre déplacements simultanés, partagée par les pas des joueurs
// (chaînes, pouvoirs) et les déplacements forcés (glace, tapis roulants). Pure et déterministe.

/** Un déplacement d'une case : un joueur ou une caisse. */
export interface Move {
  kind: 'player' | 'box';
  id: number;
  toX: number;
  toY: number;
}

/** Des déplacements qui réussissent ou échouent ensemble (une chaîne, un pouvoir, une glissade). */
export interface MoveGroup {
  moves: Move[];
  ok: boolean;
}

export const cellKey = (x: number, y: number): string => `${x},${y}`;
export const entityKey = (kind: 'player' | 'box', id: number): string => `${kind}:${id}`;

/**
 * Fait échouer (`ok = false`) les groupes en conflit, jusqu'à stabilité :
 * a) deux groupes visent la même case                → ils échouent tous ;
 * b) deux groupes déplacent le même objet            → ils échouent tous ;
 * c) destination occupée par un objet qui ne bouge pas → le groupe échoue ;
 * d) deux groupes échangent leurs objets face à face  → ils échouent tous (on ne se traverse pas).
 * `occupants` : case → objet qui l'occupe avant ces déplacements (les fantômes n'occupent rien).
 * Le résultat ne dépend pas de l'ordre des groupes.
 */
export function resolveConflicts(groups: MoveGroup[], occupants: ReadonlyMap<string, string>): void {
  const cellOf = new Map<string, string>();
  for (const [cell, entity] of occupants) cellOf.set(entity, cell);
  for (let changed = true; changed; ) {
    changed = false;
    const live = groups.filter((g) => g.ok);
    const byCell = new Map<string, Set<MoveGroup>>();
    const byEntity = new Map<string, Set<MoveGroup>>();
    const target = new Map<string, string>(); // objet → case visée
    for (const g of live) {
      for (const m of g.moves) {
        const ck = cellKey(m.toX, m.toY);
        const ek = entityKey(m.kind, m.id);
        if (!byCell.has(ck)) byCell.set(ck, new Set());
        byCell.get(ck)!.add(g);
        if (!byEntity.has(ek)) byEntity.set(ek, new Set());
        byEntity.get(ek)!.add(g);
        target.set(ek, ck);
      }
    }
    const failed = new Set<MoveGroup>();
    for (const group of [...byCell.values(), ...byEntity.values()]) {
      if (group.size > 1) for (const g of group) failed.add(g);
    }
    for (const g of live) {
      for (const m of g.moves) {
        const occupant = occupants.get(cellKey(m.toX, m.toY));
        if (occupant === undefined) continue;
        const movers = byEntity.get(occupant);
        // c) l'occupant reste en place.
        if (!movers) failed.add(g);
        // d) l'occupant, déplacé par un autre groupe, vient sur la case que quitte cet objet.
        else if (!movers.has(g) && target.get(occupant) === cellOf.get(entityKey(m.kind, m.id))) failed.add(g);
      }
    }
    for (const g of failed) {
      g.ok = false;
      changed = true;
    }
  }
}
