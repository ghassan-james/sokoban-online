# Ressenti, avatars et nouveau design — document de conception

Date : 2026-11-29 · Auteur : Ghassan James (avec Claude)

Ghassan a choisi l'**option A, la « grille fluide »**, ainsi que des **personnages personnalisables**. Il a demandé que la direction artistique soit tranchée sans maquettes : les choix de style marqués *(Choix de Claude)* sont donc des propositions à corriger en jouant.

## 1. Intention

- Les déplacements doivent être agréables : fluides, sans saccades, sans espace vide entre le personnage et ce qu'il touche, dans l'esprit douillet de Pokémon, Animal Crossing ou Tomodachi Life. On ne reprend ni leurs personnages, ni leurs images, ni leur style exact.
- Le coop doit réagir instantanément pour chaque joueur, même avec 100 à 150 ms de latence.
- Chaque joueur doit pouvoir créer son propre personnage.
- Tout le jeu doit être beaucoup plus beau, de façon cohérente.

**Anti-objectifs :**
- des énigmes qui cessent d'être de vrais Sokoban ;
- un niveau qui devient faisable ou infaisable à cause du nouveau déplacement ;
- des joueurs qui ne voient pas la même chose une fois la correction faite ;
- des éléments graphiques copiés.

## 2. Découpage (trois plans successifs)

1. **Mouvements et latence** : moteur, serveur, client et rendu des déplacements.
2. **Avatars personnalisables** : éditeur, sauvegarde, transmission en coop et rendu.
3. **Refonte visuelle** : décors des 7 mondes, caisses, interface, effets et sons.

Chaque partie est livrée et mise en ligne séparément.

## 3. Partie 1 — Mouvements et latence

### 3.1 Règles (`packages/core`)

- `Dir` passe à 8 valeurs : `up`, `down`, `left`, `right`, `upLeft`, `upRight`, `downLeft` et `downRight`.
- **Diagonale** :
  - c'est une marche uniquement, elle ne pousse jamais ;
  - elle est permise seulement si la case visée **et** les deux cases orthogonales voisines sont libres (ni mur, ni caisse, ni joueur vivant) ;
  - un acteur en diagonale ne fait jamais partie d'une chaîne ;
  - si la case est occupée ou qu'un coin est coupé, l'acteur est bloqué (événement `blocked`).
  - Les cases atteignables sont donc exactement les mêmes qu'en orthogonal : **les énigmes ne changent pas**.
- **Poussée** : inchangée (orthogonale, chaînes, caisses lourdes, conflits).
- **Temps** : `TICK_MS` passe de 100 à **50** (20 calculs par seconde). Le délai entre deux pas dépend du type de mouvement *(Choix de Claude, à ajuster)* :
  - marche orthogonale : `WALK_TICKS = 3`, soit environ 6,7 cases par seconde ;
  - marche diagonale : `DIAGONAL_TICKS = 4`, pour une vitesse apparente proche ;
  - poussée (caisse ou coéquipier) : `PUSH_TICKS = 4`, plus lente, pour sentir le poids. Elle s'applique à toute la chaîne et au joueur poussé.
  - `MOVE_COOLDOWN_TICKS` disparaît au profit de ces trois constantes.
- La logique d'intention collante est conservée : une direction reçue sert au prochain tick où le joueur peut bouger.
- `PlayerState` gagne `lastMove: 'walk' | 'diagonal' | 'push' | null`, que le rendu utilise.

### 3.2 Protocole et serveur

- Le serveur calcule 20 fois par seconde. Le chrono reste en secondes ; seule la conversion en ticks change.
- `IntentMessage` devient `{ dir: Dir | null; seq: number }`. Le client numérote ses intentions, de 1 en montant.
- `StateMessage` gagne `acks: number[]` : pour chaque joueur, le `seq` de la dernière intention que le serveur a prise en compte.
- Toutes les intentions reçues continuent d'être validées.

