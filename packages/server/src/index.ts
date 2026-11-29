// Point d'entrée du serveur multijoueur.

import { createGameServer } from './app';
import { getLevels } from './levels';

const port = Number(process.env.PORT ?? 2567);

getLevels(); // échoue tout de suite si levels/ est introuvable ou invalide
const server = createGameServer();
await server.listen(port);
console.log(`Serveur Sokoban Online à l'écoute sur le port ${port}`);
