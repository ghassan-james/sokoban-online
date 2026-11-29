# Sokoban Online — document de conception

Date : 2026-11-29 · Auteur : Ghassan James (avec Claude)

## 1. Intention

Ghassan a un Sokoban en Python/Tkinter (`sokoban-python`, 140 niveaux, 7 mondes, chrono, score, thèmes graphiques). Il veut :

1. Un jeu **beaucoup plus beau et plus fluide**.
2. **Jouable dans le navigateur, sans installation** : d'abord avec ses potes, plus tard pour le grand public.
3. Un **mode coop en ligne de 2 à 4 joueurs** dans le même niveau, en même temps.
4. Des mécaniques nouvelles (pouvoirs, objets, obstacles, mort) qui rendent le jeu plus riche et plus drôle entre amis.

Le jeu doit rester **entièrement terminable en solo**.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Version web jouable en solo et en coop (2, 3 ou 4 joueurs, choisi à la création de la salle).
- Une partie coop se lance en partageant un lien ou un code de salle, sans compte.
- Progression par mondes, avec un nouveau pouvoir ou une nouvelle mécanique par monde.
- Chaque niveau est vérifié automatiquement par un solveur (solo, puis 2/3/4 joueurs).
- Déployable gratuitement ou à très faible coût.

**Non-objectifs (pour cette version)**
- Comptes utilisateurs, classements mondiaux, matchmaking avec des inconnus.
- Application mobile native (le site doit cependant être jouable sur mobile au tactile).
- Éditeur de niveaux dans le jeu (les niveaux sont des fichiers texte édités à la main).
- Le « serveur de jeux général » pour Minecraft et autres : projet séparé, traité après.

**Anti-objectifs (échec même si « ça marche »)**
- Un niveau impossible à finir en solo.
- Un pouvoir qui trivialise les niveaux suivants.
- Une partie coop qui se désynchronise (deux joueurs ne voient pas la même chose).
- Des éléments sous droits de tiers (sprites Mario, niveaux non libres) dans la version publique.

## 3. Contraintes et existant

- Le code Python actuel (`main.py`, ~1450 lignes, Tkinter + Pillow) ne peut pas tourner dans un navigateur : **réécriture complète**, la logique se transpose.
- Niveaux : `sokobanXSBLevels.py` contient **101 niveaux originaux** au format XSB ; les 39 autres sont des copies miroir/retournées générées automatiquement. Il n'y a donc en réalité que 101 niveaux distincts.
- Thèmes : 7 dossiers `themes/<monde>/` (sols a–d, murs 9 variantes, bordures et coins de cadre). Réutilisables tels quels au départ. Certaines images sont très lourdes (bordures 150–280 Ko, `floor3.png` 6 Mo) : à recompresser.
- Sprites joueur actuels : petits PNG (`player*.png`, `goalmario2.png`). À remplacer par des sprites originaux avant la sortie publique (et il faut 4 variantes de joueur pour le coop).
- Origine des niveaux à vérifier avant la sortie publique (le niveau 1 ressemble à Microban de David W. Skinner, réutilisable avec crédit ; à confirmer pour chaque lot).
- Ghassan connaît PHP, Java, Python, JS : le code doit rester lisible pour lui.

## 4. Approches envisagées

| Approche | Pour | Contre |
|---|---|---|
| **A. TypeScript + Phaser + Colyseus** (choisie) | Règles écrites une fois, partagées client/serveur/solveur ; Colyseus gère salles, codes, synchro, reconnexion ; Phaser gère sprites, animations, son, mobile | Deux bibliothèques à apprendre |
| B. TypeScript + rendu maison + WebSocket maison | Contrôle total, aucune dépendance | Des semaines à recoder salles/synchro/animations avant de jouer |
| C. Godot exporté en web | Éditeur visuel, bon moteur 2D | Export web lourd et lent sur mobile, serveur multijoueur à part quand même |
| ~~Python via Pygame/pygbag~~ | Garde le langage | Lent dans le navigateur, multijoueur quasi impossible — écartée |

**Choix : A**, retenu par Ghassan. C'est le chemin le plus court vers « on envoie un lien et on joue », et il tient pour une sortie publique (serveur qui fait autorité = pas de triche).

## 5. Architecture

Monorepo TypeScript `sokoban-online` (nouveau dépôt ; `sokoban-python` reste intact pour le portfolio) :

