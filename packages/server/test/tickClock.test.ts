import { describe, expect, it } from 'vitest';
import { TickClock } from '../src/tickClock';

describe('TickClock', () => {
  it("joue un tick toutes les 50 ms en moyenne, même interrogé toutes les 15,6 ms (minuterie Windows)", () => {
    const clock = new TickClock(0, 50);
    let ticks = 0;
    let lastAt = 0;
    let worstLate = 0;
    for (let now = 0; now <= 10_000; now += 15.625) {
      const n = clock.due(now);
      for (let i = 0; i < n; i++) {
        ticks++;
        worstLate = Math.max(worstLate, now - ticks * 50);
      }
      if (n > 0) lastAt = now;
    }
    expect(ticks).toBe(200); // 10 s → 200 ticks (et non ~160 avec un intervalle de 62 ms)
    expect(worstLate).toBeLessThan(15.625); // chaque tick part moins d'une interrogation après son heure
    expect(lastAt).toBeGreaterThan(9_980);
  });

  it('un seul tick par interrogation en temps normal', () => {
    const clock = new TickClock(0, 50);
    const counts: number[] = [];
    for (let now = 10; now <= 2000; now += 10) counts.push(clock.due(now));
    expect(Math.max(...counts)).toBe(1);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(40);
  });

  it('après un long gel, rattrape au plus 5 ticks puis reprend le rythme', () => {
    const clock = new TickClock(0, 50);
    expect(clock.due(100)).toBe(2);
    expect(clock.due(5000)).toBe(5);
    expect(clock.due(5010)).toBe(0);
    expect(clock.due(5050)).toBe(1);
  });
});