### 3.3 Client — prédiction et lissage

- **Prédiction locale** (`RemoteSession`) :
  - le client garde le dernier état reçu du serveur et l'historique de ses intentions non confirmées ;
  - l'état affiché est l'état serveur, avancé du nombre de ticks estimé depuis son envoi, en rejouant ces intentions avec `core.step` ;
  - pendant cette avance, les autres joueurs gardent leur dernière intention connue ;
  - à chaque nouvel état serveur, la prédiction repart de lui.
- **Recalage** : quand la position prédite du joueur local diffère de la nouvelle prédiction, le sprite glisse vers la bonne case en 150 ms au plus, sans téléportation.
- **Autres joueurs** : affichés avec un tampon d'interpolation d'environ 100 ms, pour éviter les saccades.
- La prédiction est une fonction pure (état serveur, intentions locales, ticks d'avance → état affiché), testée sans Phaser.
- Le solo n'a rien à prédire : `LocalSession` reste direct.

### 3.4 Rendu

- **Glisse continue** : le sprite se déplace en ligne droite et à vitesse constante entre deux cases. La durée correspond au délai du mouvement (ticks × `TICK_MS`). Si un nouveau pas suit immédiatement, il enchaîne sans pause ; à l'arrêt, une courte décélération finit le pas.
- **Plus d'espace vide** :
  - les caisses remplissent leur case, avec 2 px de marge pour le contour ;
  - le personnage fait toute la largeur de la case et dépasse vers le haut d'environ 25 %, pour un effet de trois quarts ;
  - l'ordre d'affichage suit la position verticale (un objet plus bas passe devant).
- **Animation de marche** : en attendant les avatars (partie 2), le personnage actuel balance légèrement et rebondit à chaque pas (étirement et écrasement). Sa pose « pousse » le penche vers la caisse.
- **Effets** :
  - petite poussière quand une caisse glisse ;
  - rebond et éclat doux quand une caisse arrive sur un objectif ;
  - léger tremblement du personnage quand il bute contre un mur ou une caisse bloquée.
- **Entrées** :
  - au clavier, deux flèches ou deux touches ZQSD ensemble donnent une diagonale ;
  - sur tactile, la croix gagne 4 boutons diagonaux, ou un joystick à 8 directions.

## 4. Partie 2 — Avatars personnalisables

- `AvatarConfig` :
  - `skin` : 6 tons ;
  - `hair` : 6 coiffures ;
  - `hairColor` : 8 couleurs ;
  - `outfit` : 6 tenues ;
  - `outfitColor` : 8 couleurs ;
  - `accessory` : aucun, lunettes, chapeau, nœud ou casque audio.
  - Tous ces champs sont des indices bornés, validés côté serveur.
- **Rendu** :
  - le personnage est un **SVG composé par le code** (corps, tête, cheveux, tenue, accessoire), dans un style *(Choix de Claude)* « chibi » rond, pastel, avec des contours foncés doux ;
  - il est dessiné de face, de dos, de gauche et de droite, avec 4 images de marche et une pose « pousse » par direction ;
  - le SVG est converti en texture Phaser une fois par configuration.
- **Éditeur** :
  - un écran « Mon personnage » est accessible depuis le menu ;
  - l'aperçu tourne et marche ;
  - il y a un bouton « Au hasard » ;
  - l'avatar est sauvegardé dans le navigateur (clé `sokoban-online/avatar/v1`, sous `try/catch`).
- **Coop** : l'avatar part dans `CreateOptions` et `JoinOptions`, puis revient aux autres dans `lobby` et `level`.

## 5. Partie 3 — Refonte visuelle

- **Décors des 7 mondes** : sols, murs, objectifs et cadres sont redessinés en vectoriel par le code. Le style est doux et pastel, avec des textures légères, des murs en volume avec un dessus plus clair, et de petits détails (herbe, pierres, cristaux) selon le monde.
- **Caisses** : en bois arrondi ; les caisses lourdes sont cerclées de métal avec un chiffre ; une caisse sur un objectif s'éclaire.
- **Interface** : nouveaux menus, boutons arrondis et barre du haut, dans une palette cohérente. La lisibilité est vérifiée sur téléphone.
- **Sons** : pas, poussée, caisse placée, blocage, victoire et clics. Ils sont synthétisés par WebAudio, sans fichiers à licence. Un réglage de volume s'ajoute dans le menu.
- **Performance** : seul le monde en cours est chargé.

## 6. Contraintes

- Toutes celles du premier document de conception restent valables : français, `core` pur, versions exactes, solo sans serveur.
- `npm test` et `npm run typecheck` doivent passer, et le build GitHub Pages doit fonctionner.
- Les niveaux existants restent jouables et le solveur futur reste possible : la diagonale ne change pas l'atteignabilité.

## 7. Laissé au constructeur

- Les valeurs exactes de lissage, l'estimation des ticks d'avance et la taille du tampon d'interpolation.
- La forme exacte des effets.
- La structure interne des fichiers SVG et la palette précise de chaque monde.

## 8. Ajouts demandés par Ghassan le 29/11 (soir)

Ghassan a demandé de faire directement, sans maquettes. Les choix marqués *(Choix de Claude)* sont à corriger en jouant.

### 8.1 Tourner avant de pousser (`packages/core`)
- Si l'intention orthogonale d'un joueur le ferait **pousser** (caisse ou coéquipier devant lui) alors qu'il **ne regarde pas** déjà dans cette direction, il se contente de **se tourner** : `facing = dir`, `cooldown = TURN_TICKS`, événement `{ type: 'turned'; player }`, aucune case ne bouge.
- `TURN_TICKS = 3` (150 ms) *(Choix de Claude)*. Une touche maintenue pousse donc au pas suivant ; un simple appui bref ne fait que tourner.
- La marche vers une case libre et le blocage contre un mur ne changent pas. Un joueur qui se tourne ne participe pas à une chaîne à ce tick.
- Les énigmes ne changent pas : on perd seulement un court délai.

### 8.2 Contact réel entre joueurs et animations
- Les sprites remplissent leur case (section 3.4) : deux joueurs voisins se touchent visuellement.
- Au repos : respiration légère (étirement de 2 à 3 %), clignement des yeux de temps en temps, et après 4 s sans bouger une petite animation d'attente *(Choix de Claude)*.
- Pose « tourne » : petit pivot de 80 ms quand l'événement `turned` arrive.

### 8.3 Manette
- API Gamepad du navigateur, sans dépendance. Croix et stick gauche (zone morte 0,35, 8 secteurs) déplacent le joueur. Start/Options : pause. A : valider dans les fenêtres de fin et de pause. B : retour.
- Un petit message « Manette connectée » s'affiche au branchement.

### 8.4 Choix du temps en coop
- À la création d'une salle, l'hôte choisit le temps : 3 min, 5 min, **10 min (par défaut)**, 20 min ou « Sans limite ».
- `CreateOptions.timeLimitSec: number | null` ; le serveur n'accepte que ces valeurs (sinon 600). Le choix de l'hôte remplace le temps du niveau. « Sans limite » : pas de chrono, jamais de défaite au temps.
- Le temps choisi s'affiche dans le salon.

### 8.5 Personnages au choix
- La partie 2 (section 4) est réalisée, avec en plus **8 personnages tout faits** à choisir d'un clic dans l'écran « Mon personnage », que l'on peut ensuite modifier *(Choix de Claude)*.

### 8.6 Pouvoirs
- Les pouvoirs, objets, pièges et fantômes forment l'étape 3 du premier document de conception. Ils ne sont **pas encore faits** : aucun niveau n'en contient pour l'instant. Ils viendront après ces ajouts.
