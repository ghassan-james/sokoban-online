#!/usr/bin/env python3
"""Pièces des personnages, tirées du perso de base (playerDown/Up/Left/Right.png).

Produit dans packages/client/public/assets/sprites/ :
  - avatarParts.png : couleurs d'origine de chaque pièce (RGBA) ;
  - avatarZones.png : zone de chaque pixel (canal rouge = numéro de zone × 16).

Le client (src/avatar/parts.ts) superpose les pièces (cheveux de derrière, corps, cheveux de
devant) puis recolore chaque zone en gardant les nuances. Disposition de l'atlas : une rangée par
vue (face, dos, gauche, droite), et dans chaque rangée, des cases de CELL_W × CELL_H :
  - 9 corps : tenue 0..2 × image (debout, pas A, pas B) ;
  - 6 cheveux de derrière (coiffure 0..5), puis 6 cheveux de devant.
Le corps de la tenue 0 + les cheveux de devant de la coiffure 0 redonnent exactement l'image
d'origine (rognée au cadre commun).

Usage : python tools/assets/avatar_parts.py [dossier_de_debug]
Dépendances : numpy, Pillow.
"""
from __future__ import annotations

import colorsys
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SPRITES = ROOT / 'packages' / 'client' / 'public' / 'assets' / 'sprites'
VIEWS = ['down', 'up', 'left', 'right']
FILES = {'down': 'playerDown.png', 'up': 'playerUp.png', 'left': 'playerLeft.png', 'right': 'playerRight.png'}

# Cadre commun à toutes les vues (dans l'image 128 × 128 d'origine).
CROP_X, CROP_Y, CELL_W, CELL_H = 21, 19, 86, 109
OUTFITS = 3
FRAMES = 3  # debout, pas A, pas B
HAIRS = 6

# Zones (doivent correspondre à src/avatar/parts.ts).
KEEP, SKIN, HAIR, EYES, SHIRT, OUTFIT, GLOVES, SHOES = range(8)

S = 128


# --- Outils de masques (sans scipy) ---------------------------------------------------------

def shift(m: np.ndarray, dx: int, dy: int, fill=False) -> np.ndarray:
    out = np.full_like(m, fill)
    h, w = m.shape[:2]
    xs0, xs1 = max(0, -dx), min(w, w - dx)
    ys0, ys1 = max(0, -dy), min(h, h - dy)
    out[ys0 + dy:ys1 + dy, xs0 + dx:xs1 + dx] = m[ys0:ys1, xs0:xs1]
    return out


def dilate(m: np.ndarray, r: int = 1, diag: bool = True) -> np.ndarray:
    out = m.copy()
    for _ in range(r):
        cur = out.copy()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)) + (((1, 1), (1, -1), (-1, 1), (-1, -1)) if diag else ()):
            cur |= shift(out, dx, dy)
        out = cur
    return out


def erode(m: np.ndarray, r: int = 1, diag: bool = True) -> np.ndarray:
    return ~dilate(~m, r, diag)


def ellipse(cx: float, cy: float, rx: float, ry: float) -> np.ndarray:
    y, x = np.mgrid[0:S, 0:S]
    return ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1


def poly(points: list[tuple[float, float]]) -> np.ndarray:
    from PIL import ImageDraw
    im = Image.new('L', (S, S), 0)
    ImageDraw.Draw(im).polygon(points, fill=255)
    return np.asarray(im) > 0


def rect(x0: int, y0: int, x1: int, y1: int) -> np.ndarray:
    m = np.zeros((S, S), bool)
    m[y0:y1, x0:x1] = True
    return m


def mirror(m: np.ndarray) -> np.ndarray:
    return m[:, ::-1].copy()


def lum(rgb: np.ndarray) -> np.ndarray:
    return (0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]) / 255


# --- Paramètres de chaque vue (repères mesurés sur les images de base) ------------------------

