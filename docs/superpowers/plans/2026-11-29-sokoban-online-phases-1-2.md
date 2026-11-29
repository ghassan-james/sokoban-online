# Sokoban Online — Plan des étapes 1 et 2 (solo web + coop 2–4)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un Sokoban jouable dans le navigateur, en solo (les 140 niveaux actuels) puis en coop de 2 à 4 joueurs via un code de salle, déployé en ligne.

**Architecture:** Monorepo npm (workspaces). `packages/core` contient les règles pures : `step(level, state, intents)`. Le client Phaser l'exécute lui-même en solo ; en coop, seul le serveur Colyseus l'exécute (10 ticks/s) et diffuse un instantané de l'état. Les niveaux sont des fichiers texte dans `levels/`, lus par le client (import Vite) et par le serveur (fs).

**Tech Stack:** Node 26 LTS, TypeScript 7, npm workspaces, Vitest 5, Vite 8, Phaser 4.2, Colyseus 0.18 (`@colyseus/core`, `@colyseus/ws-transport`, `@colyseus/sdk`, `@colyseus/testing`), Python 3.11 + Pillow (scripts de conversion ponctuels uniquement).

**Spec:** `docs/superpowers/specs/2026-11-29-sokoban-online-design.md`

## Global Constraints

- Tout le texte visible par le joueur est en **français**.
- `packages/core` n'importe **rien** d'autre que du TypeScript standard (ni Phaser, ni Colyseus, ni DOM, ni `Math.random`). `step` est pur et déterministe.
- `TICK_MS = 100` (10 ticks/s). `MOVE_COOLDOWN_TICKS = 2` (un déplacement toutes les 2 ticks quand une touche est maintenue).
- Chrono réglable de **30 s à 10 min**, défaut **180 s** (comme l'original). Score : **+10 par niveau gagné** (comme l'original).
- Mondes et plages de niveaux : Classique 1–20, Prairie 21–40, Canyon 41–60, Volcan 61–80, Glace 81–100, Ciel 101–120, Espace 121–140.
- Coop : 2, 3 ou 4 joueurs choisis à la création ; code de salle de **5 caractères** dans l'alphabet `ABCDEFGHJKMNPQRSTUVWXYZ23456789`.
- Caisse lourde de poids N : se comporte comme une caisse normale si `playerCount < N` (spec 6.3).
- On ne pousse qu'un élément à la fois ; conflits sur une même case pendant un tick → les mouvements concernés sont annulés (spec 6.2).
- Le mode solo fonctionne sans serveur.
- Tout accès à `localStorage` est dans un `try/catch` ; sans stockage, le jeu marche, la progression n'est simplement pas gardée.
- Les dépendances npm sont épinglées à une version exacte dans les `package.json`.

## Review Focus

1. **Fenêtre redimensionnée / téléphone tourné en plein niveau** → le plateau se recalcule et se recentre, l'état de la partie ne change pas (test : Task 5, `layout.test.ts`).
2. **Onglet masqué puis réaffiché en solo** → pas de rafale de déplacements ni de chrono qui saute : la boucle locale exécute au plus 5 ticks par frame (test : Task 5, `localSession.test.ts`).
3. **`localStorage` indisponible ou corrompu** (navigation privée, JSON invalide) → valeurs par défaut, aucune exception (test : Task 6, `save.test.ts`).
4. **Code de salle faux, salle pleine ou partie déjà lancée** → message d'erreur en français, retour au menu, pas d'attente infinie (test : Task 9, `coopRoom.test.ts`, et gestion dans Task 10).
5. **Un joueur ferme l'onglet en pleine partie coop** → il devient fantôme, les autres continuent ; si une caisse lourde devient impossible, message « Pas assez de joueurs — on recommence » puis redémarrage (test : Task 9).

---

## Structure des fichiers

```
package.json                 workspaces + scripts racine (test, typecheck, dev)
tsconfig.base.json
levels/
  manifest.json              { "main": ["main/001.txt", …], "coop": ["coop/001.txt", …] }
  main/001.txt … 140.txt     convertis depuis sokobanXSBLevels.py
  coop/001.txt … 003.txt     niveaux de démo coop (caisses lourdes)
  README.md                  format et table des symboles
tools/legacy/
  convert_levels.py          sokobanXSBLevels.py → levels/main/*.txt (+ départs 2–4)
  build_assets.py            images de sokoban-complet → packages/client/public/assets (recompressées)
packages/core/src/
  types.ts                   types partagés, constantes
  level.ts                   parseLevel, terrainAt
  rules.ts                   createState, step, canStillWin
  index.ts                   ré-exports
packages/core/test/          level.test.ts, rules.test.ts, levelsFiles.test.ts
packages/client/
  index.html, vite.config.ts
  src/main.ts                config Phaser + liste des scènes
  src/levels.ts              chargement des niveaux (import.meta.glob) + manifest
  src/session/Session.ts     interface commune solo/coop
  src/session/LocalSession.ts
  src/session/RemoteSession.ts
  src/save.ts                progression, score, réglage du chrono
  src/layout.ts              taille des cases et position du plateau
  src/themes.ts              monde → chemins d'images
  src/input.ts               clavier + croix tactile → direction
  src/scenes/BootScene.ts, MenuScene.ts, LevelPickerScene.ts, GameScene.ts, LobbyScene.ts
  src/render/BoardView.ts    dessine terrain, caisses, joueurs, cadre ; anime entre états
  src/ui/Hud.ts, Dialog.ts, DomForm.ts
packages/server/src/
  index.ts                   démarrage Colyseus
  levels.ts                  lecture des niveaux via fs
  CoopRoom.ts                salle coop
  roomCode.ts                génération du code
packages/server/test/coopRoom.test.ts
.github/workflows/pages.yml  déploiement du client
render.yaml                  déploiement du serveur (Render)
```