```
packages/
  core/     règles du jeu pures (aucune dépendance au rendu ni au réseau)
  client/   Phaser : rendu, entrées clavier/tactile, menus, sons
  server/   Colyseus : salles coop, exécute core, diffuse l'état
  tools/    solveur, conversion des niveaux XSB, vérification des niveaux
levels/     fichiers de niveaux (texte), un dossier par monde
assets/     images et sons (reprises des thèmes existants, recompressées)
```

**`core` est le cœur** : une fonction pure `step(état, actions) -> nouvel état + événements`. Le client solo l'appelle directement ; en coop, seul le serveur l'appelle et envoie l'état à tous ; le solveur l'appelle pour explorer les solutions. Les règles n'existent donc qu'à un seul endroit.

**Temps** : le jeu avance par « ticks » fixes (proposition : 10 par seconde) pour que trappes, piques, tapis roulants et chrono soient identiques chez tout le monde et déterministes pour le solveur. Les déplacements restent case par case ; l'animation entre deux cases est purement visuelle côté client.

*(Choix de Claude)* Le jeu est **en temps réel**, aussi en solo : les éléments rythmés continuent pendant que le joueur réfléchit, et une touche maintenue répète un déplacement toutes les quelques ticks. Les mondes Classique et Prairie n'ont aucun élément rythmé, donc leur ressenti reste celui d'un Sokoban classique. Le retour arrière restaure l'état complet, y compris la phase des pièges.

**Hébergement** : client statique (GitHub Pages ou équivalent, gratuit) ; serveur Colyseus sur un petit hébergeur Node (Fly.io / Render, offre gratuite ou quelques euros par mois). Le mode solo fonctionne sans serveur.

## 6. Règles du jeu

### 6.1 Base (inchangée)
Grille de cases. Le joueur se déplace en 4 directions et pousse une caisse s'il y a une case libre derrière. Le niveau est gagné quand toutes les caisses sont sur un objectif. Chrono réglable (30 s – 10 min) ; à zéro, le niveau est perdu. Score cumulé.

### 6.2 Joueurs entre eux (coop)
- Un joueur peut **pousser un autre joueur** d'une case, comme une caisse (pas s'il y a un obstacle derrière).
- On peut donc pousser un coéquipier dans une trappe ou la lave : c'est voulu.
- Deux joueurs ne peuvent pas occuper la même case.
- *(Choix de Claude)* On ne pousse qu'**un seul élément** à la fois (joueur ou caisse). Pousser une ligne « joueur, joueur, caisse » est impossible, sauf dans le cas de la caisse lourde (6.3) et de la poussée double (6.4).
- *(Choix de Claude)* Si deux joueurs veulent entrer sur la même case pendant le même tick, ou pousser le même élément dans des sens différents, **les deux mouvements sont annulés**. La règle est déterministe et ne favorise aucun joueur.
- *(Choix de Claude)* **« Nombre de joueurs de la partie »** = les joueurs présents au lancement du niveau. Ce nombre fixe le comportement des caisses lourdes et des portes pour tout le niveau. La règle « pas assez de joueurs » compte ensuite les joueurs **vivants**.

### 6.3 Caisses spéciales
- **Caisse lourde (N)** : il faut N joueurs (2, 3 ou 4) alignés derrière elle, poussant dans la même direction pendant le même tick. **Si la partie compte moins de N joueurs (y compris en solo), elle se comporte comme une caisse normale**, ce qui garantit qu'un niveau reste terminable avec moins de joueurs.
- **Caisse de couleur** : ne compte comme placée que sur l'objectif de la même couleur.

### 6.4 Pouvoirs
Débloqués **pour de bon** en avançant dans les mondes (option C retenue) ; utilisables ensuite partout, mais **limités en charges par niveau** (le niveau fixe le nombre de charges disponibles, éventuellement 0) pour éviter qu'ils trivialisent les anciens niveaux.

| Pouvoir | Effet | Débloqué |
|---|---|---|
| Gant aimant | Tirer vers soi la caisse adjacente en reculant d'une case | Prairie |
| Poussée double | Pousser deux caisses alignées d'un coup | Volcan |
| Téléporteur | Échanger sa place avec une caisse visible en ligne droite | Ciel |

En coop, chaque joueur a ses propres charges.

### 6.5 Objets ramassables (dans le niveau)
- **Sablier** : + temps au chrono.
- **Retour arrière** : annule le dernier coup (solo uniquement ; en coop il est remplacé par un vote « recommencer le niveau »).
- **Charge de pouvoir** : +1 charge d'un pouvoir déjà débloqué.
- **Cœur de résurrection** (coop) : ramène un fantôme à la vie sur la case du porteur.
- Les objets peuvent être **cachés sous une caisse** : révélés quand la caisse est déplacée.

