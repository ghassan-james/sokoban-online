import { describe, expect, it, vi } from 'vitest';
import { gateIntent } from '../src/session/intentGate';

describe('gateIntent', () => {
  it('transmet les intentions quand aucune fenêtre n’est ouverte', () => {
    const send = vi.fn();
    const gated = gateIntent(() => false, send);
    gated('left');
    gated(null);
    expect(send.mock.calls).toEqual([['left'], [null]]);
  });

  it('ignore les intentions pendant une fenêtre et ne les rejoue pas à la fermeture', () => {
    const send = vi.fn();
    let open = false;
    const gated = gateIntent(() => open, send);
    open = true;
    gated('up');
    gated(null);
    open = false;
    expect(send).not.toHaveBeenCalled();
    gated('down');
    expect(send).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith('down');
  });
});
