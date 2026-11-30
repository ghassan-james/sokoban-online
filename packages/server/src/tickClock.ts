// Cadence des ticks de la partie, sans dérive. Un setInterval(TICK_MS) se recale sur la fin de
// chaque rappel et sur la résolution de la minuterie du système : sous Windows (15,6 ms), 50 ms
// deviennent environ 62 ms, si bien que le serveur prend du retard sur les clients, dont la
// prédiction compte TICK_MS par tick. On interroge donc l'horloge souvent (TICK_POLL_MS) et on
// joue les ticks dus depuis le début de la partie.

/** Intervalle d'interrogation de l'horloge (bien plus court qu'un tick). */
export const TICK_POLL_MS = 10;

export class TickClock {
  private played = 0;

  constructor(
    private start: number,
    private readonly tickMs: number,
    /** Rattrapage maximal en une fois (processus gelé, machine en veille) : le reste est oublié. */
    private readonly maxCatchUp = 5,
  ) {}

  /** Nombre de ticks à jouer à l'instant `now` (ms, horloge monotone). */
  due(now: number): number {
    const target = Math.floor((now - this.start) / this.tickMs);
    let n = Math.max(0, target - this.played);
    if (n > this.maxCatchUp) {
      // Trop de retard : on repart d'ici sans rejouer le temps perdu.
      this.start += (n - this.maxCatchUp) * this.tickMs;
      n = this.maxCatchUp;
    }
    this.played += n;
    return n;
  }
}
