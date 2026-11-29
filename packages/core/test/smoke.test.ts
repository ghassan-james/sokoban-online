import { describe, expect, it } from 'vitest';
import { TICK_MS } from '@sokoban/core';

describe('core smoke', () => {
  it('exposes the tick duration', () => {
    expect(TICK_MS).toBe(100);
  });
});
