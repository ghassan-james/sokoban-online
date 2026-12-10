# Reprendre le projet Sokoban Online

Ce fichier sert à reprendre le travail, avec Claude dans une nouvelle session ou avec une autre IA. Il résume où en est le projet et ce qu'il reste à faire.

État au 29/11/2026 : branche de travail `feat/ressenti`. `main` contient la version en ligne.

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

## Chantier en cours : ressenti et personnages (branche `feat/ressenti`)

- Conception : `docs/superpowers/specs/2026-11-29-ressenti-avatars-design.md`, sections 3, 4 et 8 (la section 8 contient les demandes de Ghassan du 29/11 au soir).
- Fait sur `feat/ressenti` (425 tests verts, relecture finale faite, coop testé en local avec 2 clients simulés) :
  - parties 1 et 2 du document : glisse continue, 8 directions au clavier, joystick tactile, sprites pleins, animations au repos, poses « pousse » et « tourne », effets ;
  - tourner avant de pousser (`TURN_TICKS = 3`) ;
  - manette (API Gamepad) ;
  - choix du temps à la création d'une salle coop (3, 5, 10 ou 20 min, ou sans limite ; 10 min par défaut) ;
  - avatars personnalisables avec 8 personnages tout faits (écran « Mon personnage »).
- **À faire ensuite** :
  - fusionner dans `main`, avec l'accord de Ghassan ;
  - tester en ligne le coop, les avatars des autres joueurs et une vraie manette ;
  - partie 3 (refonte visuelle) ;
  - étape 3 du premier document : pouvoirs, objets, pièges et fantômes. **Aucun niveau n'a encore de pouvoirs.**
- **Demandes de Ghassan du 29/11 au soir, à faire après la remise à zéro de sa limite :**
  - persos : taille réduite (« Moyenne » = 0,85 case) et réglage Petite/Moyenne/Grande dans « Mon personnage » : **fait** ;
  - les avatars font trop féminins et trop « Animal Crossing/Tomodachi » : refaire les 8 persos dans la DA du perso de base : **fait**. Les persos sont des variantes du sprite de base : `tools/assets/avatar_parts.py` découpe les images du joueur en zones et produit `avatarParts.png` + `avatarZones.png` (6 coiffures, 3 tenues, 2 pas, cheveux devant/derrière) ; le client superpose et recolore (`src/avatar/parts.ts`). Le 1er perso (Basile) est exactement le perso de base. Le code SVG est supprimé. Décisions prises sans Ghassan : « Accessoire » devient « Gants » (jaunes, rouges, verts, blancs, sans gants), 3 tenues au lieu de 6 (les anciens choix 3 à 5 enregistrés retombent sur la salopette), t-shirt toujours blanc. Coût si faux : retoucher le script Python et `palette.ts`. Planche de contrôle : `AVATAR_PLANCHE=chemin.png npx vitest run packages/client/test/avatar.test.ts` ;
  - décors (murs, sol, cadres) : on voyait les images découpées : **fait**. Le décor est dessiné par le code (`src/render/decor/`) dans une seule texture par plateau, redessinée quand la case change : sol continu, murs en volume raccordés selon leurs 8 voisins (coins extérieurs arrondis, face avant, dessus plus clair), ombre portée douce, cadre arrondi, une palette et de petits détails par monde. Les anciennes images `themes/` et `goal.png` sont retirées. Décisions prises sans Ghassan : les objectifs sont redessinés (anneau coloré avec losange, une couleur par monde, au lieu de la flèche noire) et les cases hors des murs prennent le sol du cadre. Coût si faux : retoucher `palettes.ts` / `paint.ts`. Captures : `.superpowers/sdd/ressenti/decor-avant-*.png` et `decor-apres-*.png` ;
  - image de fond : le perso en haut à gauche a 3 jambes, à corriger.
- Points à surveiller :
  - un joueur qui suit un coéquipier en file et change de direction se tourne d'abord ;
  - le menu principal ne se pilote pas à la manette ;
  - les cheveux longs de dos forment un gros bloc, et les pas de profil ont de petits défauts entre les jambes (invisibles à la taille du jeu) ;
  - sous Windows, le serveur local tournait à environ 62 ms par tick (la prédiction sautait parfois de 2 cases) : corrigé le 30/11 sur `feat/fluidite` (`tickClock.ts`).

