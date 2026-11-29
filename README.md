# Sokoban Online

Un Sokoban jouable directement dans le navigateur, en solo ou en coop de 2 à 4 joueurs en ligne.

**Jouer :** https://ghassan-james.github.io/sokoban-online/

- 140 niveaux répartis sur 7 mondes (Classique, Prairie, Canyon, Volcan, Glace, Ciel, Espace)
- Mode coop : crée une salle, partage le lien ou le code à 5 caractères, et poussez ensemble les caisses lourdes
- Clavier (flèches ou ZQSD) ou croix tactile sur téléphone

## Technologies

TypeScript, Phaser 4, Colyseus 0.18, Vite, Vitest. Le projet est un monorepo npm :

| Paquet | Rôle |
|---|---|
| `packages/core` | Règles du jeu pures et déterministes, protocole coop |
| `packages/client` | Jeu dans le navigateur (Phaser) |
| `packages/server` | Serveur des salles coop (Colyseus) |
| `levels/` | Niveaux au format texte (voir `levels/README.md`) |

## Lancer en local

Il faut Node.js 26.

```bash
npm install
npm test
npm run dev -w @sokoban/client    # http://localhost:5173
npm run dev -w @sokoban/server    # ws://localhost:2567 (mode coop)
```

## Auteur

Ghassan James. Cette version web est la suite de [sokoban-python](https://github.com/ghassan-james/sokoban-python).