def params(view: str) -> dict:
    """Repères en pixels de l'image 128 × 128 ; la droite est le miroir de la gauche."""
    if view == 'right':
        p = params('left')
        out = {}
        for k, v in p.items():
            out[k] = mirror(v) if isinstance(v, np.ndarray) else v
        out['mirror'] = True
        out['split_x'] = 127 - p['split_x'] + 1
        return out
    if view == 'down':
        return dict(
            head=rect(0, 0, S, 63) | rect(47, 63, 82, 71),
            skull=ellipse(64.5, 49, 24.5, 21),
            eyes=rect(51, 55, 62, 64) | rect(67, 55, 79, 64),
            hair_floor=63,
            glove_top=84, shoe_top=112, waist=93, crotch=101, hem=103, skirt=106, split_x=64, mirror=False,
        )
    if view == 'up':
        return dict(
            head=rect(0, 0, S, 65) | rect(44, 65, 85, 69),
            skull=ellipse(64.5, 47, 23.5, 20),
            eyes=np.zeros((S, S), bool),
            hair_floor=66,
            glove_top=89, shoe_top=112, waist=93, crotch=102, hem=103, skirt=106, split_x=64, mirror=False,
        )
    # gauche
    return dict(
        head=rect(0, 0, S, 69) & ~rect(70, 63, S, 69) | rect(40, 69, 62, 71),
        skull=ellipse(61, 49, 20, 21),
        eyes=rect(47, 57, 57, 64),
        hair_floor=69,
        glove_top=88, shoe_top=112, waist=93, crotch=101, hem=103, skirt=106, split_x=64, mirror=False,
    )


# --- Classement des pixels en zones -------------------------------------------------------------

def classify(view: str, rgba: np.ndarray) -> np.ndarray:
    P = params(view)
    a = rgba[..., 3]
    rgb = rgba[..., :3] / 255.0
    hsv = np.zeros_like(rgb)
    for y in range(S):
        for x in range(S):
            hsv[y, x] = colorsys.rgb_to_hsv(*rgb[y, x])
    h, s, v = hsv[..., 0] * 360, hsv[..., 1], hsv[..., 2]
    opaque = a >= 200
    dark = v < 0.16
    zone = np.zeros((S, S), np.int32)
    seed = opaque & ~dark
    head = P['head']
    teal = (h >= 170) & (h <= 230) & (s > 0.3)
    blue = (h > 205) & (h <= 260) & (s > 0.3) & (v > 0.25)
    yellow = (h >= 28) & (h <= 66) & (s > 0.5) & (v > 0.3)
    warm = ((h < 30) | (h > 320)) & (s > 0.2)
    skin_body = ((h < 30) | (h > 320)) & (s > 0.33)
    eye_like = ((h >= 150) & (h <= 260) & (s > 0.08)) | (v < 0.35) | ((s < 0.06) & (v > 0.9))
    # Tête : cheveux (bleu nuit), yeux, peau.
    zone[seed & head & teal & (v < 0.55)] = HAIR
    zone[seed & head & ~(teal & (v < 0.55))] = SKIN
    zone[seed & P['eyes'] & eye_like] = EYES
    body = seed & ~head
    zone[body & blue] = OUTFIT
    zone[body & ~blue & skin_body] = SKIN
    zone[body & ~blue & ~skin_body] = SHIRT
    zone[body & yellow & (np.mgrid[0:S, 0:S][0] >= P['glove_top'])] = GLOVES
    ys = np.mgrid[0:S, 0:S][0]
    # Reflets clairs sur la salopette (sous les manches, il n'y a plus de t-shirt).
    zone[body & (zone == SHIRT) & (ys >= P['glove_top'] + 6)] = OUTFIT
    zone[body & ~blue & (ys >= P['shoe_top'])] = SHOES
    # Petits points isolés : zone majoritaire des voisins.
    for _ in range(2):
        for z in (SHIRT, SKIN, OUTFIT):
            m = zone == z
            count = sum(shift(m, dx, dy).astype(int) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)))
            lonely = m & (count <= 1) & body
            if lonely.any():
                for zz in (SHIRT, SKIN, OUTFIT, GLOVES):
                    if zz == z:
                        continue
                    c = sum(shift(zone == zz, dx, dy).astype(int) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)))
                    zone[lonely & (c >= 4)] = zz
    # Pixels sombres à l'intérieur : zone du voisin coloré le plus proche ; le contour extérieur
    # (près du transparent) reste tel quel.
    outside = a < 100
    edge = dilate(outside, 2)
    inner_dark = opaque & dark & ~edge
    todo = inner_dark.copy()
    for _ in range(6):
        if not todo.any():
            break
        new = zone.copy()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nb = shift(zone, dx, dy, 0)
            take = todo & (new == KEEP) & (nb != KEEP)
            new[take] = nb[take]
        todo &= new == KEEP
        zone = new
    # Les yeux sombres (pupilles) restent dans les yeux.
    zone[opaque & P['eyes'] & dark & ~edge] = EYES
    # Chaussures : tout ce qui est sombre en bas.
    zone[opaque & dark & ~edge & (ys >= P['shoe_top'])] = SHOES
    return zone


