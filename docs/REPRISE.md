# Reprendre le projet Sokoban Online

Ce fichier sert à reprendre le travail, avec Claude dans une nouvelle session ou avec une autre IA. Il résume où en est le projet et ce qu'il reste à faire.

État au 29/11/2026 : branche `dev/phases-1-2`. La branche `main` ne contient que les documents.

## Documents de référence (à lire dans cet ordre)

1. `docs/superpowers/specs/2026-11-29-sokoban-online-design.md` : le **document de conception**. C'est lui qui fait foi en cas de doute.
2. `docs/superpowers/plans/2026-11-29-sokoban-online-phases-1-2.md` : le **plan des étapes 1 et 2**, découpé en tâches 1 à 11.
3. Ce fichier, pour l'état actuel.

## Ce qui est fait

Tâches 1 à 6 et 8 à 10 du plan, ainsi que les corrections de la relecture finale. Chaque tâche a été relue, et 280 tests passent.

| Paquet | Contenu |
|---|---|
| `packages/core` | Les règles pures : format de niveau, `step` (poussées, chaînes de joueurs, caisses lourdes, conflits), chrono et protocole coop partagé |
| `packages/client` | Le jeu Phaser 4 : solo (menus, choix des niveaux, sauvegarde, pause) et coop en ligne (salle, lien `?salle=CODE`, spectateurs) |
| `packages/server` | La salle coop Colyseus 0.18 : codes à 5 caractères, 10 ticks/s, reconnexion 60 s, vote pour recommencer |
| `levels/` | 140 niveaux convertis depuis la version Python (le niveau 4 et son miroir 105 sont corrigés), plus 3 niveaux coop de démo |
| `tools/legacy/` | Scripts Python de conversion des niveaux et des images |

## Lancer le projet

Il faut Node.js 26 LTS.

```bash
npm install
npm test
npm run typecheck
npm run dev -w @sokoban/client     # jeu : http://localhost:5173  (?niveau=main/004 pour lancer un niveau précis)
npm run dev -w @sokoban/server     # serveur coop : ws://localhost:2567
```

## Ce qu'il reste à faire, dans l'ordre

1. ~~Corrections demandées par la relecture finale~~ : **faites**. Elles concernaient le vote bloqué par les spectateurs, la déclaration de `tsx` en dépendance du serveur et les déplacements possibles derrière la pause ou le menu. Elles ont été relues, et 280 tests passent.
2. **Tests à la main dans le navigateur** :
   - Solo : jouer le niveau 1 en entier, puis le niveau 4 corrigé. Vérifier la pause, la victoire, la défaite, le redimensionnement de la fenêtre et la sauvegarde.
   - Coop avec deux onglets : créer une salle, la rejoindre par le lien, jouer `coop/001` jusqu'à la victoire, fermer un onglet en pleine partie, voter pour recommencer.
3. ~~Tâche 7, mise en ligne du jeu~~ : **faite**. Le jeu est sur https://ghassan-james.github.io/sokoban-online/ et se redéploie automatiquement à chaque push sur `main` (`.github/workflows/pages.yml`).
4. ~~Tâche 11, mise en ligne du serveur~~ : **faite**. Le serveur tourne sur https://sokoban-online-server.onrender.com (offre gratuite de Render, configurée par `render.yaml` ; il se met en veille quand personne ne joue). L'adresse est passée au build du jeu par la variable de dépôt GitHub `SERVER_URL` (`wss://sokoban-online-server.onrender.com`). Un test de bout en bout à travers Internet a réussi : création de salle, jonction, lancement de `coop/001`, réception des états.
5. **Étapes suivantes du document de conception** :
   - étape 3 : pouvoirs, objets, obstacles, mort et fantômes ;
   - étape 4 : solveur et refonte des niveaux ;
   - étape 5 : nouveau look, à décider sur maquettes ;
   - étape 6 : préparation pour le grand public.

   Chaque étape aura son propre plan.

