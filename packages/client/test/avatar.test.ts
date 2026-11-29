import { describe, expect, it } from 'vitest';
import { AVATAR_CHOICES, AVATAR_PRESETS, DEFAULT_AVATAR, type AvatarConfig } from '@sokoban/core';
import {
  ALL_FRAMES,
  AVATAR_POSES,
  AVATAR_VIEWS,
  frameKey,
  FRAME_H,
  FRAME_W,
  playerPose,
  viewForFacing,
  walkPose,
} from '../src/avatar/frames';
import { mix, outline } from '../src/avatar/palette';
import { AVATAR_KEY, loadAvatar, saveAvatar } from '../src/avatar/storage';
import { frameContent, frameSvg, sheetSvg } from '../src/avatar/svg';

/** Faux localStorage en mémoire. */
function memoryStorage(init: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(init));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
}

/** Rectangle englobant grossier des formes d'un fragment SVG (centres et rayons, points des tracés). */
function bounds(svg: string): { minX: number; maxX: number; minY: number; maxY: number } {
  const xs: number[] = [];
  const ys: number[] = [];
  const num = (tag: string, name: string): number => Number(new RegExp(`${name}="(-?[\\d.]+)"`).exec(tag)?.[1] ?? NaN);
  for (const tag of svg.match(/<(ellipse|circle|rect|path)[^>]*>/g) ?? []) {
    if (tag.includes('stroke-width') && tag.includes('fill="none"')) continue; // traits fins (détails)
    if (tag.startsWith('<path')) {
      const d = /d="([^"]+)"/.exec(tag)![1]!;
      for (const m of d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)) {
        xs.push(Number(m[1]));
        ys.push(Number(m[2]));
      }
    } else if (tag.startsWith('<rect')) {
      const x = num(tag, 'x');
      const y = num(tag, 'y');
      xs.push(x, x + num(tag, 'width'));
      ys.push(y, y + num(tag, 'height'));
    } else {
      const cx = num(tag, 'cx');
      const cy = num(tag, 'cy');
      const rx = tag.startsWith('<circle') ? num(tag, 'r') : num(tag, 'rx');
      const ry = tag.startsWith('<circle') ? num(tag, 'r') : num(tag, 'ry');
      xs.push(cx - rx, cx + rx);
      ys.push(cy - ry, cy + ry);
    }
  }
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

const every = (part: keyof AvatarConfig): AvatarConfig[] =>
  Array.from({ length: AVATAR_CHOICES[part] }, (_, i) => ({ ...DEFAULT_AVATAR, [part]: i }));

describe('frames', () => {
  it('28 images : 4 vues × 7 poses', () => {
    expect(ALL_FRAMES).toHaveLength(AVATAR_VIEWS.length * AVATAR_POSES.length);
    expect(ALL_FRAMES).toHaveLength(28);
    expect(AVATAR_POSES.filter((p) => p.startsWith('walk'))).toHaveLength(4);
  });

  it('une diagonale prend la vue de sa composante horizontale', () => {
    expect(viewForFacing('up')).toBe('up');
    expect(viewForFacing('down')).toBe('down');
    expect(viewForFacing('upLeft')).toBe('left');
    expect(viewForFacing('downLeft')).toBe('left');
    expect(viewForFacing('upRight')).toBe('right');
    expect(viewForFacing('downRight')).toBe('right');
  });

  it('marche : 4 images pour deux cases, en boucle', () => {
    expect([0, 0.49, 0.5, 1, 1.5, 2, 2.75].map(walkPose)).toEqual(['walk0', 'walk0', 'walk1', 'walk2', 'walk3', 'walk0', 'walk1']);
  });

  it('pose : pousse, sinon marche, sinon debout ou clignement', () => {
    expect(playerPose({ pushing: true, moving: true, travel: 1, blink: true })).toBe('push');
    expect(playerPose({ pushing: false, moving: true, travel: 1, blink: true })).toBe('walk2');
    expect(playerPose({ pushing: false, moving: false, travel: 1, blink: true })).toBe('blink');
    expect(playerPose({ pushing: false, moving: false, travel: 1, blink: false })).toBe('stand');
  });

  it('clé de texture par avatar, vue et pose', () => {
    expect(frameKey({ skin: 1, hair: 2, hairColor: 3, outfit: 4, outfitColor: 5, accessory: 0 }, 'left', 'walk2')).toBe(
      'avatar:1-2-3-4-5-0:left:walk2',
    );
  });
});

