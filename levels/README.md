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
- `powers` : charges de pouvoirs du niveau, par exemple `powers: aimant=3 double=0 teleport=1`
  (optionnel ; pouvoirs `aimant`, `double`, `teleport`). Un pouvoir absent garde la valeur par
  défaut de son monde : 2 gants aimants à partir de la Prairie, 1 poussée double à partir du
  Volcan, 1 téléporteur à partir du Ciel, 0 avant. Un joueur n'a de charges que pour les
  pouvoirs qu'il a débloqués.
- `rhythm` : rythme des trappes et piques en ticks (20 ticks = 1 s), par exemple `rhythm: 40,40`
  (optionnel, c'est la valeur par défaut) : la première valeur est la durée de la phase
  dangereuse (trappes ouvertes, piques sorties), la seconde celle de la phase calme. Le niveau
  commence au début d'une phase calme. Toutes les trappes et piques suivent le même rythme, sauf
  celles en contretemps (`:` `?`), dangereuses quand les autres sont calmes.
- `buttons` : nombre de boutons à presser en même temps pour ouvrir les portes, selon le nombre
  de joueurs de la partie (1, 2, 3, 4), par exemple `buttons: 1,1,2,2`, ou une seule valeur pour
  tous (`buttons: 2`). Optionnel ; par défaut, tous les boutons du niveau. Un bouton est pressé
  par une caisse ou par un joueur vivant (pas par un fantôme).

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
| `~` | lave : un joueur y meurt ; une caisse y fond et la case devient du sol |
| `_` | trappe rythmée : ouverte, elle tue le joueur dessus et avale la caisse (la case devient du sol) |
| `!` | piques rythmées : sorties, elles tuent le joueur ; une caisse ne peut pas y entrer (elle peut y rester) |
| `:` `?` | trappe / piques **en contretemps** : dangereuses pendant la phase calme des autres (donc dès le début du niveau) |
| `=` | glace : ce qui y arrive glisse tout droit jusqu'à un obstacle ou jusqu'à la sortie de la glace |
| `%` | sol fissuré : casse quand on le quitte et devient un trou (mortel ; une caisse poussée dedans le bouche) |
| `^` `>` `,` `<` | tapis roulant vers le haut / la droite / le bas / la gauche |
| `&` | tourelle : bloque comme un mur et tire toutes les 3 s dans les quatre directions |
| `o` | bouton (interrupteur) |
| `\|` | porte : ouverte tant qu'assez de boutons sont pressés ; fermée, rien n'y entre, mais ce qui est dessus peut en sortir |
| `r` `v` `l` `j` | objectif rouge / vert / bleu / jaune |
| `R` `V` `L` `J` | caisse rouge / verte / bleue / jaune (ne compte que sur l'objectif de sa couleur) |
| `s` `u` `h` | objet : sablier (+30 s), retour arrière (solo seulement), cœur (coop) |
| `m` `d` `t` | objet : charge de gant aimant / poussée double / téléporteur |
| `S` `U` `H` `M` `D` `T` | le même objet, caché sous une caisse ordinaire |

Un objet est ramassé par le joueur vivant qui arrive sur sa case. Un objet caché apparaît quand
sa caisse est déplacée (en poussant, on arrive sur sa case et on le ramasse aussitôt). Une charge
d'un pouvoir pas encore débloqué est ramassée sans effet. Le cœur ramène automatiquement un
fantôme sur une case libre à côté du porteur (haut, bas, gauche, droite). En coop, les retours
arrière n'apparaissent pas.

Glace, fissures, tapis et tourelles (20 ticks = 1 s) :
- **Glace** : un joueur ou une caisse qui arrive sur la glace par un pas d'une case (marche,
  poussée, gant aimant, tapis…) glisse dans ce sens d'une case tous les 2 ticks, aussi en
  diagonale. La glissade s'arrête sur la première case qui n'est pas de la glace, ou contre un
  obstacle (mur, porte fermée, caisse, joueur : rien n'est poussé). Pendant la glissade, le
  joueur ne peut rien faire. Deux glissades vers la même case s'arrêtent toutes les deux.
- **Sol fissuré** : il casse quand ce qui est dessus le quitte, sauf si quelque chose y arrive
  au même moment (le pousseur qui suit sa caisse) : il cassera quand celui-ci repartira.
- **Tapis roulant** : tous les 4 ticks, il avance d'une case ce qui est dessus et n'a pas bougé
  ce tick-là (un joueur qui marche n'est pas emporté pendant son pas). Rien n'est poussé ; un
  tapis bloqué attend. Les fantômes ne sont pas emportés.
- **Tourelle** : tous les 60 ticks (3 s), elle tire dans ses quatre directions, jusqu'au premier
  mur, tourelle, porte fermée ou caisse (la caisse sert de bouclier). Tous les joueurs sur la
  ligne meurent. Placée dans un mur, elle ne tire que du côté ouvert.

Les lignes courtes sont complétées par du sol jusqu'à la largeur maximale. Les lignes
de la grille ne sont pas rognées (les espaces de tête sont du sol). Les lignes vides
en fin de fichier sont ignorées.

## Règles de validité

- exactement un joueur 1 (`@` ou `+`) ;
- les joueurs 2 à 4 sont consécutifs (pas de `3` sans `2`) ;
- au moins autant de caisses que d'objectifs, couleur par couleur (les caisses en trop servent
  à boucher la lave ou les trappes ; mieux vaut qu'elles soient ordinaires, pas lourdes) ;
- pas de porte sans bouton, ni de bouton sans porte ; `buttons` ne dépasse pas le nombre de
  boutons.

Le niveau est gagné quand chaque objectif est couvert par une caisse de sa couleur.