## Chantier en cours : grille fluide (partie 1 de 3)

- Document de conception : `docs/superpowers/specs/2026-11-29-ressenti-avatars-design.md`. Ghassan l'a validé en demandant de « faire directement ».
- Plan : `docs/superpowers/plans/2026-11-29-grille-fluide.md`.
- État au 29/11 :
  - Tâches 1 et 2 faites et relues.
  - Tâche 3 (prédiction locale) faite, et sa correction aussi (avance d'un RTT complet, placement de chaque intention à son tick). Sa relecture est terminée et **validée** (aucun problème important).
  - Notes pour la tâche 4, issues de la relecture :
    - différer d'environ 70 ms un recul d'une case contre le sens de la marche, puis le faire glisser s'il persiste ;
    - passer à `othersView` la même horloge `performance.now()` que la session ;
    - ignorer les états reçus par l'ancienne session une fois qu'un nouveau message `level` est arrivé (cas d'un onglet masqué) ;
    - en option : faire expirer après environ 3 s les échantillons de RTT trop vieux.
  - **Tâche 4 à faire** : glisse continue, sprites pleins, pose « pousse », effets, saisie en 8 directions (combinaisons de touches et joystick tactile), affichage des autres joueurs via `othersView`, chrono et statut lus depuis l'état serveur, lissage des corrections.
- La version en ligne contient les tâches 1 à 3. La diagonale existe dans les règles mais ne se joue pas encore : la saisie reste en 4 directions jusqu'à la tâche 4.
- Ensuite : partie 2 (avatars personnalisables), puis partie 3 (refonte visuelle). Chacune a sa section dans le document de conception, mais pas encore de plan.

## Chantier en cours de conception (avec Ghassan, pas en autonomie)

**Mouvements fluides, latence et nouveau design.** Ghassan a choisi l'**option A, la « grille fluide »** :
- le jeu reste sur une grille ;
- le perso glisse en continu avec une animation de marche ;
- la marche en diagonale est permise sans couper les coins ;
- les poussées se font seulement en ligne droite ;
- les sprites remplissent les cases, sans espace vide ;
- l'ambiance est douce, dans l'esprit de Pokémon ou d'Animal Crossing, mais avec des graphismes **originaux**.

Le principe suivant a été validé par Ghassan le 29/11/2026 :
- le perso glisse en continu, avec un cycle de marche de 4 images par direction ;
- marche en 8 directions, la diagonale seulement si les deux cases voisines sont libres ;
- poussée orthogonale, avec une pose « pousse », sans espace entre le perso et la caisse ;
- environ 6 cases par seconde en marche, plus lent en poussant ;
- effets : poussière, rebond sur l'objectif, tremblement contre un mur ;
- en coop : prédiction locale avec recalage en douceur, lissage des autres joueurs, serveur à 20 calculs par seconde.

Question ouverte : chaque joueur crée-t-il son propre personnage, ou y a-t-il 4 personnages fixes ? Ensuite viendra la direction artistique, à choisir sur maquettes.

En coop, le but est de réduire la latence (prédiction côté client). La conception n'est pas finie : il manque la suite des questions, puis le document de conception à faire approuver par Ghassan. **Aucune IA ne doit coder ce chantier tant que le document n'est pas approuvé.**

## File de tâches autonomes

Une tâche planifiée Claude, « Sokoban – avancée autonome », s'exécute dans le cloud toutes les 6 heures. Elle prend une tâche de cette file et ouvre une pull request. On la gère sur https://claude.ai/code/routines/trig_0195Mtzo2pd8wid9jpUrXfrT.

Ce sont des petites tâches sûres, qu'une IA peut faire seule, dans l'ordre. Pour chacune : une branche `auto/<nom>`, des tests, une pull request. Ne jamais fusionner soi-même.

- [ ] Serveur : nettoyer les pseudos (retirer les retours à la ligne et les caractères de contrôle, réduire les espaces multiples) dans `cleanName` de `packages/server/src/CoopRoom.ts`, avec un test.
- [ ] Serveur : remplacer `MAX_MAIN_LEVELS = 140`, écrit en dur dans `CoopRoom.ts`, par le nombre de niveaux `main/*` chargés.
- [ ] Core : `parseLevel` doit refuser une clé d'en-tête en double, avec un test.
- [ ] Core : n'émettre `boxOnGoal` que si la caisse n'était pas déjà sur un objectif avant le mouvement, avec un test.
- [ ] Core : ajouter un test qui résout `coop/001` à 4 joueurs.
- [ ] Client : au démarrage, ne précharger que le thème du monde du niveau demandé, et charger les autres à la demande.

## Décisions prises en route

Ces décisions ne figurent pas toutes dans le document de conception.

- Les joueurs morts ou déconnectés sont des **fantômes** : ils n'occupent aucune case et ne peuvent pas être poussés.
- Une case occupée par un joueur qui part au même tick compte quand même comme occupée. Ce choix rend la résolution indépendante de l'ordre des joueurs.
- Si deux poussées visent le même élément au même tick, toutes les deux échouent.
- Un joueur poussé par un coéquipier prend lui aussi le délai entre deux déplacements.
- Sur environ 55 niveaux très serrés, les départs des joueurs 2 à 4 sont placés « au mieux », parfois dans des recoins. C'est **provisoire**, à revoir à l'étape 4 avec le solveur. Pour le coop, il vaut mieux utiliser les niveaux `coop/*` en attendant.
- Pour retirer les 2 caisses en trop du niveau 4 et du niveau 105, on a mesuré les distances en traitant les caisses comme du sol.
- Les bordures des thèmes sont compressées en 256 couleurs, pour que le dossier d'images tienne sous 8 Mo.
- Côté serveur, `yourIndex: -1` désigne un **spectateur** : un joueur revenu après un redémarrage qui s'est fait sans lui, ou un joueur en trop.
- Colyseus ne fait pas la différence entre une salle pleine et une partie en cours. Le message affiché est donc « Salle pleine ou partie déjà en cours ».
- La partie coop utilise toujours un chrono de 180 s, sauf si le niveau en fixe un.
- Après le départ de l'hôte, la salle garde la progression (`unlockedMain`) de celui qui l'a créée.

## Petits défauts connus, non bloquants

- Le parseur de niveaux écrase silencieusement une clé d'en-tête en double.
- L'événement `boxOnGoal` se déclenche aussi quand une caisse passe d'un objectif à un autre.
- Les 7 mondes sont tous préchargés au démarrage (3,9 Mo).
- Il n'y a pas de test de partie à 4 joueurs.
- Les pseudos peuvent contenir des retours à la ligne (à nettoyer côté serveur).
- Aucune limite de création de salles par adresse IP (à ajouter avant une sortie publique).
- `MAX_MAIN_LEVELS = 140` est écrit en dur dans `CoopRoom.ts`.
- `express` et `@colyseus/tools` sont des dépendances inutilisées.
- Une touche encore enfoncée à la fermeture d'un menu ne fait rien tant qu'elle n'est pas relâchée puis enfoncée à nouveau.
- Un joueur qui a voté puis s'est déconnecté reste compté dans le vote en cours.

## Pour une autre IA

Copie ce message au début de la conversation :

> Tu reprends le projet Sokoban Online dans `C:\Users\976gh\Downloads\sokoban-online` (dépôt GitHub `ghassan-james/sokoban-online`). Lis `AGENTS.md`, puis `docs/REPRISE.md`, et suis leurs règles. Réponds-moi en français. Prends la prochaine tâche indiquée, travaille sur une branche, fais passer `npm test` et `npm run typecheck`, puis ouvre une pull request. Ne pousse jamais sur `main` et ne crée aucun compte sans me demander.