### 6.6 Obstacles et terrains
| Élément | Joueur | Caisse | Monde d'introduction (proposition) |
|---|---|---|---|
| Interrupteur + porte | Une porte s'ouvre tant que ses N boutons sont pressés (par joueur ou caisse). *(Choix de Claude)* Tout bouton peut être tenu par une caisse, et le niveau donne le nombre de boutons requis pour chaque nombre de joueurs (1 à 4), comme les caisses lourdes. Le solo reste donc toujours possible. | Une caisse peut tenir un bouton | Canyon |
| Trappe rythmée | Ouverte : mort | Tombe et bouche le trou (devient sol) | Canyon |
| Piques rythmées | Sorties : mort | Bloquée tant qu'elles sont sorties | Canyon |
| Lave | Mort immédiate | Fond et devient sol (pont) | Volcan |
| Sol de glace | Glisse jusqu'à un obstacle | Glisse jusqu'à un obstacle | Glace |
| Sol fissuré | Casse après un passage → trou | Casse après un passage → trou | Glace |
| Tapis roulant | Entraîné d'une case par tick | Entraînée | Ciel |
| Tourelle | Tir en ligne droite : mort | Bloque le tir (bouclier) | Espace |

### 6.7 Mort et fantômes
- **Solo** : mourir fait recommencer le niveau (comme le chrono à zéro).
- **Coop** : le joueur mort devient **fantôme** : il voit tout, peut placer un marqueur « regarde ici », ne peut rien bouger.
- La partie continue tant qu'il reste assez de joueurs vivants pour terminer. **Règle de calcul** : le niveau devient impossible si le nombre de vivants est inférieur au plus grand N des caisses lourdes non encore placées *qui avaient été activées à N*, ou au nombre de boutons qui doivent être tenus simultanément par des joueurs. Dans ce cas : écran « Pas assez de joueurs — on recommence » puis redémarrage automatique avec tout le monde vivant.
- Un objectif atteint par une caisse reste acquis même si son pousseur meurt.

### 6.8 Fin de niveau
Écran de victoire avec score, temps, et en coop des **stats fun** : morts par joueur, « qui a poussé qui dans le vide », caisses poussées par joueur.

## 7. Progression des mondes

| Monde | Niveaux | Nouveauté introduite |
|---|---|---|
| Classique | 1–20 | Bases, sans pouvoir |
| Prairie | 21–40 | Gant aimant |
| Canyon | 41–60 | Interrupteurs/portes, trappes, piques |
| Volcan | 61–80 | Poussée double, lave, caisses de couleur |
| Glace | 81–100 | Glace, sols fissurés |
| Ciel | 101–120 | Téléporteur, tapis roulants |
| Espace | 121–140 | Tourelles, tout combiné |

**Règles de conception des niveaux**
- Le premier niveau de chaque monde enseigne la nouveauté seule.
- Un niveau construit autour d'un pouvoir est **impossible sans lui** et **non trivial avec lui**.
- Les 39 niveaux miroirs actuels sont remplacés par de vrais nouveaux niveaux.
- Chaque niveau définit 4 points de départ (joueurs 1 à 4), le nombre de charges de chaque pouvoir, et ses caisses lourdes.
- Les niveaux 1–20 peuvent reprendre les niveaux existants presque tels quels ; à partir de Prairie, ils sont adaptés ou créés.

**Qui conçoit les niveaux (décidé par Ghassan)** : Claude conçoit les niveaux, monde par monde, et chacun est vérifié par le solveur. Ghassan joue chaque monde terminé et le valide, ou renvoie ses retours (trop dur, trop facile, pas fun) avant qu'on passe au monde suivant. Les outils doivent donc aussi permettre de lancer directement un niveau précis dans le navigateur, pour tester vite.

## 8. Format de niveau

Fichier texte par niveau : une grille XSB étendue + un bloc d'en-tête. XSB standard conservé (`#` mur, `$` caisse, `.` objectif, `*` caisse sur objectif, `@` joueur 1, `+` joueur sur objectif, espace = sol) ; nouveaux symboles pour joueurs 2–4, caisses lourdes, couleurs, obstacles, objets. La table exacte des symboles est laissée au constructeur, documentée dans `levels/README.md`. L'en-tête contient : nom, monde, chrono par défaut, charges de pouvoirs, paramètres de rythme des trappes/piques.

Un outil `tools` convertit les 101 niveaux de `sokobanXSBLevels.py` dans ce format.

