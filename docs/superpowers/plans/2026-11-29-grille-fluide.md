# Grille fluide — Plan (partie 1 : mouvements et latence)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** déplacements fluides en 8 directions sur grille, sans espace vide, avec un coop qui répond instantanément grâce à la prédiction locale.

**Architecture:**
- Le moteur pur `packages/core` gagne la diagonale (marche seulement, sans couper les coins) et des délais par type de mouvement, avec un tick à 50 ms.
- Le serveur numérote les intentions (accusés de réception `acks`).
- Le client prédit son propre joueur avec `core.step` à partir du dernier état serveur, interpole les autres joueurs, et anime une glisse continue.

**Tech Stack:** TypeScript 7, Vitest 5, Phaser 4.2.1, Colyseus 0.18 (`@colyseus/core` 0.18.30, `@colyseus/sdk` 0.18.10).

**Spec:** `docs/superpowers/specs/2026-11-29-ressenti-avatars-design.md` (section 3). Les contraintes générales viennent de `docs/superpowers/specs/2026-11-29-sokoban-online-design.md`.

## Global Constraints

- Tout texte visible est en français. `packages/core` reste pur (ni DOM, ni Node, ni `Math.random`). Les versions des dépendances sont exactes.
- `TICK_MS = 50`. `WALK_TICKS = 3`, `DIAGONAL_TICKS = 4`, `PUSH_TICKS = 4`. `MOVE_COOLDOWN_TICKS` est supprimé.
- Diagonale : marche uniquement, permise seulement si la case visée **et** les deux cases orthogonales voisines sont libres (ni mur, ni caisse, ni joueur vivant). Elle ne pousse jamais et ne fait jamais partie d'une chaîne.
- Poussée, chaînes, caisses lourdes et conflits restent identiques au comportement actuel.
- Intention collante conservée : `pending ?? held`, consommée quand `cooldown <= 1`.
- Le solo fonctionne sans serveur. Tous les tests existants restent verts : les valeurs de délai qu'ils contiennent sont adaptées, leur sens ne change pas.

## Review Focus

1. **Coin coupé** : une diagonale entre deux caisses placées en diagonale est refusée (test : Task 1).
2. **Latence de 150 ms en coop** : le joueur local bouge à l'écran au moment même de l'appui (test de prédiction pure : Task 3).
3. **Désaccord avec le serveur** (deux joueurs visent la même case) : le joueur local revient à la bonne case par une glisse, sans téléportation ni divergence durable (Task 3).
4. **Touche maintenue** : le mouvement s'enchaîne sans pause visible entre les cases (Task 4, vérification dans le navigateur par le contrôleur).
5. **Deux touches enfoncées puis une relâchée** : la diagonale redevient orthogonale sans à-coup (Task 4).

---

### Task 1 : Moteur — 8 directions, diagonale, délais par mouvement, tick à 50 ms

**Files:**
- Modify : `packages/core/src/types.ts`, `packages/core/src/rules.ts`, `packages/core/test/rules.test.ts`, `packages/core/test/levelsFiles.test.ts`
- Modify (compilation uniquement) : tous les fichiers de `packages/client` et `packages/server` qui importent `MOVE_COOLDOWN_TICKS` ou qui énumèrent `Dir`

**Interfaces:**
- Produces :
  ```ts
  type OrthoDir = 'up' | 'down' | 'left' | 'right';
  type DiagDir = 'upLeft' | 'upRight' | 'downLeft' | 'downRight';
  type Dir = OrthoDir | DiagDir;
  const DIRS: readonly Dir[];                 // les 8, ordre : up, down, left, right, upLeft, upRight, downLeft, downRight
  function isDiagonal(d: Dir): d is DiagDir;
  const TICK_MS = 50; const WALK_TICKS = 3; const DIAGONAL_TICKS = 4; const PUSH_TICKS = 4;
  type MoveKind = 'walk' | 'diagonal' | 'push';
  interface PlayerState { …existant…; lastMove: MoveKind | null }   // null au départ
  ```
- `step` :
  - un acteur en diagonale qui réussit reçoit `cooldown = DIAGONAL_TICKS` et `lastMove = 'diagonal'` ;
  - un acteur orthogonal qui avance sans pousser reçoit `WALK_TICKS` et `'walk'` ;
  - tout membre d'une chaîne dont la tête pousse une caisse ou un joueur, ainsi que le joueur poussé, reçoit `PUSH_TICKS` et `'push'` ;
  - un acteur bloqué garde son `lastMove`.
  - Les mouvements diagonaux passent par la même résolution des conflits que les autres : même case visée, ou case tenue par un élément qui ne bouge pas.

