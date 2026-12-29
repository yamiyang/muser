import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import muser from 'vite-plugin-muser';

export default defineConfig({
  base: './',
  plugins: [muser(), react()],
  // Both linked native packages expose CommonJS builds. Prebundle them for the dev server.
  optimizeDeps: { include: ['muser', 'muser-text'] },
  resolve: { dedupe: ['react', 'react-dom'] },
});
