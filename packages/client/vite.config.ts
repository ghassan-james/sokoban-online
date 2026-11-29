import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// Racine du dépôt : le client lit les niveaux dans ../../levels.
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  // Phaser seul pèse ~1,2 Mo minifié : l'avertissement par défaut (500 ko) n'apporte rien.
  build: { chunkSizeWarningLimit: 2000 },
  server: {
    fs: { allow: [repoRoot] },
  },
});