## Chantier en cours : étape 3, mécaniques (branche `feat/pouvoirs`)

- Plan : `docs/superpowers/plans/2026-11-30-etape3-mecaniques.md`. Tâches 1 à 5 faites (moteur, serveur, client) et **en ligne depuis le 30/11** (commit 3c93c3a, déployé sans relecture finale à la demande de Ghassan, limite atteinte).
- Rapports et interfaces : `.superpowers/sdd/etape3/t1-report.md` à `t5-report.md` (dossier local, ignoré par git).
- **À faire** : Task 6 (solveur solo dans `tools/solver/`, tutoriels 021/041/061/081/101/121, obstacles dans les niveaux de chaque monde). Elle a été interrompue avant tout commit : à relancer depuis le début. Ensuite, une relecture finale de la branche.
- **Tâche 7 faite (30/11, pas encore en ligne)**, demandée par Ghassan :
  - sur tactile, choix entre joystick et croix à 8 flèches ;
  - écran « Commandes tactiles » (bouton Réglages du menu, pause, menu en ligne) pour glisser les commandes, régler leur taille (70–140 %) et revenir aux réglages par défaut ; positions enregistrées sous `sokoban-online/controls/v1`, en portrait et en paysage ;
  - fonds en pixel art dessinés par le code pour les 7 mondes, animés ; `background.webp` est supprimé.
  - Rapport : `.superpowers/sdd/etape3/t7-report.md`.
  - Reste à essayer sur un vrai téléphone (glisser au doigt, fluidité). Sur un écran très petit (431×342), le panneau de réglages déborde sur le bouton pause.
  - Décisions prises seules : une seule page pour tout ; une taille commune à toutes les commandes (coût moyen s'il en faut une par commande) ; le fond du menu suit le dernier monde joué.
- En attendant, les niveaux réels n'ont pas d'obstacles. Les pouvoirs arrivent avec les charges par défaut (gant aimant ×2 dès le niveau 21, etc.). Les niveaux de démo sont dans `levels/demo/` (en développement seulement).

## Chantier : fluidité et optimisation (branche `feat/fluidite`, 30/11)

- Demandé par Ghassan : « optimisation au max, fluidité des mouvements, bugs de poussée ». 12 commits sur a901a61. Rapport complet : `.superpowers/sdd/fluidite/report.md`.
- Corrigé (avec tests, dont `client/test/fluidity.test.ts` qui simule l'affichage à 30, 60, 120 et 144 Hz) :
  - vitesse de glisse irrégulière ;
  - caisse partant avant le contact ;
  - autres joueurs saccadés en coop ;
  - serveur à 62 ms par tick sous Windows ;
  - pic de vitesse sur glace et tapis ;
  - coin coupé dans les virages ;
  - états reçus en rafale.
- Optimisé :
  - `board.update` passe d'environ 150 µs à 5 µs par image ;
  - un message `tick` de 30 octets remplace l'état complet quand rien ne bouge ;
  - Phaser est dans un fichier à part, mis en cache.
- **Le client et le serveur doivent être mis en ligne ensemble** (nouveau message `tick`).
- Aucune durée ni règle du moteur n'a changé.
- Décisions prises seules :
  - la caisse suit son pousseur affiché ;
  - `EXTEND_SHARE = 0,5` pour la glace ;
  - pas de qualité adaptative ;
  - pas de « fenêtre d'accord » pour les diagonales au clavier : si ↑ puis → arrivent à des ticks différents, on fait d'abord un pas vers le haut. C'est à décider avec Ghassan.
- Pas vérifié : vrai téléphone, vraie manette, coop à deux onglets, serveur Render.

## Mobile, temps solo, reconnexion (branche `feat/mobile`, en ligne le 30/11)

- **Temps en solo** : bouton « Temps » sur l'écran de choix des niveaux, avec 3, 5, 10, 20 min ou « Sans limite ». Le choix du joueur passe avant le `time:` du niveau.
- **Écran tactile** :
  - le plateau prend toute la place et les commandes passent par-dessus (opacité 0,65) ;
  - zoom à des cases de 40 à 48 px, si le niveau entier aurait des cases de moins de 75 % de cette taille ;
  - la caméra suit la position affichée du perso (`camera.ts`, `screenSpace.ts` : profondeur 0 à 50 = plateau qui défile, le reste est fixe) ;
  - bouton « Vue » ;
  - zones des encoches (`safeArea.ts`).
- **Reconnexion** :
  - la place est gardée 180 s, salle d'attente comprise ;
  - un joueur absent reste immobile et vivant (avant : fantôme) ;
  - le client se reconnecte au retour sur la page (`session/rejoin.ts`, jeton dans sessionStorage) ;
  - la relance immédiate utilise des membres privés du SDK Colyseus 0.18.10.
- **Pas fait** : pincement, plein écran, message « X s'est absenté ».
- **Pas vérifié** : vrai téléphone, paysage, coop à deux onglets, reconnexion de bout en bout.
- Mis en ligne vite, à la demande de Ghassan (limite proche), sans relecture.

## File de tâches autonomes

Une tâche planifiée Claude, « Sokoban – avancée autonome », s'exécute dans le cloud toutes les 6 heures. Elle prend une tâche de cette file et ouvre une pull request. On la gère sur https://claude.ai/code/routines/trig_0195Mtzo2pd8wid9jpUrXfrT.

Ce sont des petites tâches sûres, qu'une IA peut faire seule, dans l'ordre. Pour chacune : une branche `auto/<nom>`, des tests, une pull request. Ne jamais fusionner soi-même.

- [ ] Serveur : nettoyer les pseudos (retirer les retours à la ligne et les caractères de contrôle, réduire les espaces multiples) dans `cleanName` de `packages/server/src/CoopRoom.ts`, avec un test.
- [x] Serveur : remplacer `MAX_MAIN_LEVELS = 140`, écrit en dur dans `CoopRoom.ts`, par le nombre de niveaux `main/*` chargés.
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
- En coop, c'est l'hôte qui choisit le temps à la création de la salle, et ce choix remplace celui du niveau.
- Après le départ de l'hôte, la salle garde la progression (`unlockedMain`) de celui qui l'a créée.

## Décisions de la tâche autonome `auto/max-niveaux-main`

- Le nombre de niveaux `main/*` est compté à chaque usage (`countMainLevels(getLevels().keys())`) plutôt qu'une fois au chargement du module, pour suivre les niveaux ajoutés dans les tests. Coût si faux : négligeable (ajouter un cache).
- Les tests ont tourné sous Node 22.23 (Node 26 non téléchargeable dans l'environnement cloud) : à revérifier en CI.

## Petits défauts connus, non bloquants

- Le parseur de niveaux écrase silencieusement une clé d'en-tête en double.
- L'événement `boxOnGoal` se déclenche aussi quand une caisse passe d'un objectif à un autre.
- Les 7 mondes sont tous préchargés au démarrage (3,9 Mo).
- Il n'y a pas de test de partie à 4 joueurs.
- Les pseudos peuvent contenir des retours à la ligne (à nettoyer côté serveur).
- Aucune limite de création de salles par adresse IP (à ajouter avant une sortie publique).
- `express` et `@colyseus/tools` sont des dépendances inutilisées.
- Une touche encore enfoncée à la fermeture d'un menu ne fait rien tant qu'elle n'est pas relâchée puis enfoncée à nouveau.
- Un joueur qui a voté puis s'est déconnecté reste compté dans le vote en cours.

## Pour une autre IA

Copie ce message au début de la conversation :

> Tu reprends le projet Sokoban Online dans `C:\Users\976gh\Downloads\sokoban-online` (dépôt GitHub `ghassan-james/sokoban-online`). Lis `AGENTS.md`, puis `docs/REPRISE.md`, et suis leurs règles. Réponds-moi en français. Prends la prochaine tâche indiquée, travaille sur une branche, fais passer `npm test` et `npm run typecheck`, puis ouvre une pull request. Ne pousse jamais sur `main` et ne crée aucun compte sans me demander.
