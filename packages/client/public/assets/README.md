# Assets du client

```
sprites/                         128x128 : box, boxOnTarget,
                                 playerUp, playerDown, playerLeft, playerRight (.png)
                                 générés par `tools/legacy/build_assets.py` (ne pas éditer à la main)
sprites/avatarParts.png          pièces des personnages, générées par `tools/assets/avatar_parts.py`
sprites/avatarZones.png          zones à recolorer, idem
```

Le décor des 7 mondes (sols, murs, objectifs, cadres) n'utilise plus d'images : il est dessiné
par le code, une fois par taille de case, dans `src/render/decor/` (palettes dans `palettes.ts`).
Les fonds d'écran aussi : un par monde, en pixel art, dans `src/render/decor/backdrop.ts`
(affichés et animés par `src/render/Backdrop.ts`).
`tools/legacy/build_assets.py` produit encore les anciennes images `themes/`, `goal.png` et `background.webp` : elles
ne sont plus utilisées par le jeu et ne sont plus dans le dépôt.
