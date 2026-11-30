# Étape 3 — Pouvoirs, objets, obstacles, mort et fantômes — Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** ajouter au jeu les mécaniques des sections 6.3 à 6.7 et la progression de la section 7 du document de conception, en solo comme en coop.

**Architecture :** tout se passe dans le moteur pur `packages/core` (`step` reste l'unique source de vérité, partagée par le solo, le serveur et la prédiction). Le serveur transmet les nouvelles intentions. Le client affiche et pilote.

**Spec :** `docs/superpowers/specs/2026-11-29-sokoban-online-design.md`, sections 6 à 8 et 10. Ghassan a demandé le 30/11 : « vas-y, on les intègre ».

## Global Constraints

- Tout texte visible est en français. `packages/core` reste pur (ni DOM, ni Node, ni `Math.random`). Les versions des dépendances sont exactes.
- Un niveau doit rester **terminable en solo** (caisses lourdes et boutons s'adaptent au nombre de joueurs).
- La règle « tourner avant de pousser » (`TURN_TICKS`), les 8 directions, la prédiction coop et les acks restent valables.
- Résolution **déterministe et indépendante de l'ordre des joueurs** : en cas de conflit, les mouvements en conflit sont annulés.
- Les niveaux existants sans nouveaux symboles se jouent exactement comme avant.
- `npm test`, `npm run typecheck`, `npm run build -w @sokoban/client` au vert à chaque commit.

## Décisions prises par Claude (à corriger en jouant)

- **Déblocage des pouvoirs**, comme la section 7 : gant aimant quand on atteint la Prairie (niveau 21), poussée double au Volcan (61), téléporteur au Ciel (101). On le calcule depuis `unlockedMain` : rien à migrer dans les sauvegardes.
- **Charges par défaut** si l'en-tête du niveau n'en donne pas : 2 charges de gant aimant à partir de la Prairie, 1 de poussée double à partir du Volcan, 1 de téléporteur à partir du Ciel. Le niveau peut les changer avec `powers: aimant=3 double=0 teleport=1`.
- **Utilisation d'un pouvoir** : il agit dans la direction où le joueur regarde (`facing`, orthogonale). Touches : `1` gant aimant, `2` poussée double, `3` téléporteur ; à la manette X, Y et RB ; sur tactile, trois boutons ronds. Une charge n'est consommée que si l'action réussit.
- **Sablier** : +30 s (sans effet en « Sans limite »). **Retour arrière** : solo seulement ; il annule le dernier pas.
- **Rythme des trappes et piques** : 2 s ouvertes, 2 s fermées, réglable par l'en-tête (`rhythm: 40,40` en ticks).
- **Tourelle** : tire toutes les 3 s. Le tir est instantané sur sa ligne jusqu'au premier mur ou caisse.

## Tâches

### Task 1 : Moteur — pouvoirs
- [x] `PowerId = 'aimant' | 'double' | 'teleport'` ; `unlockedPowers(unlockedMain)` ; en-tête `powers:` ; charges par joueur dans `PlayerState` (`charges: Record<PowerId, number>`) ; `createState(level, playerCount, timeLimitSec, powers)`.
- [x] `step(level, state, intents, actions?)` : `actions[i]: PowerId | null`, consommée comme une intention quand le joueur peut agir ; coût `PUSH_TICKS`.
- [x] Gant aimant : caisse en `P+d`, case `P-d` libre → joueur en `P-d`, caisse en `P`. Poussée double : caisses en `P+d` et `P+2d`, `P+3d` libre → les deux avancent, le joueur aussi (caisses lourdes comptées comme normales). Téléporteur : première caisse vue en ligne droite (les murs arrêtent la vue, les joueurs non) → le joueur et la caisse échangent leurs places.
- [x] Événements `powerUsed { player, power }`. Tests pour chaque pouvoir, chaque échec, les charges et un conflit en coop.

### Task 2 : Moteur — objets, mort, fantômes, obstacles du Canyon et du Volcan
- [x] Symboles et en-tête documentés dans `levels/README.md`. Objets : sablier, charge, cœur, retour arrière ; un objet peut être caché sous une caisse.
- [x] Mort : `alive = false` → fantôme (ne bloque rien) ; en solo, la partie est perdue (`lost`, raison `death`) ; en coop, la règle « pas assez de joueurs » de 6.7 → statut `lost` avec raison `notEnoughPlayers`. Cœur : ramène un fantôme à côté du porteur.
- [x] Interrupteurs et portes (nombre requis selon le nombre de joueurs), trappes et piques rythmées, lave, caisses de couleur. Tests.

### Task 3 : Moteur — obstacles de la Glace, du Ciel et de l'Espace
- [x] Sol de glace (glisse jusqu'à un obstacle), sol fissuré (trou après un passage), tapis roulants (une case par tick d'entraînement), tourelles. Tests.

### Task 4 : Serveur, protocole et prédiction
- [ ] `IntentMessage` gagne `power?: PowerId | null`. Le serveur valide et transmet les pouvoirs débloqués par l'hôte. La prédiction rejoue aussi les pouvoirs. Gestion de la mort et du redémarrage automatique. Tests.

### Task 5 : Client
- [ ] Rendu de tous les nouveaux éléments, dans le style du décor actuel (`render/decor/`) et du pixel art des persos : objets, portes, trappes, piques, lave, glace, fissures, tapis, tourelles, tirs, caisses de couleur, fantômes (persos transparents), animation de mort.
- [ ] HUD des pouvoirs (icône + charges), touches, manette, boutons tactiles ; message de déblocage (« Nouveau pouvoir : gant aimant ! ») ; retour arrière en solo ; écrans de défaite adaptés.

### Task 6 : Niveaux
- [ ] Un petit solveur solo (BFS, limite de temps) dans `tools/` pour vérifier qu'un niveau est solvable.
- [ ] Le premier niveau de chaque monde à partir de la Prairie devient un tutoriel de sa nouveauté. Les autres niveaux du monde reçoivent ses éléments, et le solveur vérifie qu'ils restent solvables en solo.
- [ ] Mise à jour de `docs/REPRISE.md`.