ZONE_COLORS = {
    KEEP: (40, 40, 40), SKIN: (255, 190, 150), HAIR: (30, 90, 200), EYES: (0, 255, 255), SHIRT: (240, 240, 240),
    OUTFIT: (60, 60, 255), GLOVES: (255, 220, 0), SHOES: (130, 70, 20),
}


def zone_preview(rgba: np.ndarray, zone: np.ndarray, scale: int = 6) -> Image.Image:
    out = np.zeros((S, S, 3), np.uint8)
    out[:] = (255, 0, 255)
    for z, c in ZONE_COLORS.items():
        out[(zone == z) & (rgba[..., 3] > 20)] = c
    im = Image.fromarray(out).crop((CROP_X, CROP_Y, CROP_X + CELL_W, CROP_Y + CELL_H))
    return im.resize((CELL_W * scale, CELL_H * scale), Image.NEAREST)


# --- Teintes et peinture ---------------------------------------------------------------------

def hexes(*cs: str) -> np.ndarray:
    return np.array([[int(c[i:i + 2], 16) for i in (0, 2, 4)] for c in cs], float)


# Gammes de peinture des nouvelles pièces (du plus sombre au plus clair), relevées sur le perso de base.
HAIR_FILL = hexes('000814', '061e2a', '0c3a4f', '164a60', '1e6279')
SHIRT_FILL = hexes('331d31', '9a8d7f', 'c6c9c3', 'eff2d8', 'ffffff')
SKIN_FILL = hexes('502916', 'c47265', 'e9a482', 'f8d3b6', 'ffe7c7')
OUTFIT_FILL = hexes('211033', '3049b7', '4e7bd6', '5594ec', '65a7f4')


def depth(m: np.ndarray, maxd: int = 8) -> np.ndarray:
    """Distance au bord du masque (1 = pixel du bord)."""
    d = np.zeros(m.shape, np.int32)
    cur = m.copy()
    for i in range(1, maxd + 1):
        d[cur] = i
        cur = erode(cur, 1, diag=False)
    return d


class Layer:
    def __init__(self):
        self.rgba = np.zeros((S, S, 4), np.int32)
        self.zone = np.zeros((S, S), np.int32)

    def put(self, m: np.ndarray, rgb, zone: int, alpha: int = 255) -> None:
        if isinstance(rgb, np.ndarray) and rgb.ndim == 3:
            self.rgba[m, :3] = rgb[m]
        else:
            self.rgba[m, :3] = rgb
        self.rgba[m, 3] = alpha
        self.zone[m] = zone


def outline(layer: Layer, mask: np.ndarray, soft: bool = True) -> None:
    """Contour d'encre comme le perso de base : 2 pixels noirs, puis un pixel adouci."""
    ring = (mask & ~erode(mask, 1)) | (dilate(mask, 1) & ~mask)
    layer.put(ring, (0, 0, 0), KEEP)
    if soft:
        halo = dilate(mask, 2) & ~dilate(mask, 1) & (layer.rgba[..., 3] == 0)
        layer.put(halo, (0, 0, 0), KEEP, 70)