- [ ] **Step 1 : Tests (RED)** dans `rules.test.ts` :
  - `diagonal walk` : de (1,1) vers `downRight` sur un sol ouvert → (2,2), `lastMove === 'diagonal'`, `cooldown === 4`.
  - `diagonal refused when cutting a corner` : un mur en (2,1) bloque `downRight` depuis (1,1), et une caisse en (1,2) le bloque aussi → `blocked`, position inchangée.
  - `diagonal never pushes` : une caisse sur la case diagonale visée → `blocked`, caisse immobile.
  - `diagonal between two diagonal boxes refused` : des caisses en (2,1) et (1,2) → `downRight` depuis (1,1) est refusé (Review Focus 1).
  - `walk vs push delays` : une marche simple donne `cooldown === 3` et `'walk'` ; une poussée de caisse donne `cooldown === 4` et `'push'` ; un coéquipier poussé reçoit aussi 4 et `'push'`.
  - `diagonal conflicts` : deux joueurs qui visent la même case, l'un en diagonale et l'autre en orthogonal → aucun ne bouge.
  - `timer at 20 ticks per second` : `createState(l, 1, 1).ticksLeft === 20`.
  - Adapter les tests existants qui supposaient un délai de 2 et un tick de 100 ms.
- [ ] **Step 2 :** `npm test -w`… lancer `npm test` → RED.
- [ ] **Step 3 : Implémenter.** Ajouter le chemin diagonal dans `step` : un acteur diagonal ne forme pas de chaîne, sa case doit être libre dans l'instantané pris au début du tick, et les deux voisines orthogonales aussi. Mettre à jour le helper de rejeu de `levelsFiles.test.ts` (il attend déjà « jusqu'à ce que le joueur ait bougé ») et faire compiler le client et le serveur avec les nouvelles constantes. Remplacer partout `MOVE_COOLDOWN_TICKS` par le délai adapté ; pour la durée des animations du client, utiliser `WALK_TICKS` en attendant la Task 4.
- [ ] **Step 4 :** `npm test` et `npm run typecheck` → GREEN.
- [ ] **Step 5 : Commit** `feat(core): 8-direction movement, diagonal walk, per-move delays, 20 Hz ticks`.

### Task 2 : Protocole et serveur — intentions numérotées, accusés de réception

**Files:**
- Modify : `packages/core/src/protocol.ts`, `packages/server/src/CoopRoom.ts`, `packages/server/test/coopRoom.test.ts`, `packages/client/src/session/RemoteSession.ts` (envoi de `seq` uniquement), `packages/client/test/remoteSession.test.ts`

**Interfaces:**
- Consumes : `Dir`, `DIRS` (Task 1).
- Produces :
  ```ts
  interface IntentMessage { dir: Dir | null; seq: number }     // seq entier ≥ 1, croissant par client
  interface StateMessage { state: GameState; events: GameEvent[]; acks: number[] }  // acks[i] = seq de la dernière intention du joueur i prise en compte par un tick (0 si aucune)
  ```
- Côté serveur :
  - valider `dir ∈ DIRS ∪ {null}` et `seq` entier, strictement supérieur au dernier `seq` reçu du même joueur (sinon, ignorer le message) ;
  - garder le `seq` de la dernière intention **consommée** par un tick ;
  - remettre les `acks` à zéro au redémarrage d'un niveau.

- [ ] **Step 1 : Tests (RED)** :
  - `intents carry seq and acks echo it` : après `intent {dir:'right', seq:1}` et un tick, `state.acks[0] === 1` ;
  - `stale seq ignored` : `seq:1` envoyé deux fois → la seconde est ignorée ;
  - `diagonal intent accepted` : `'downRight'` est accepté ;
  - `invalid dir rejected` : `'nord'` est ignoré ;
  - côté client, `RemoteSession` envoie des `seq` croissants.
- [ ] **Step 2 :** RED. **Step 3 :** implémenter. **Step 4 :** `npm test`, `npm run typecheck` → GREEN.
- [ ] **Step 5 : Commit** `feat(server): numbered intents with per-player acks at 20 Hz`.

### Task 3 : Client — prédiction locale, recalage, interpolation des autres

**Files:**
- Create : `packages/client/src/session/prediction.ts`, `packages/client/test/prediction.test.ts`
- Modify : `packages/client/src/session/RemoteSession.ts`, `packages/client/src/session/Session.ts` (si besoin), `packages/client/test/remoteSession.test.ts`

**Interfaces:**
- Consumes : `step`, `GameState`, `Dir`, `TICK_MS` (Task 1) ; `StateMessage.acks`, `IntentMessage.seq` (Task 2).
- Produces :
  ```ts
  interface PendingIntent { seq: number; dir: Dir | null; sentAt: number }   // sentAt en ms (horloge du client)
  /** État affiché : l'état serveur avancé de `aheadTicks` ticks en rejouant les intentions locales non confirmées ; les autres joueurs gardent `othersHeld`. */
  function predict(level: LevelDef, server: GameState, localPlayer: number, pending: PendingIntent[], othersHeld: (Dir | null)[], aheadTicks: number): GameState;
  function estimateAheadTicks(rttMs: number): number;           // ceil(rttMs / 2 / TICK_MS), borné entre 0 et 8
  ```
