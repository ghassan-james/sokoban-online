# Format des niveaux

Un fichier de niveau contient un en-tête `clé: valeur`, une ligne `---`, puis la grille.

```
name: Premier pas
world: classique
time: 60
---
#####
#@$.#
#####
```

## En-tête

- `name` : nom du niveau (obligatoire)
- `world` : `classique`, `prairie`, `canyon`, `volcan`, `glace`, `ciel` ou `espace` (obligatoire)
- `time` : limite de temps en secondes (optionnel)

Les clés inconnues sont refusées. Les lignes vides de l'en-tête sont ignorées.

## Symboles de la grille

| Symbole | Signification |
|---|---|
| `#` | mur |
| espace ou `-` | sol |
| `.` | objectif |
| `$` | caisse |
| `*` | caisse sur objectif |
| `@` | joueur 1 |
| `+` | joueur 1 sur objectif |
| `2` `3` `4` | départs des joueurs 2 à 4 (sur du sol) |
| `A` `B` `C` | caisse lourde de poids 2 / 3 / 4 |
| `a` `b` `c` | la même caisse lourde, sur un objectif |

Les lignes courtes sont complétées par du sol jusqu'à la largeur maximale. Les lignes
de la grille ne sont pas rognées (les espaces de tête sont du sol). Les lignes vides
en fin de fichier sont ignorées.

## Règles de validité

- exactement un joueur 1 (`@` ou `+`) ;
- les joueurs 2 à 4 sont consécutifs (pas de `3` sans `2`) ;
- autant de caisses que d'objectifs.