---

# Partie A — Solo web jouable

### Task 1 : Installation et squelette du monorepo

**Files:**
- Create: `package.json`, `tsconfig.base.json`, `.gitignore`, `packages/core/package.json`, `packages/core/tsconfig.json`, `packages/core/src/index.ts`, `packages/core/test/smoke.test.ts`

**Interfaces:**
- Produces : le paquet `@sokoban/core` importable par `@sokoban/client` et `@sokoban/server` ; scripts racine `npm test` (vitest sur tous les paquets) et `npm run typecheck` (`tsc --noEmit -p` pour chaque paquet).

- [ ] **Step 1 : Installer Node.js LTS** — `winget install --id OpenJS.NodeJS.LTS -e`, puis ouvrir un nouveau terminal. Vérifier : `node --version` affiche `v26.x`, `npm --version` répond.
- [ ] **Step 2 : `git init -b main`** dans `C:\Users\976gh\Downloads\sokoban-online` ; `.gitignore` : `node_modules/`, `dist/`, `.env`, `*.log`.
- [ ] **Step 3 : Créer le `package.json` racine** (`"private": true`, `"workspaces": ["packages/*"]`, `"type": "module"`) et `tsconfig.base.json` (`strict: true`, `module: "esnext"`, `moduleResolution: "bundler"`, `target: "es2022"`). Installer en devDependencies racine : `typescript@7.0.2`, `vitest@5.1.2`.
- [ ] **Step 4 : Créer `packages/core`** (`"name": "@sokoban/core"`, `"main": "src/index.ts"`) et un test `smoke.test.ts` qui importe `@sokoban/core` et vérifie `TICK_MS === 100`.
- [ ] **Step 5 : Lancer `npm test`** → FAIL (`TICK_MS` non exporté). Exporter `TICK_MS = 100` et `MOVE_COOLDOWN_TICKS = 2` depuis `index.ts`. Relancer → PASS. `npm run typecheck` → aucune erreur.
- [ ] **Step 6 : Commit** — `git add -A && git commit -m "chore: monorepo skeleton with core package"` (le spec et ce plan entrent dans ce premier commit).

### Task 2 : Format de niveau et `parseLevel`

**Files:**
- Create: `packages/core/src/types.ts`, `packages/core/src/level.ts`, `packages/core/test/level.test.ts`, `levels/README.md`

**Interfaces:**
- Produces :
  ```ts
  type Dir = 'up' | 'down' | 'left' | 'right';
  type Terrain = 'floor' | 'wall' | 'goal';
  type WorldId = 'classique' | 'prairie' | 'canyon' | 'volcan' | 'glace' | 'ciel' | 'espace';
  interface Vec { x: number; y: number }
  interface BoxDef extends Vec { weight: 1 | 2 | 3 | 4 }
  interface LevelDef {
    id: string; name: string; world: WorldId; timeLimitSec: number | null;
    width: number; height: number; terrain: Terrain[];   // row-major, index = y * width + x
    boxes: BoxDef[]; starts: Vec[];                        // starts[0] = joueur 1 ; longueur 1 à 4
  }
  function parseLevel(id: string, text: string): LevelDef;
  function terrainAt(level: LevelDef, x: number, y: number): Terrain;   // hors grille → 'wall'
  ```

**Format** (à recopier dans `levels/README.md`) : en-tête `clé: valeur` (`name`, `world`, `time` optionnel en secondes), une ligne `---`, puis la grille. Symboles : `#` mur, espace ou `-` sol, `.` objectif, `$` caisse, `*` caisse sur objectif, `@` joueur 1, `+` joueur 1 sur objectif, `2` `3` `4` départs des joueurs 2–4 (sur du sol), `A` `B` `C` caisse lourde de poids 2/3/4, `a` `b` `c` la même sur objectif. Les lignes courtes sont complétées par du sol jusqu'à la largeur maximale.

- [ ] **Step 1 : Écrire les tests** dans `level.test.ts` :
  - `parses header and grid` : pour `"name: Test\nworld: prairie\ntime: 60\n---\n#####\n#@$.#\n#####"` → `name === 'Test'`, `world === 'prairie'`, `timeLimitSec === 60`, `width === 5`, `height === 3`, `terrainAt(l,3,1) === 'goal'`, `boxes` égal à `[{x:2,y:1,weight:1}]`, `starts` égal à `[{x:1,y:1}]`.
  - `box and player on goal` : `*` donne une caisse **et** `terrainAt === 'goal'` ; `+` donne `starts[0]` **et** un objectif.
  - `heavy boxes` : `A`→poids 2, `B`→3, `C`→4 ; `b` → poids 3 sur un objectif.
  - `extra starts ordered by player number` : une grille contenant `4`, `2`, `3` dans le désordre → `starts[1..3]` correspondent aux positions de `2`, `3`, `4`.
  - `pads short rows with floor` : une ligne plus courte → `terrainAt(...) === 'floor'` à droite.
  - `outside grid is wall` : `terrainAt(l,-1,0) === 'wall'` et `terrainAt(l,99,0) === 'wall'`.
  - `time is optional` : sans `time:` → `timeLimitSec === null`.
  - `rejects invalid levels` : `toThrow` sans `@`/`+` ; avec deux `@` ; avec un symbole inconnu `?` ; avec `world: mars` ; avec un `3` mais sans `2` ; nombre de caisses ≠ nombre d'objectifs.
