// Encoches et coins arrondis (safe-area-inset) : lus une fois par mise en page, grâce à un
// élément invisible dont les marges valent env(safe-area-inset-*). La méta viewport
// `viewport-fit=cover` (index.html) laisse le jeu occuper tout l'écran, encoches comprises.

import { NO_INSETS, type Insets } from './touchControls';

let probe: HTMLElement | null = null;

export function readInsets(): Insets {
  try {
    if (!probe) {
      probe = document.createElement('div');
      probe.style.cssText =
        'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
        'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
      document.body.appendChild(probe);
    }
    const cs = getComputedStyle(probe);
    const px = (v: string): number => Math.max(0, Math.round(parseFloat(v) || 0));
    return { top: px(cs.paddingTop), right: px(cs.paddingRight), bottom: px(cs.paddingBottom), left: px(cs.paddingLeft) };
  } catch {
    return NO_INSETS;
  }
}
