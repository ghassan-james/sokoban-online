# Instructions pour les agents IA

Ce fichier s'adresse à toute IA qui travaille sur ce dépôt (Claude, Copilot, Codex, Cursor, opencode, Aider…).

1. Lis d'abord **`docs/REPRISE.md`** : état du projet, commandes, tâches restantes et décisions prises.
2. Suis les règles de **`.claude/skills/continuite/SKILL.md`** : comment choisir la tâche, les petits pas, la mise à jour de la reprise, et ce qui demande l'accord du propriétaire.
3. Réponds en **français** à Ghassan, le propriétaire. Tout le texte visible dans le jeu est en français.
4. Avant chaque commit, `npm test` et `npm run typecheck` doivent passer (il faut Node.js 26).
5. Ne pousse **jamais** sur `main` : chaque push sur `main` met le jeu en ligne. Travaille sur une branche et ouvre une pull request.
6. `packages/core` doit rester pur : pas de DOM, pas de Node, pas de `Math.random`. Les dépendances sont épinglées à une version exacte.

Structure : `packages/core` (règles et protocole), `packages/client` (Phaser 4), `packages/server` (Colyseus 0.18), `levels/` (niveaux texte), `docs/` (conception, plans, reprise).