- [ ] **Step 2 : `npm test`** → FAIL (`parseLevel` n'existe pas).
- [ ] **Step 3 : Implémenter `types.ts` et `level.ts`**, ré-exporter depuis `index.ts`. Messages d'erreur en français avec l'`id` du niveau.
- [ ] **Step 4 : `npm test`** → PASS.
- [ ] **Step 5 : Commit** — `feat(core): level format and parser`.

### Task 3 : Règles — `createState`, `step`, `canStillWin`

**Files:**
- Create: `packages/core/src/rules.ts`, `packages/core/test/rules.test.ts`
- Modify: `packages/core/src/types.ts`, `packages/core/src/index.ts`

**Interfaces:**
- Consumes : `LevelDef`, `terrainAt`, `Dir` (Task 2).
- Produces :
  ```ts
  interface BoxState { id: number; x: number; y: number; weight: 1 | 2 | 3 | 4 }
  interface PlayerState { id: number; x: number; y: number; alive: boolean; facing: Dir; cooldown: number }
  type GameStatus = 'playing' | 'won' | 'lost';
  interface GameState {
    tick: number; ticksLeft: number; status: GameStatus; playerCount: 1 | 2 | 3 | 4;
    boxes: BoxState[]; players: PlayerState[];      // players[i].id === i
  }
  type GameEvent =
    | { type: 'moved'; player: number }
    | { type: 'blocked'; player: number }
    | { type: 'pushedBox'; player: number; box: number }
    | { type: 'pushedPlayer'; player: number; target: number }
    | { type: 'boxOnGoal'; box: number }
    | { type: 'won' }
    | { type: 'lost'; reason: 'time' };
  function createState(level: LevelDef, playerCount: 1 | 2 | 3 | 4, timeLimitSec: number): GameState;
  function step(level: LevelDef, state: GameState, intents: (Dir | null)[]): { state: GameState; events: GameEvent[] };
  function effectiveWeight(box: BoxState, playerCount: number): number;   // weight > playerCount ? 1 : weight
  function canStillWin(level: LevelDef, state: GameState): boolean;
  function isBoxOnGoal(level: LevelDef, box: BoxState): boolean;
  ```
- `createState` lève une erreur si `playerCount > level.starts.length`. `ticksLeft = timeLimitSec * 1000 / TICK_MS`. `step` ne modifie jamais son argument (retourne un nouvel état). Si `status !== 'playing'`, `step` retourne l'état inchangé et aucun événement.

**Algorithme de `step`** (les tests ne le déterminent pas entièrement, il est imposé) :
1. `tick += 1` ; pour chaque joueur, `cooldown = max(0, cooldown - 1)`.
2. **Acteurs** : joueurs vivants avec `cooldown === 0` et `intents[id] !== null`. Mettre à jour `facing` de chaque acteur.
3. **Chaînes** : regrouper les acteurs de même direction placés sur des cases consécutives le long de cette direction. La **tête** est le plus avancé. Une chaîne de longueur 1 est un acteur seul.
4. Pour chaque chaîne, regarder la case `T` devant la tête :
   - mur → échec ;
   - caisse `B` : succès si `longueur de la chaîne ≥ effectiveWeight(B)` **et** la case derrière `B` n'est ni un mur, ni une caisse, ni un joueur. Alors `B` avance et toute la chaîne avance ;
   - joueur `Q` (donc pas dans la chaîne) : si `Q` est un acteur (il bouge lui-même ce tick) → échec. Sinon, succès si la case derrière `Q` n'est ni un mur, ni une caisse, ni un joueur. Alors `Q` avance d'une case et la chaîne avance ;
   - vide → la chaîne avance.
5. **Conflits** : rassembler toutes les destinations des chaînes réussies (joueurs et caisses déplacés). Si deux mouvements visent la même case, les chaînes concernées échouent. Répéter jusqu'à stabilité : une chaîne échoue aussi si sa destination est occupée par un élément qui ne bouge plus.
6. Appliquer les mouvements réussis ; chaque joueur déplacé (y compris poussé) prend `cooldown = MOVE_COOLDOWN_TICKS`. Événements : `moved` pour chaque acteur déplacé, `blocked` pour chaque acteur en échec, `pushedBox` / `pushedPlayer` pour la tête, `boxOnGoal` pour chaque caisse qui *arrive* sur un objectif.
7. Si toutes les caisses sont sur un objectif → `status = 'won'`, événement `won`. Sinon `ticksLeft -= 1` ; à 0 → `status = 'lost'`, événement `lost`. (La victoire est prioritaire au même tick.)

`canStillWin` : faux si le nombre de joueurs vivants est inférieur au plus grand `effectiveWeight(box, playerCount)` parmi les caisses qui ne sont pas sur un objectif ; vrai sinon.

- [ ] **Step 1 : Écrire les tests** (helper `lvl(grid: string)` qui ajoute l'en-tête `name: t / world: classique / ---`). Tous en solo sauf mention :
  - `moves one cell then waits for cooldown` : grille `#######\n#@   $.#\n#######` ; `step` avec `['right']` → `x === 2`, événement `moved` ; 2ᵉ `step` avec `['right']` → `x === 2` ; 3ᵉ → `x === 3`.
  - `wall blocks and turns player` : `blocked`, `facing === 'left'`, position inchangée, `cooldown === 0`.
  - `pushes a box` / `box against wall does not move` / `box against box does not move`.
  - `winning` : dernière caisse posée → `status === 'won'`, événements contiennent `boxOnGoal` puis `won` ; un `step` suivant renvoie le même état.
  - `timer` : `createState(l,1,1)` → `ticksLeft === 10` ; 10 `step` sans intention → `status === 'lost'` ; un niveau gagné au tick où `ticksLeft` atteindrait 0 → `'won'`.
  - `does not mutate input` : comparer l'état d'entrée cloné avant/après.
  - 2 joueurs, `chain moves together` : `@2` alignés, les deux `right` → les deux avancent.
  - `pushes idle teammate` : J1 `right`, J2 immobile devant → les deux avancent, événement `pushedPlayer`.
  - `cannot push teammate into wall`, `cannot push teammate into box`, `cannot push two things` (J1 → J2 immobile → caisse) → rien ne bouge.
  - `teammate moving another way blocks` : J1 `right` vers J2 qui va `up` → J1 bloqué, J2 monte.
  - `same target cell cancels both` : J1 `right`, J2 `left` vers la même case vide → aucun ne bouge.
  - `facing swap cancels` : J1 et J2 adjacents, face à face, l'un `right` l'autre `left` → aucun ne bouge.
  - `heavy box needs two aligned players` (2 joueurs, caisse `A`) : J1 seul pousse → bloqué ; J1 et J2 alignés derrière, tous deux `right` → la caisse et les deux joueurs avancent.
  - `heavy box acts normal when not enough players` : caisse `B` (poids 3) à 2 joueurs → J1 seul la pousse ; caisse `A` en solo → poussée seule.
  - `canStillWin` : 2 joueurs, caisse `A` hors objectif, J2 `alive=false` → `false` ; même chose avec la caisse sur un objectif → `true`.
- [ ] **Step 2 : `npm test`** → FAIL.
- [ ] **Step 3 : Implémenter `rules.ts`** selon l'algorithme ci-dessus.
- [ ] **Step 4 : `npm test`** → PASS ; `npm run typecheck` → OK.
- [ ] **Step 5 : Commit** — `feat(core): movement rules, coop pushing, heavy boxes, timer`.

### Task 4 : Conversion des niveaux et des images

**Files:**
- Create: `tools/legacy/convert_levels.py`, `tools/legacy/build_assets.py`, `levels/main/001.txt` … `140.txt`, `levels/manifest.json`, `packages/core/test/levelsFiles.test.ts`, `packages/client/public/assets/**`

**Interfaces:**
- Consumes : `parseLevel` (Task 2), `createState` (Task 3).
- Produces : `levels/manifest.json` au format `{ "main": string[]; "coop": string[] }` (chemins relatifs à `levels/`, dans l'ordre de jeu) ; images dans `packages/client/public/assets/` (arborescence ci-dessous, utilisée par `themes.ts` en Task 5).

- [ ] **Step 1 : Écrire `levelsFiles.test.ts`** : lit `levels/manifest.json` via `fs` ; vérifie `main.length === 140` ; chaque fichier se parse sans erreur ; `starts.length === 4` ; le niveau `i` (0-based) a le monde `WORLDS[Math.floor(i / 20)]` ; `time` absent ; `createState(l, 4, 180)` ne lève pas d'erreur ; aucun départ 2–4 n'est sur un objectif ni sur une caisse.
- [ ] **Step 2 : `npm test`** → FAIL (pas de manifest).
- [ ] **Step 3 : Écrire `convert_levels.py`** (`python -I tools/legacy/convert_levels.py <chemin de sokoban-complet>`) : importe `SokobanXSBLevels` depuis le dossier passé en argument (`sys.path.insert`), écrit `levels/main/NNN.txt` avec `name: Niveau N` et le monde selon les plages, puis `levels/manifest.json` avec `"coop": []`. **Départs 2–4** : parcours en largeur depuis `@` sur les cases de sol accessibles ; on prend les 3 premières cases trouvées qui ne sont ni objectif, ni caisse, ni dans un coin (deux murs adjacents orthogonaux), et on les marque `2`, `3`, `4`. *(Choix provisoire : la phase 4 revoit ces départs avec le solveur.)*
  **Bug connu de l'original** : le niveau 4 (et son miroir 105) contient 29 caisses pour 27 objectifs, il est donc impossible à gagner. Le script retire dans ces deux niveaux les 2 caisses hors objectif les plus éloignées de `@` (distance du parcours en largeur ; à égalité, la première dans l'ordre de lecture) et l'affiche dans sa sortie. Tout autre écart entre caisses et objectifs fait échouer le script.
- [ ] **Step 4 : Lancer le script** avec `C:\Users\976gh\Downloads\sokoban-complet`, puis `npm test` → PASS. Le niveau 4 corrigé est à rejouer à la main en Task 5, étape 6.
- [ ] **Step 5 : Écrire et lancer `build_assets.py`** (`python -I tools/legacy/build_assets.py <sokoban-complet>`) : pour chaque monde (`classic` → `classique`, les autres gardent leur nom), copie vers `public/assets/themes/<monde>/` : `floor_a..d.png` et les 9 `wall_*.png` redimensionnés en **128×128** ; `border_*.png` et `corner_*.png` redimensionnés pour que le plus grand côté fasse au plus **512 px** ; `floor_large.png` (espace) au plus 1024 px. `box.png`, `boxOnTarget.png`, `goal.png`, `player{Up,Down,Left,Right}.png` → `public/assets/sprites/` en 128×128. `background.png` → `public/assets/background.webp` (largeur 1920, qualité 82). PNG enregistrés avec `optimize=True`. N'utiliser **ni** `goalmario2.png` **ni** `floor3.png`, `sol*.png`, `wall2/3.png`. Vérifier : le dossier `public/assets` fait moins de 8 Mo.
- [ ] **Step 6 : Commit** — `feat: convert legacy levels and assets`.

### Task 5 : Client Phaser — jouer un niveau en solo

**Files:**
- Create: `packages/client/package.json`, `index.html`, `vite.config.ts`, `tsconfig.json`, `src/main.ts`, `src/levels.ts`, `src/themes.ts`, `src/layout.ts`, `src/input.ts`, `src/session/Session.ts`, `src/session/LocalSession.ts`, `src/render/BoardView.ts`, `src/ui/Hud.ts`, `src/scenes/BootScene.ts`, `src/scenes/GameScene.ts`, `test/localSession.test.ts`, `test/layout.test.ts`

**Interfaces:**
- Consumes : tout `@sokoban/core` ; manifest et assets (Task 4).
- Produces :
  ```ts
  // levels.ts
  function getLevelSet(): { main: LevelDef[]; coop: LevelDef[] };   // import.meta.glob('../../../levels/**/*.txt', { query: '?raw', eager: true, import: 'default' })
  function getLevel(id: string): LevelDef;                             // id = 'main/001', 'coop/002'…
  // Session.ts
  interface Session {
    readonly level: LevelDef; readonly localPlayer: number;
    readonly state: GameState;
    setIntent(dir: Dir | null): void;
    update(deltaMs: number): void;
    onChange(cb: (state: GameState, events: GameEvent[]) => void): () => void;   // retourne un désabonnement
    restart(): void; dispose(): void;
  }
  // LocalSession.ts
  class LocalSession implements Session { constructor(level: LevelDef, timeLimitSec: number) }
  // layout.ts
  function computeBoardLayout(viewW: number, viewH: number, cols: number, rows: number, hudH: number):
    { tile: number; x: number; y: number; framePad: number };
  // themes.ts
  function themeFor(world: WorldId): { key: WorldId; name: string; floors: string[]; walls: Record<WallVariant, string>; frame: Record<FramePart, string> | null };
  function wallVariant(level: LevelDef, x: number, y: number): WallVariant;   // même logique que wall_variant_for de main.py
  ```
- `LocalSession` : accumulateur de temps ; exécute `step` toutes les `TICK_MS` ; **au plus 5 ticks par `update`** (le surplus est jeté). L'intention est « collante » : une direction posée par `setIntent` est utilisée au prochain tick où le joueur peut bouger, même si `setIntent(null)` arrive entre-temps ; ensuite elle suit la touche maintenue.
- `computeBoardLayout` : reprend `compute_tile_size` de `main.py` (`framePad = clamp(round(tile * 0.92), 58, 104)`, tuile max 132, min 20, en dessous de 20 on réduit jusqu'à 12) et centre le plateau sous la barre du haut (`hudH`).

- [ ] **Step 1 : Écrire les tests** :
  - `localSession.test.ts` : `update(250)` → 2 ticks (`state.tick === 2`) ; `update(10_000)` → `state.tick === 5` ; `setIntent('right'); setIntent(null); update(100)` → le joueur a bougé ; `restart()` remet `tick === 0` et la position de départ ; `onChange` est appelé une fois par tick, et plus du tout après désabonnement.
  - `layout.test.ts` : un niveau 8×8 dans 1280×720 → `tile ≤ 132` et le plateau + cadre tient dans la fenêtre ; un niveau 30×20 dans 375×667 → `tile ≥ 12` et tient ; **passer de 1280×720 à 720×1280 avec le même niveau** → nouveau `tile`, plateau toujours entièrement visible (Review Focus 1).
- [ ] **Step 2 : `npm test`** → FAIL.
- [ ] **Step 3 : Créer le paquet client** : dépendances `phaser@4.2.1`, `vite@8.4.0` ; `vite.config.ts` avec `base: process.env.BASE_PATH ?? '/'` et `server.fs.allow` sur la racine du dépôt (pour lire `levels/`). Implémenter `levels.ts`, `themes.ts`, `layout.ts`, `LocalSession.ts`.
- [ ] **Step 4 : `npm test`** → PASS.
- [ ] **Step 5 : Implémenter le rendu et l'entrée** : `BootScene` précharge les assets et le fond ; `GameScene` reçoit `{ session }`, construit un `BoardView` et un `Hud`, appelle `session.update(delta)` dans `update()`. `BoardView` dessine le sol (variante a–d choisie par `(x * 7 + y * 13) % 4`), les murs avec `wallVariant`, les objectifs, les caisses (`boxOnTarget` quand elle est sur un objectif), les joueurs (sprite selon `facing` ; joueurs 2–4 teintés `0x4fc3ff`, `0x7cff6b`, `0xffd15c`), et le cadre du monde avec les images `border_*` / `corner_*` autour du plateau. Les déplacements sont animés par un tween de `TICK_MS * MOVE_COOLDOWN_TICKS` ms vers la nouvelle case. `input.ts` : flèches **et** ZQSD ; sur écran tactile, une croix directionnelle en bas à droite. `Hud` : monde, niveau, chrono `m:ss` (rouge à 30 s ou moins), score. Sur `resize`, recalculer `computeBoardLayout` et repositionner sans recréer la session.
- [ ] **Step 6 : Vérifier dans le navigateur** : `npm run dev -w @sokoban/client`, ouvrir `http://localhost:5173/?niveau=main/001` (paramètre lu par `main.ts` pour lancer directement un niveau, utile aux tests de Ghassan). Jouer le niveau 1 jusqu'à la victoire ; redimensionner la fenêtre en plein niveau ; tester `?niveau=main/130` (monde Espace) ; vérifier que `?niveau=main/004` (corrigé en Task 4) peut être gagné.
- [ ] **Step 7 : Commit** — `feat(client): play a level in the browser`.

### Task 6 : Menus, progression et fins de niveau

**Files:**
- Create: `packages/client/src/save.ts`, `src/scenes/MenuScene.ts`, `src/scenes/LevelPickerScene.ts`, `src/ui/Dialog.ts`, `test/save.test.ts`
- Modify: `src/main.ts`, `src/scenes/GameScene.ts`

**Interfaces:**
- Consumes : `Session`, `LocalSession`, `getLevelSet` (Task 5).
- Produces :
  ```ts
  interface SaveData { unlockedMain: number; completed: string[]; score: number; timeLimitSec: number }
  function loadSave(storage?: Storage | null): SaveData;    // défaut { unlockedMain: 1, completed: [], score: 0, timeLimitSec: 180 }
  function writeSave(data: SaveData, storage?: Storage | null): void;
  function recordWin(data: SaveData, levelId: string, mainCount: number): SaveData;  // +10 score la 1re fois seulement ; débloque le suivant
  ```
  Clé de stockage : `sokoban-online/save/v1`. `unlockedMain` = nombre de niveaux principaux accessibles (1 = seulement le niveau 1).

- [ ] **Step 1 : Écrire `save.test.ts`** : défauts sans stockage (`null`) ; un faux `Storage` dont `getItem` lève → défauts, pas d'exception ; JSON invalide → défauts ; `timeLimitSec` hors bornes (10 ou 9999) → ramené à 30 ou 600 ; `writeSave` avec un `setItem` qui lève → pas d'exception ; `recordWin` sur `main/001` → `unlockedMain === 2`, `score === 10` ; une 2ᵉ victoire sur le même niveau → score inchangé ; victoire sur `main/140` → `unlockedMain` reste 140.
- [ ] **Step 2 : `npm test`** → FAIL. **Step 3 : Implémenter `save.ts`.** **Step 4 : `npm test`** → PASS.
- [ ] **Step 5 : Implémenter les écrans** :
  - `MenuScene` : titre « Sokoban Arcade », boutons **Solo**, **Créer une salle**, **Rejoindre** (les deux derniers mènent à `LobbyScene` en Task 10 ; d'ici là, désactivés avec « Bientôt »), réglage du chrono (curseur de 30 s à 10 min par pas de 30 s, sauvegardé).
  - `LevelPickerScene` : les 7 mondes en onglets, 20 niveaux par monde ; niveaux verrouillés grisés avec un cadenas ; niveaux terminés cochés.
  - `GameScene` : **Échap** ou bouton pause → `Dialog` « Pause » (Reprendre / Recommencer / Quitter) ; le chrono s'arrête pendant la pause. Victoire → `Dialog` « Victoire ! » (Niveau suivant / Menu) et `recordWin` ; défaite → « Temps écoulé » (Recommencer / Menu). **F11** → plein écran (`scale.toggleFullscreen`).
- [ ] **Step 6 : Vérifier dans le navigateur** : gagner le niveau 1 → le 2 se débloque et le score passe à 10 ; recharger la page → la progression est conservée ; ouvrir une fenêtre de navigation privée → le jeu se lance.
- [ ] **Step 7 : Commit** — `feat(client): menus, level picker, save, pause and end dialogs`.

### Task 7 : Mise en ligne du mode solo

**Files:**
- Create: `.github/workflows/pages.yml`, `README.md`

**Interfaces:** aucune nouvelle.

- [ ] **Step 1 : Demander l'accord de Ghassan** avant de créer le dépôt public `ghassan-james/sokoban-online` (`gh repo create ghassan-james/sokoban-online --public --source . --push`).
- [ ] **Step 2 : Écrire `pages.yml`** : sur push vers `main`, `actions/setup-node` (Node 26), `npm ci`, `npm test`, `npm run build -w @sokoban/client` avec `BASE_PATH=/sokoban-online/`, puis `actions/upload-pages-artifact` + `actions/deploy-pages`. Activer GitHub Pages en mode « GitHub Actions » (`gh api -X POST repos/ghassan-james/sokoban-online/pages -f build_type=workflow`).
- [ ] **Step 3 : README** : description, lien vers le jeu, commandes `npm install`, `npm run dev -w @sokoban/client`, `npm test`.
- [ ] **Step 4 : Push et vérifier** : l'action passe au vert ; `https://ghassan-james.github.io/sokoban-online/` charge le menu et le niveau 1 se joue, y compris sur téléphone.
- [ ] **Step 5 : Commit** — `ci: deploy client to GitHub Pages` (avant le push de l'étape 4).

---

# Partie B — Coop 2 à 4 joueurs

### Task 8 : Niveaux de démo coop

**Files:**
- Create: `levels/coop/001.txt`, `002.txt`, `003.txt`
- Modify: `levels/manifest.json`, `packages/core/test/levelsFiles.test.ts`

**Interfaces:**
- Consumes : format (Task 2), règles (Task 3).
- Produces : `manifest.coop` = `["coop/001.txt", "coop/002.txt", "coop/003.txt"]`.

- [ ] **Step 1 : Ajouter au test** : `coop.length === 3`, chaque niveau a 4 départs, contient au moins une caisse lourde, et un test de jouabilité par niveau : une suite d'intentions écrite à la main (dans le test) qui, rejouée avec `step` à **2 joueurs**, mène à `status === 'won'`. Même chose **en solo** (la caisse lourde redevient normale).
- [ ] **Step 2 : `npm test`** → FAIL. **Step 3 : Concevoir les 3 niveaux** (monde `classique`, ~8×8) : 001 = une caisse `A` à pousser à deux ; 002 = deux caisses normales + une `A`, il faut se séparer ; 003 = une caisse `B`, prévue pour 3 joueurs (à 2 elle redevient normale). **Step 4 : `npm test`** → PASS.
- [ ] **Step 5 : Commit** — `feat(levels): coop demo levels`.

### Task 9 : Serveur Colyseus — salle coop

**Files:**
- Create: `packages/server/package.json`, `tsconfig.json`, `src/index.ts`, `src/levels.ts`, `src/roomCode.ts`, `src/CoopRoom.ts`, `test/coopRoom.test.ts`, `packages/core/src/protocol.ts`
- Modify: `packages/core/src/index.ts`

**Interfaces:**
- Consumes : `@sokoban/core` ; `levels/manifest.json` et fichiers via `fs`.
- Produces (protocole utilisé par Task 10 ; les types `CreateOptions`, `JoinOptions`, les charges utiles des messages et `ROOM_CODE_ALPHABET` vivent dans `packages/core/src/protocol.ts` pour être partagés client/serveur ; `generateRoomCode` reste dans le serveur) :
  ```ts
  // options de création : client.create('coop', CreateOptions) ; rejoindre : client.joinById(code, JoinOptions)
  interface CreateOptions { size: 2 | 3 | 4; name: string; unlockedMain: number }
  interface JoinOptions { name: string }
  // client → serveur
  'chooseLevel' { levelId: string }      // hôte seulement ; main/NNN avec NNN ≤ unlockedMain, ou coop/*
  'start' {}                             // hôte seulement ; au moins 2 joueurs présents
  'intent' { dir: Dir | null }
  'restartVote' {}
  // serveur → client
  'lobby' { code: string; size: number; hostIndex: number; players: { index: number; name: string; connected: boolean }[]; levelId: string }
  'level' { levelId: string; playerCount: number; yourIndex: number }
  'state' { state: GameState; events: GameEvent[] }        // à chaque tick
  'votes' { count: number; needed: number }
  'notEnoughPlayers' {}                                     // puis redémarrage 3 s plus tard
  'error' { message: string }                               // en français
  function generateRoomCode(random: () => number): string;  // 5 caractères de ROOM_CODE_ALPHABET
  ```
- Comportement : `maxClients = size` ; `this.roomId = generateRoomCode(Math.random)` dans `onCreate` (regénérer si déjà pris). Index des joueurs = premier emplacement libre (0 à 3), le créateur est l'hôte (index 0). La salle est verrouillée (`lock()`) pendant une partie ; rejoindre une salle pleine, verrouillée ou inexistante → erreur côté client. Pendant une partie : `setSimulationInterval(tick, TICK_MS)` ; chaque tick applique `step` avec la dernière intention de chaque joueur (intention collante comme en solo) et diffuse `'state'`. Si `!canStillWin` → `'notEnoughPlayers'`, puis 3 s plus tard redémarrage du niveau avec tous les joueurs connectés. Déconnexion en partie : `alive = false` pour ce joueur ; `allowReconnection(client, 60)` ; s'il revient, il reprend sa place au prochain redémarrage. L'hôte part → le joueur connecté de plus petit index devient hôte. Vote de redémarrage : redémarre quand plus de la moitié des joueurs connectés ont voté. Après une victoire ou une défaite, retour à l'état « salle » (`'lobby'`, `unlock()`).

- [ ] **Step 1 : Écrire `coopRoom.test.ts`** avec `@colyseus/testing` :
  - `generateRoomCode` avec un `random` fixe → 5 caractères, tous dans l'alphabet.
  - créer une salle `size: 2` → `room.roomId` correspond à `/^[A-HJKMNP-Z2-9]{5}$/`, le créateur reçoit `'lobby'` avec `hostIndex: 0`.
  - un 2ᵉ joueur rejoint → `'lobby'` avec 2 joueurs ; un 3ᵉ → la connexion échoue (salle pleine).
  - un non-hôte envoie `'start'` → `'error'`, rien ne démarre ; l'hôte choisit `main/005` avec `unlockedMain: 3` → `'error'`.
  - l'hôte lance `coop/001` → les deux reçoivent `'level'` (`yourIndex` 0 et 1), puis des `'state'` dont `tick` augmente ; rejoindre pendant la partie → échec.
  - J2 se déconnecte pendant `coop/001` → l'état suivant a `players[1].alive === false`, puis `'notEnoughPlayers'`.
  - les deux votent `'restartVote'` → l'état repart à `tick` 1.
- [ ] **Step 2 : `npm test`** → FAIL.
- [ ] **Step 3 : Créer le paquet serveur** : `@colyseus/core@0.18.30`, `@colyseus/ws-transport@0.18.5`, `@colyseus/tools@0.18.12`, `express@5` (pair requis), devDependencies `@colyseus/testing@0.18.6`, `@colyseus/sdk@0.18.10`, `tsx@4.23.15`. `src/index.ts` démarre sur `process.env.PORT ?? 2567`. Vérifier les signatures exactes dans la documentation Colyseus 0.18 avant d'écrire la salle.
- [ ] **Step 4 : Implémenter `roomCode.ts`, `levels.ts`, `CoopRoom.ts`.**
- [ ] **Step 5 : `npm test`** → PASS ; `npm run dev -w @sokoban/server` démarre sans erreur.
- [ ] **Step 6 : Commit** — `feat(server): coop room with codes, ticks, reconnection and restart vote`.

### Task 10 : Client — salle d'attente et partie coop

**Files:**
- Create: `packages/client/src/session/RemoteSession.ts`, `src/scenes/LobbyScene.ts`, `src/ui/DomForm.ts`, `src/net.ts`, `test/remoteSession.test.ts`
- Modify: `src/scenes/MenuScene.ts`, `src/scenes/GameScene.ts`, `src/render/BoardView.ts`, `src/main.ts`, `package.json`

**Interfaces:**
- Consumes : protocole de Task 9 ; `Session` (Task 5) ; `loadSave` (Task 6).
- Produces :
  ```ts
  // net.ts
  const SERVER_URL: string;   // import.meta.env.VITE_SERVER_URL ?? 'ws://localhost:2567'
  function createRoom(opts: CreateOptions): Promise<Room>;
  function joinRoom(code: string, name: string): Promise<Room>;   // rejette avec un message français : « Salle introuvable », « Salle pleine », « Partie déjà en cours »
  // RemoteSession.ts
  class RemoteSession implements Session { constructor(room: Room, level: LevelDef, localPlayer: number) }
  ```
- `RemoteSession` : `update()` ne fait que l'interpolation (aucun `step` local) ; `setIntent` envoie `'intent'` seulement quand la direction change ; `restart()` envoie `'restartVote'` ; l'état vient des messages `'state'`.

- [ ] **Step 1 : Écrire `remoteSession.test.ts`** avec un faux `Room` (objet avec `send` espionné et `onMessage` qui enregistre les callbacks) : un message `'state'` met à jour `session.state` et appelle `onChange` ; `setIntent('up')` deux fois → un seul `send('intent', { dir: 'up' })` ; `setIntent(null)` → `send('intent', { dir: null })` ; `restart()` → `send('restartVote', {})`.
- [ ] **Step 2 : `npm test`** → FAIL. **Step 3 : Implémenter `net.ts`** (dépendance `@colyseus/sdk@0.18.10`) **et `RemoteSession.ts`**. **Step 4 : `npm test`** → PASS.
- [ ] **Step 5 : Implémenter les écrans** :
  - `MenuScene` : **Créer une salle** → formulaire HTML (`DomForm`) avec pseudo (mémorisé dans `localStorage`, sous try/catch) et 2/3/4 joueurs ; **Rejoindre** → pseudo + code. Une URL `?salle=CODE` ouvre directement le formulaire « Rejoindre » prérempli.
  - `LobbyScene` : code en grand, bouton « Copier le lien » (`<origine><base>?salle=CODE`), liste des joueurs avec leur couleur, choix du niveau pour l'hôte (niveaux principaux débloqués + niveaux coop), bouton **Lancer** (hôte, au moins 2 joueurs). Les erreurs du serveur et de `joinRoom` s'affichent en français et ramènent au menu.
  - `GameScene` avec `RemoteSession` : pseudo au-dessus de chaque joueur ; joueur mort/déconnecté en transparence 0.35 ; `'votes'` → « Recommencer : 1/2 » ; `'notEnoughPlayers'` → bandeau « Pas assez de joueurs — on recommence » ; victoire → `recordWin` (si le niveau est `main/*`) et retour à la salle.
- [ ] **Step 6 : Vérifier à la main** : serveur et client lancés ; deux onglets ; créer une salle à 2 dans l'un, rejoindre via le lien dans l'autre, jouer `coop/001` jusqu'à la victoire ; fermer un onglet en pleine partie → l'autre voit le bandeau puis le redémarrage ; tester un code faux.
- [ ] **Step 7 : Commit** — `feat(client): coop lobby and online play`.

### Task 11 : Mise en ligne du serveur coop

**Files:**
- Create: `render.yaml`
- Modify: `.github/workflows/pages.yml`, `README.md`

- [ ] **Step 1 : Demander à Ghassan** de créer un compte Render (gratuit) et de connecter le dépôt ; c'est lui qui s'inscrit et accepte les conditions. Prévenir que l'offre gratuite met le serveur en veille : la première connexion peut prendre 30 à 60 s.
- [ ] **Step 2 : `render.yaml`** : service web Node, `buildCommand: npm ci`, `startCommand: npm run start -w @sokoban/server` (script `start` = `tsx src/index.ts`), plan gratuit.
- [ ] **Step 3 : Dans `pages.yml`**, passer `VITE_SERVER_URL=wss://<service>.onrender.com` au build du client (valeur en variable de dépôt `SERVER_URL`).
- [ ] **Step 4 : Vérifier** : depuis le site GitHub Pages, deux appareils différents (PC + téléphone) jouent ensemble à `coop/001`. Le client affiche « Connexion au serveur… » pendant le réveil.
- [ ] **Step 5 : Commit** — `ci: deploy coop server`.