LOCK = 7  # largeur d'une mèche, en pixels


def lock_pos(x: int, y: int, phase: float) -> float:
    """Position dans la mèche (0 à LOCK), mèches légèrement ondulées."""
    return (x + 1.2 * np.sin(y / 6.0 + phase)) % LOCK


def columns(mask: np.ndarray) -> tuple[dict, dict]:
    ys, xs = np.nonzero(mask)
    top = {x: ys[xs == x].min() for x in set(xs.tolist())}
    bot = {x: ys[xs == x].max() for x in set(xs.tolist())}
    return top, bot


def tipped(mask: np.ndarray, phase: float = 0.0) -> np.ndarray:
    """Bas des mèches en pointes, comme les pics de la coiffure de base."""
    out = mask.copy()
    _, bot = columns(mask)
    for y, x in zip(*np.nonzero(mask)):
        u = lock_pos(x, y, phase)
        if bot[x] - y < round(abs(u - LOCK / 2) * 1.5):
            out[y, x] = False
    return out


def hair_fill(mask: np.ndarray, T: np.ndarray, flow: str, center=(0.0, 0.0), phase: float = 0.0) -> np.ndarray:
    """Mèches dans les tons des cheveux de base : trait sombre entre les mèches, reflet en haut."""
    out = np.zeros((S, S, 3))
    d = depth(mask)
    top, bot = columns(mask)
    cx, cy = center
    R = max(1.0, float(np.sqrt(mask.sum() / np.pi)))
    for y, x in zip(*np.nonzero(mask)):
        if flow == 'down':
            u = lock_pos(x, y, phase)
            rel = (y - top[x]) / max(1, bot[x] - top[x])
            level = 2
            lock = int((x + 1.2 * np.sin(y / 6.0 + phase)) // LOCK)
            if u < 1:
                # Trait entre deux mèches : franc une fois sur deux, sinon simple ombre.
                level = 0 if lock % 2 and 0.25 < rel < 0.85 else 1
            elif u >= LOCK - 1 and rel > 0.3:
                level = 1
            elif u < 3 and rel < 0.55:
                level = 4 if rel < 0.2 and u < 2 else 3
        else:  # chignon : boule enroulée, reflet en haut à gauche
            ang = np.arctan2(y - cy, x - cx)
            r = np.hypot(x - cx, y - cy)
            sw = np.sin(2 * ang + r * 0.7 + phase)
            level = 2
            if sw > 0.8:
                level = 0 if r > 2 else 1
            elif sw > 0.45:
                level = 1
            if (x - cx) + (y - cy) < -0.7 * R and sw < 0.45:
                level = 4 if r > 0.55 * R else 3
            elif (x - cx) + (y - cy) > 0.8 * R and level > 1:
                level = 1
        if d[y, x] <= 1:
            level = min(level, 1)
        out[y, x] = T[level]
    return out


def paint_hair(layer: Layer, mask: np.ndarray, T: np.ndarray, flow: str = 'down', center=(0.0, 0.0), phase: float = 0.0) -> None:
    if not mask.any():
        return
    outline(layer, mask)
    inner = erode(mask, 1)
    layer.put(inner, hair_fill(inner, T, flow, center, phase), HAIR)


def band(layer: Layer, m: np.ndarray, T: np.ndarray) -> None:
    """Élastique : petit anneau cerclé d'encre, de la couleur de la tenue."""
    layer.put(m, (0, 0, 0), KEEP)
    layer.put(erode(m, 1, diag=False), T[2], OUTFIT)


# --- Coiffures ------------------------------------------------------------------------------------

def hair_shapes(view: str, style: int) -> tuple[np.ndarray, np.ndarray, list]:
    """(masque derrière, masque devant, élastiques) d'une coiffure ; la droite est le miroir de la gauche."""
    z = np.zeros((S, S), bool)
    if view == 'right':
        b, f, ties = hair_shapes('left', style)
        return mirror(b), mirror(f), [mirror(t) for t in ties]
    back, front, ties = z.copy(), z.copy(), []
    if style == 2:  # longs
        if view == 'down':
            back = tipped(poly([(40, 40), (89, 40), (95, 80), (34, 80)]))
            lock = tipped(poly([(38, 38), (48, 40), (47, 56), (46, 70), (45, 80), (36, 80), (36, 60)]), 2.0)
            front = lock | mirror(lock)
        elif view == 'up':
            front = ellipse(64.5, 47, 24, 20.5) | tipped(poly([(41, 47), (88, 47), (85, 81), (44, 81)]))
        else:
            front = tipped(poly([(64, 34), (80, 38), (85, 52), (87, 68), (87, 82), (69, 82), (67, 66), (66, 50)]))
    elif style == 3:  # queue de cheval
        if view == 'down':
            back = tipped(poly([(80, 47), (89, 50), (93, 62), (92, 79), (85, 79), (86, 62)]), 1.0)
            ties.append(ellipse(85.5, 48.5, 4, 4))
        elif view == 'up':
            front = tipped(poly([(58, 49), (71, 49), (73, 62), (71, 76), (67, 84), (61, 84), (57, 74), (56, 62)]))
            ties.append(ellipse(64.5, 49.5, 6.5, 3.5))
        else:
            front = tipped(poly([(76, 38), (86, 40), (92, 53), (93, 68), (91, 81), (83, 81), (84, 56), (77, 46)]))
            ties.append(ellipse(80, 41, 4, 4.5))
    elif style == 4:  # couettes
        if view in ('down', 'up'):
            tail = tipped(poly([(36, 47), (42, 50), (42, 62), (39, 77), (30, 77), (29, 64), (31, 53)]), 0.5)
            front = tail | mirror(tail)
            tie = ellipse(39, 49.5, 4, 3.5)
            ties += [tie, mirror(tie)]
        else:
            front = tipped(poly([(78, 47), (85, 50), (89, 61), (88, 77), (80, 77), (80, 63)]), 0.5)
            ties.append(ellipse(80.5, 49, 4, 4))
    elif style == 5:  # chignon
        if view == 'down':
            back = ellipse(64.5, 31.5, 9.5, 8)
        elif view == 'up':
            front = ellipse(64.5, 34, 10, 9)
            ties.append(ellipse(64.5, 42.5, 7, 2.5))
        else:
            front = ellipse(77.5, 32, 8.5, 8.5)
            ties.append(ellipse(72, 38, 3.5, 3.5))
    return back, front, ties


def spikes_of(view: str, rgba: np.ndarray, zone: np.ndarray) -> np.ndarray:
    """Pointes de la coiffure de base : tout ce qui dépasse du crâne au-dessus des épaules."""
    P = params(view)
    face = ((zone == SKIN) | (zone == EYES)) & P['head']
    core = P['skull'] | dilate(face, 3)
    ys = np.mgrid[0:S, 0:S][0]
    return (rgba[..., 3] > 0) & P['head'] & ~core & (ys < P['hair_floor'])


def build_hair(view: str, rgba: np.ndarray, zone: np.ndarray, style: int, T: np.ndarray, T_out: np.ndarray):
    back, front = Layer(), Layer()
    spikes = spikes_of(view, rgba, zone)
    if style == 0:
        front.rgba[spikes] = rgba[spikes]
        front.zone[spikes] = zone[spikes]
        return back, front
    # Coupe nette au bord du crâne.
    rest = (rgba[..., 3] > 0) & ~spikes
    cut = dilate(spikes, 1) & rest & (rgba[..., 3] >= 100)
    front.put(cut, (0, 0, 0), KEEP)
    front.put(dilate(cut, 1) & spikes, (0, 0, 0), KEEP, 70)
    b, f, ties = hair_shapes(view, style)
    flow = 'radial' if style == 5 else 'down'
    c = (0.0, 0.0)
    if style == 5:
        c = {'down': (64.5, 31.5), 'up': (64.5, 34), 'left': (77.5, 32), 'right': (128 - 77.5, 32)}[view]
    paint_hair(back, b, T, flow, c)
    paint_hair(front, f, T, flow, c, phase=1.3)
    for t in ties:
        band(front, t, T_out)
    return back, front


# --- Tenues et pas ---------------------------------------------------------------------------------

def build_body(view: str, rgba: np.ndarray, zone: np.ndarray, outfit: int) -> Layer:
    P = params(view)
    L = Layer()
    spikes = spikes_of(view, rgba, zone)
    L.rgba[:] = rgba
    L.zone[:] = zone
    L.rgba[spikes] = 0
    L.zone[spikes] = KEEP
    ys = np.mgrid[0:S, 0:S][0]
    T_out, T_shirt, T_skin = OUTFIT_FILL, SHIRT_FILL, SKIN_FILL
    opaque = L.rgba[..., 3] >= 100
    edge = dilate(~opaque, 2)
    dark = (L.rgba[..., :3].max(axis=2) < 45) & opaque
    pants = L.zone == OUTFIT

    def bare_legs(m: np.ndarray) -> None:
        """Jambes nues : peau, ombrée sur les bords de chaque jambe (rangée par rangée)."""
        light = L.rgba[..., :3].max(axis=2) > 60
        black = m & ~light
        L.rgba[black, :3] = 0
        L.zone[black] = KEEP
        m = m & light
        for y in sorted(set(np.nonzero(m)[0].tolist())):
            xs = np.nonzero(m[y])[0]
            runs = np.split(xs, np.nonzero(np.diff(xs) > 1)[0] + 1)
            for run in runs:
                n = len(run)
                for i, x in enumerate(run):
                    k = min(i, n - 1 - i)
                    lvl = 1 if k == 0 else 2 if k == 1 else 3
                    if i == n // 2 - 1 and n > 5:
                        lvl = 4
                    L.rgba[y, x, :3] = T_skin[lvl]
                    L.zone[y, x] = SKIN

    if outfit == 1:  # t-shirt et short
        torso = pants & (ys < P['waist'])
        # Traits de la salopette (bretelles, poche) à l'intérieur du torse.
        seams = dark & ~edge & dilate(torso, 1) & (ys < P['waist']) & ~dilate((L.zone == SKIN) | (L.zone == GLOVES), 1)
        shirt = torso | seams
        # Ombres des bretelles sur le t-shirt : repeintes aussi.
        shirt |= (L.zone == SHIRT) & dilate(torso, 2) & ~edge
        d = depth(shirt | (L.zone == SHIRT))
        for y, x in zip(*np.nonzero(shirt)):
            lvl = 3 if d[y, x] > 2 else d[y, x]
            L.rgba[y, x, :3] = T_shirt[lvl]
            L.zone[y, x] = SHIRT
        # Restes de traits (haut de la poche) noyés dans le t-shirt.
        sh = L.zone == SHIRT
        nb = sum(shift(sh, dx, dy).astype(int) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)))
        specks = ~sh & opaque & (nb >= 6) & (ys < P['waist']) & ~P['head']
        L.rgba[specks, :3] = T_shirt[2]
        L.zone[specks] = SHIRT
        belt = pants & (ys == P['waist'])
        L.rgba[belt, :3] = (0, 0, 0)
        L.zone[belt] = KEEP
        legs = pants & (ys > P['hem'])
        bare_legs(legs)
        hem = pants & (ys == P['hem'])
        L.rgba[hem, :3] = (0, 0, 0)
        L.zone[hem] = KEEP
    elif outfit == 2:  # robe-salopette
        top, bot = P['waist'] + 1, P['skirt']
        row = np.nonzero(pants[top])[0]
        x0, x1 = int(row.min()), int(row.max())
        fl = 3
        skirt = poly([(x0, top - 1), (x1 + 1, top - 1), (x1 + 1 + fl, bot), (x0 - fl, bot)])
        # La jupe passe derrière les mains.
        hands = (L.zone == GLOVES) | ((L.zone == SKIN) & (ys < top))
        legs = pants & (ys > bot)
        bare_legs(legs)
        for y, x in zip(*np.nonzero(skirt)):
            if hands[y, x]:
                continue
            w = (x - x0) / max(1, x1 - x0)
            c = T_out[2]
            if abs(w - 0.33) < 0.04 or abs(w - 0.67) < 0.04:
                c = (T_out[1] + T_out[2]) / 2
            elif 0.1 < w < 0.2:
                c = T_out[3]
            if y >= bot - 1:
                c = T_out[1]
            L.rgba[y, x] = (*np.round(c), 255)
            L.zone[y, x] = OUTFIT
        # Contour des côtés et du bas seulement : le haut se fond dans la salopette.
        ring = ((skirt & ~erode(skirt, 1)) | (dilate(skirt, 1) & ~skirt)) & (ys >= top + 1) & ~hands
        L.rgba[ring] = (0, 0, 0, 255)
        L.zone[ring] = KEEP
        halo = dilate(skirt, 2) & ~dilate(skirt, 1) & (ys >= top + 2) & (L.rgba[..., 3] == 0)
        L.rgba[halo] = (0, 0, 0, 70)
    return L


