import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// Racine du dépôt : le client lit les niveaux dans ../../levels.
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  // Phaser seul pèse ~1,2 Mo minifié : l'avertissement par défaut (500 ko) n'apporte rien.
  build: {
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        // Phaser à part : il ne change qu'avec sa version, le navigateur le garde en cache d'une
        // mise en ligne à l'autre (seul le code du jeu, ~0,4 Mo, est retéléchargé).
        manualChunks: (id: string) => (id.includes('node_modules/phaser/') ? 'phaser' : undefined),
      },
    },
  },
  server: {
    fs: { allow: [repoRoot] },
  },
});
