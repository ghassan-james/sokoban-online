# Assets du client

```
sprites/                         128x128 : box, boxOnTarget,
                                 playerUp, playerDown, playerLeft, playerRight (.png)
                                 générés par `tools/legacy/build_assets.py` (ne pas éditer à la main)
sprites/avatarParts.png          pièces des personnages, générées par `tools/assets/avatar_parts.py`
sprites/avatarZones.png          zones à recolorer, idem
background.webp                  largeur 1920
```

Le décor des 7 mondes (sols, murs, objectifs, cadres) n'utilise plus d'images : il est dessiné
par le code, une fois par taille de case, dans `src/render/decor/` (palettes dans `palettes.ts`).
`tools/legacy/build_assets.py` produit encore les anciennes images `themes/` et `goal.png` : elles
ne sont plus utilisées par le jeu et ne sont plus dans le dépôt.