def leg_split(L: Layer, y: int, x0: int) -> int:
    """Colonne qui sépare les deux jambes sur cette rangée : la plus sombre près de x0."""
    best, bl = x0, 1e9
    for x in range(x0 - 5, x0 + 6):
        if L.rgba[y, x, 3] < 100:
            return x
        l = lum(L.rgba[y, x, :3].astype(float))
        if l < bl - 1e-6:
            best, bl = x, l
    return best


def reink(L: Layer, region: np.ndarray) -> None:
    """Contour noir là où une pièce déplacée touche le vide."""
    a = L.rgba[..., 3]
    solid = a >= 100
    empty = a == 0
    near = np.zeros_like(solid)
    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        near |= shift(empty, dx, dy, True)
    m = region & solid & near & (L.rgba[..., :3].max(axis=2) > 60)
    L.rgba[m] = (0, 0, 0, 255)
    L.zone[m] = KEEP


def walk(L: Layer, view: str, outfit: int, which: int) -> Layer:
    """Pas : en face et de dos, une jambe se lève ; de profil, les jambes s'écartent."""
    P = params(view)
    top = P['crotch'] if outfit != 2 else P['skirt'] + 1
    ys, xs = np.mgrid[0:S, 0:S]
    out = Layer()
    out.rgba[:] = L.rgba
    out.zone[:] = L.zone
    legs = ys >= top
    left = np.zeros((S, S), bool)
    for y in range(top, S):
        left[y, :leg_split(L, y, P['split_x'])] = True
    right = legs & ~left
    out.rgba[legs] = 0
    out.zone[legs] = KEEP
    if view in ('down', 'up'):
        moves = [(left, 0, -2 if which == 0 else 0), (right, 0, -2 if which == 1 else 0)]
    else:
        front, rear = (left, right) if view == 'left' else (right, left)
        sgn = -1 if view == 'left' else 1
        a = 2 if which == 0 else -2
        moves = [(rear, -a * sgn, 0), (front, a * sgn, 0)]
    for m, dx, dy in moves:
        src_rgba = np.where(m[..., None], L.rgba, 0)
        src_zone = np.where(m, L.zone, KEEP)
        if view in ('down', 'up'):
            r = shift(src_rgba, dx, dy, 0)
            zz = shift(src_zone, dx, dy, 0)
            r[ys < top] = 0
        else:
            r = np.zeros_like(src_rgba)
            zz = np.zeros_like(src_zone)
            for y in range(top, S):
                k = int(round(dx * (y - top) / (122 - top)))
                r[y] = np.roll(src_rgba[y], k, axis=0)
                zz[y] = np.roll(src_zone[y], k)
        put = r[..., 3] > 0
        out.rgba[put] = r[put]
        out.zone[put] = zz[put]
    reink(out, legs)
    return out