- `RemoteSession` :
  - **côté joueur local :**
    - garde `pending` ;
    - retire les intentions dont `seq <= acks[localPlayer]` ;
    - estime le RTT à partir du délai entre l'envoi d'un `seq` et son accusé (moyenne glissante) ;
    - à chaque `update(deltaMs)`, avance sa prédiction d'un tick local toutes les `TICK_MS` ;
    - à chaque nouvel état serveur, recalcule `predict(…)` ;
    - `state` renvoie l'état prédit pour le joueur local et les caisses ;
  - **côté autres joueurs :**
    - expose `othersView(nowMs)`, qui donne la position interpolée des autres joueurs, avec 100 ms de retard sur les états serveur horodatés à la réception.
- En spectateur (`localPlayer === -1`), aucune prédiction : l'état serveur est interpolé tel quel.

- [ ] **Step 1 : Tests (RED)** dans `prediction.test.ts` :
  - `moves immediately under latency` : état serveur au tick T, une intention `right` en attente, `aheadTicks = 3` → le joueur local a déjà avancé d'une case dans l'état prédit (Review Focus 2) ;
  - `acked intents are not replayed twice` : avec un `ack` égal au `seq` de l'intention, la prédiction ne rejoue rien et correspond à l'état serveur avancé sans entrée ;
  - `server disagreement wins` : le serveur montre le joueur local bloqué (conflit) → la prédiction repart de la position serveur et ne garde pas l'ancienne avance (Review Focus 3) ;
  - `estimateAheadTicks` : 0 ms → 0, 100 ms → 1, 150 ms → 2, 2000 ms → 8 ;
  - dans `remoteSession.test.ts`, un faux `Room` permet de vérifier qu'une intention envoyée modifie `session.state` avant toute réponse du serveur.
- [ ] **Step 2 :** RED. **Step 3 :** implémenter. **Step 4 :** GREEN, plus `npm run typecheck`.
- [ ] **Step 5 : Commit** `feat(client): local prediction and remote interpolation for coop`.

### Task 4 : Rendu et entrées — glisse continue, sprites pleins, effets, diagonales

**Files:**
- Modify : `packages/client/src/render/BoardView.ts`, `packages/client/src/input.ts`, `packages/client/src/scenes/GameScene.ts`
- Create : `packages/client/src/render/motion.ts`, `packages/client/test/motion.test.ts`, `packages/client/test/input.test.ts` (si la logique de combinaison est isolable)

**Interfaces:**
- Consumes : `PlayerState.lastMove`, `WALK_TICKS`, `DIAGONAL_TICKS`, `PUSH_TICKS`, `TICK_MS`, `isDiagonal` (Task 1) ; `RemoteSession.othersView` (Task 3).
- Produces :
  ```ts
  // motion.ts (pur)
  function moveDurationMs(kind: MoveKind): number;     // ticks du mouvement × TICK_MS
  function combineDirs(pressed: OrthoDir[]): Dir | null; // ex. [up, right] → upRight ; directions opposées → la plus récente ; une seule → elle-même
  ```
- **Rendu :**
  - chaque pas est une interpolation **linéaire** sur `moveDurationMs(lastMove)`. Si un nouveau pas arrive avant la fin, il repart de la position affichée actuelle, sans retour en arrière. Quand aucun pas ne suit, une décélération de 60 ms termine le mouvement ;
  - caisse : taille `tile - 4` ;
  - joueur : largeur `tile` et hauteur `tile * 1.25`, ancré en bas de sa case ;
  - profondeur = `y` (un objet plus bas passe devant) ;
  - animation : balancement et petit rebond à chaque pas ; pose penchée quand `lastMove === 'push'` ;
  - sprite selon la direction : pour une diagonale, prendre la composante horizontale.
  - effets :
    - à chaque poussée, 3 à 5 petites particules de poussière derrière la caisse ;
    - événement `boxOnGoal` : rebond de la caisse et éclat doux ;
    - événement `blocked` pour le joueur local : tremblement horizontal de 2 px pendant 120 ms.
- **Entrées :**
  - flèches et ZQSD : on garde toutes les touches orthogonales enfoncées, et `combineDirs` produit la direction envoyée ;
  - tactile : la croix devient un joystick à 8 directions (zone circulaire, angle découpé en 8 secteurs).

- [ ] **Step 1 : Tests (RED)** dans `motion.test.ts` :
  - `moveDurationMs('walk') === 150`, `'diagonal' === 200`, `'push' === 200` ;
  - `combineDirs([up, right]) === 'upRight'`, `combineDirs([left]) === 'left'`, `combineDirs([up, down]) === 'down'` (la plus récente), `combineDirs([]) === null` ;
  - relâcher une touche d'une diagonale donne l'orthogonale restante (Review Focus 5).
- [ ] **Step 2 :** RED. **Step 3 :** implémenter le rendu et les entrées. **Step 4 :** `npm test`, `npm run typecheck`, `npm run build -w @sokoban/client` → GREEN.
- [ ] **Step 5 : Commit** `feat(client): continuous glide, full-size sprites, push pose, effects, 8-way input`.