## 9. Solveur et vérification

- Solveur (recherche en largeur/A* avec détection des positions mortes) basé sur `core`.
- Pour chaque niveau, l'outil vérifie : solvable en solo ; solvable à 2, 3 et 4 joueurs ; **non solvable sans le pouvoir central** du monde quand le niveau est censé en dépendre ; nombre de coups minimal au-dessus d'un seuil.
- La vérification tourne en CI à chaque modification de niveau.
- Les éléments à rythme (trappes, piques) rendent la recherche plus coûteuse : on accepte que le solveur traite le temps comme partie de l'état, avec une limite ; si un niveau dépasse la limite, il est marqué « vérification manuelle ».
- *(Choix de Claude)* **Niveau d'exigence** : la preuve exacte n'est exigée qu'en **solo**. En coop (2, 3, 4) et pour « impossible sans le pouvoir », la recherche est bornée et heuristique. Les joueurs en trop sont garés, et le solveur cherche sur les coups quand le niveau n'a rien de rythmé, sur les ticks sinon. « Vérification manuelle » est un résultat normal. La CI échoue seulement si un niveau est prouvé impossible en solo.

## 10. Multijoueur

- **Salle** : un joueur crée une salle en choisissant 2, 3 ou 4 joueurs → reçoit un code de 5 caractères et un lien. Les autres rejoignent avec un pseudo. L'hôte choisit le niveau et lance.
- Le **serveur fait autorité** : les clients envoient leurs intentions (direction, pouvoir), le serveur applique `core.step` à chaque tick et diffuse l'état.
- Côté client : les animations interpolent entre états reçus ; pas de prédiction locale au départ (case par case à 10 ticks/s, la latence entre potes reste acceptable). Prédiction envisageable plus tard si nécessaire.
- **Déconnexion** : le joueur devient fantôme ; il peut revenir dans la salle tant qu'elle existe et reprendre au prochain redémarrage du niveau.
- La progression coop (mondes débloqués) est celle de l'hôte.
- *(Choix de Claude)* Dans la salle, **tous les joueurs ont les pouvoirs débloqués par l'hôte**. L'hôte choisit seulement parmi les niveaux qu'il a atteints. Un niveau réussi en coop est aussi marqué comme réussi dans la sauvegarde de chaque invité, ce qui débloque la suite pour lui aussi. Le serveur reçoit la progression de l'hôte à la création de la salle. Il n'y a pas de comptes, donc on fait confiance au navigateur de l'hôte.

## 11. Interface et visuel

- Écrans : accueil (Solo / Créer une salle / Rejoindre), carte des mondes, jeu, pause, victoire/défaite, salle d'attente coop.
- Contrôles : flèches/ZQSD + touches de pouvoirs ; sur mobile, croix directionnelle tactile et boutons de pouvoir.
- Base visuelle : les 7 thèmes existants, recompressés. 4 sprites de joueurs originaux de couleurs différentes, animés (marche 4 directions, poussée, mort).
- **La direction artistique « plus beau » sera arrêtée avec Ghassan sur maquettes** avant de produire de nouveaux graphismes ; la première version jouable utilise les thèmes actuels.
- Son : effets simples (pas, poussée, caisse placée, mort, victoire) ; musique par monde plus tard.
- Sauvegarde solo : progression et pouvoirs débloqués dans le stockage du navigateur.

## 12. Ordre de livraison proposé

1. **Solo web jouable** : core (règles de base), client Phaser avec les thèmes existants, les niveaux convertis, déployé en ligne → les potes peuvent déjà jouer.
2. **Coop 2–4** : serveur Colyseus, salles, pousser les joueurs, caisses lourdes.
3. **Mécaniques** : pouvoirs, objets, obstacles, mort et fantômes, monde par monde.
4. **Solveur + refonte des niveaux** monde par monde.
5. **Visuel** : maquettes, sprites originaux, effets, sons.
6. **Préparation publique** : droits des niveaux et images, nom, page d'accueil.

*(Choix de Claude)* Le premier plan de travail détaille les étapes 1 et 2. Le `core` et le format de niveau sont toutefois conçus dès le départ pour accueillir toutes les mécaniques des sections 6 à 8. Les étapes 3 à 6 auront chacune leur propre plan.

## 13. Laissé au constructeur

- Table exacte des symboles de niveau.
- Valeurs d'équilibrage (durées des rythmes, nombre de charges, seuils du solveur).
- Structure interne de l'état et des messages réseau.
- Choix précis de l'hébergeur parmi les offres gratuites/peu chères.