def compose(*layers: Layer) -> Layer:
    out = Layer()
    for l in layers:
        la = l.rgba[..., 3:4] / 255.0
        oa = out.rgba[..., 3:4] / 255.0
        na = la + oa * (1 - la)
        rgb = (l.rgba[..., :3] * la + out.rgba[..., :3] * oa * (1 - la)) / np.maximum(na, 1e-9)
        out.rgba[..., :3] = np.round(rgb)
        out.rgba[..., 3] = np.round(na[..., 0] * 255)
        m = l.rgba[..., 3] > 0
        out.zone[m] = l.zone[m]
    return out


def crop(a: np.ndarray) -> np.ndarray:
    return a[CROP_Y:CROP_Y + CELL_H, CROP_X:CROP_X + CELL_W]


def main() -> None:
    debug = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    cols = OUTFITS * FRAMES + 2 * HAIRS
    parts = np.zeros((4 * CELL_H, cols * CELL_W, 4), np.uint8)
    zones = np.zeros((4 * CELL_H, cols * CELL_W, 4), np.uint8)
    previews = []
    for r, view in enumerate(VIEWS):
        rgba = np.asarray(Image.open(SPRITES / FILES[view]).convert('RGBA')).astype(np.int32)
        zone = classify(view, rgba)
        T_hair, T_out = HAIR_FILL, OUTFIT_FILL
        cells: list[Layer] = []
        for o in range(OUTFITS):
            body = build_body(view, rgba, zone, o)
            cells += [body, walk(body, view, o, 0), walk(body, view, o, 1)]
        hairs = [build_hair(view, rgba, zone, h, T_hair, T_out) for h in range(HAIRS)]
        cells += [b for b, _ in hairs] + [f for _, f in hairs]
        for c, cell in enumerate(cells):
            y0, x0 = r * CELL_H, c * CELL_W
            parts[y0:y0 + CELL_H, x0:x0 + CELL_W] = crop(cell.rgba)
            zones[y0:y0 + CELL_H, x0:x0 + CELL_W, 0] = crop(cell.zone) * 16
            zones[y0:y0 + CELL_H, x0:x0 + CELL_W, 3] = 255
        # Vérification : tenue 0 + coiffure 0 = image d'origine, et le cadre ne coupe rien.
        same = compose(cells[0], hairs[0][1])
        seen = crop(rgba)[..., 3] > 0
        diff = np.abs(crop(same.rgba)[seen] - crop(rgba)[seen]).max()
        assert diff == 0, f"{view}: le perso de base n'est pas reproduit (écart {diff})"
        outside = rgba.copy()
        outside[CROP_Y:CROP_Y + CELL_H, CROP_X:CROP_X + CELL_W] = 0
        assert outside[..., 3].max() == 0, f'{view}: le cadre commun coupe une image de base'
        if debug:
            debug.mkdir(parents=True, exist_ok=True)
            zone_preview(rgba, zone, 5).save(debug / f'zones-{view}.png')
            row = []
            for h in range(HAIRS):
                for o in range(OUTFITS):
                    for f in range(FRAMES if h == 0 else 1):
                        row.append(crop(compose(hairs[h][0], cells[o * FRAMES + f], hairs[h][1]).rgba))
            previews.append(row)
    Image.fromarray(parts).save(SPRITES / 'avatarParts.png', optimize=True)
    Image.fromarray(zones).save(SPRITES / 'avatarZones.png', optimize=True)
    if debug:
        n = len(previews[0])
        sheet = np.zeros((4 * CELL_H, n * CELL_W, 4), np.uint8)
        sheet[...] = (90, 110, 130, 255)
        for r, row in enumerate(previews):
            for c, im in enumerate(row):
                y0, x0 = r * CELL_H, c * CELL_W
                bg = sheet[y0:y0 + CELL_H, x0:x0 + CELL_W].astype(float)
                a = im[..., 3:4] / 255.0
                sheet[y0:y0 + CELL_H, x0:x0 + CELL_W] = np.round(im * a + bg * (1 - a)).astype(np.uint8)
        Image.fromarray(sheet).convert('RGB').resize((n * CELL_W * 2, 4 * CELL_H * 2), Image.NEAREST).save(debug / 'shapes.png')


if __name__ == '__main__':
    main()