describe('svg', () => {
  it('chaque choix de chaque partie, dans chaque vue et pose, donne un SVG propre', () => {
    const all = (['skin', 'hair', 'hairColor', 'outfit', 'outfitColor', 'accessory'] as const).flatMap(every);
    for (const a of all) {
      for (const f of ALL_FRAMES) {
        const s = frameSvg(a, f.view, f.pose);
        expect(s).not.toMatch(/undefined|NaN|null/);
        expect(s.startsWith('<svg')).toBe(true);
      }
    }
  });

  it('déterministe ; deux avatars différents donnent deux dessins différents', () => {
    const a = AVATAR_PRESETS[0]!.avatar;
    expect(frameSvg(a, 'down', 'stand')).toBe(frameSvg({ ...a }, 'down', 'stand'));
    const keys = new Set(AVATAR_PRESETS.map((p) => frameSvg(p.avatar, 'down', 'stand')));
    expect(keys.size).toBe(8);
    for (const part of ['skin', 'hair', 'hairColor', 'outfit', 'outfitColor', 'accessory'] as const) {
      const drawings = new Set(every(part).map((v) => frameSvg(v, 'down', 'stand')));
      expect(drawings.size).toBe(AVATAR_CHOICES[part]);
    }
  });

  it('les poses changent le dessin (marche, pousse, clignement)', () => {
    const a = DEFAULT_AVATAR;
    for (const view of AVATAR_VIEWS) {
      const poses = new Set(['stand', 'walk0', 'walk2', 'push'].map((p) => frameSvg(a, view, p as 'stand')));
      expect(poses.size).toBe(4);
    }
    expect(frameSvg(a, 'down', 'blink')).not.toBe(frameSvg(a, 'down', 'stand'));
    expect(frameSvg(a, 'left', 'blink')).not.toBe(frameSvg(a, 'left', 'stand'));
  });

  it('la vue de droite est la vue de gauche retournée', () => {
    const a = AVATAR_PRESETS[4]!.avatar;
    const right = frameContent(a, 'right', 'walk0');
    expect(right).toContain(`translate(${FRAME_W} 0) scale(-1 1)`);
    expect(right).toContain(frameContent(a, 'left', 'walk0'));
  });

  it('remplit toute la largeur de la case et 1,25 case de haut, pieds en bas', () => {
    expect(FRAME_H / FRAME_W).toBe(1.25);
    for (const a of [...every('hair'), ...every('accessory'), ...AVATAR_PRESETS.map((p) => p.avatar)]) {
      for (const view of ['down', 'up', 'left'] as const) {
        const b = bounds(frameContent(a, view, 'stand'));
        expect(b.minX).toBeLessThanOrEqual(3.5);
        expect(b.maxX).toBeGreaterThanOrEqual(96.5);
        expect(b.minX).toBeGreaterThanOrEqual(-0.5);
        expect(b.maxX).toBeLessThanOrEqual(100.5);
        expect(b.minY).toBeGreaterThanOrEqual(-0.5);
        expect(b.maxY).toBeGreaterThanOrEqual(121);
        expect(b.maxY).toBeLessThanOrEqual(FRAME_H);
      }
    }
  });

  it('planche : une image par case, découpée dans son propre cadre', () => {
    const s = sheetSvg(DEFAULT_AVATAR, ALL_FRAMES, 7, 128, 160);
    expect(s).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="896" height="640"/);
    expect(s.match(/overflow="hidden"/g)).toHaveLength(28);
    expect(s).toContain('<svg x="768" y="480" width="128" height="160"');
  });
});

describe('palette', () => {
  it('mélange de couleurs et contour plus foncé', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(mix('#ff9b8a', '#3a2a3c', 0)).toBe('#ff9b8a');
    const lum = (h: string) => [1, 3, 5].reduce((s, i) => s + Number.parseInt(h.slice(i, i + 2), 16), 0);
    expect(lum(outline('#ffe08a'))).toBeLessThan(lum('#ffe08a') / 2);
  });
});

describe('storage', () => {
  it('rien d’enregistré → null ; enregistrer puis relire', () => {
    const st = memoryStorage();
    expect(loadAvatar(st)).toBeNull();
    const a = AVATAR_PRESETS[5]!.avatar;
    saveAvatar(a, st);
    expect(JSON.parse(st.getItem(AVATAR_KEY)!)).toEqual(a);
    expect(loadAvatar(st)).toEqual(a);
  });

  it('clé sokoban-online/avatar/v1 ; enregistrement abîmé réparé ou ignoré', () => {
    expect(AVATAR_KEY).toBe('sokoban-online/avatar/v1');
    expect(loadAvatar(memoryStorage({ [AVATAR_KEY]: '{pas du json' }))).toBeNull();
    expect(loadAvatar(memoryStorage({ [AVATAR_KEY]: '42' }))).toBeNull();
    expect(loadAvatar(memoryStorage({ [AVATAR_KEY]: '{"skin":4,"hair":77}' }))).toEqual({ ...DEFAULT_AVATAR, skin: 4 });
  });

  it('stockage indisponible : pas d’exception', () => {
    const broken = {
      getItem: () => {
        throw new Error('refusé');
      },
      setItem: () => {
        throw new Error('plein');
      },
    } as unknown as Storage;
    expect(loadAvatar(broken)).toBeNull();
    expect(() => saveAvatar(DEFAULT_AVATAR, broken)).not.toThrow();
    expect(loadAvatar(null)).toBeNull();
  });
});
