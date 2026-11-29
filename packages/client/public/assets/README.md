# Assets du client

Générés par `tools/legacy/build_assets.py` à partir de l'ancien jeu (ne pas éditer à la main).

```
themes/<monde>/            monde = classique | prairie | canyon | volcan | glace | ciel | espace
  floor_a.png … floor_d.png      128x128
  wall_<variante>.png            128x128 ; variante = center, top, bottom, left, right,
                                 top_left, top_right, bottom_left, bottom_right
  border_<côté>.png              côté = top, bottom, left, right ; plus grand côté <= 512 px
  corner_<coin>.png              coin = top_left, top_right, bottom_left, bottom_right ; <= 512 px
themes/espace/floor_large.png    <= 1024 px
sprites/                         128x128 : box, boxOnTarget, goal,
                                 playerUp, playerDown, playerLeft, playerRight (.png)
background.webp                  largeur 1920
```
