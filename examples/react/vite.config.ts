import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import motmot from 'vite-plugin-motmot';

export default defineConfig({
  base: './',
  plugins: [motmot(), react()],
  // Both linked native packages expose CommonJS builds. Prebundle them for the dev server.
  optimizeDeps: { include: ['motmot', 'motmot-text'] },
  resolve: { dedupe: ['react', 'react-dom'] },
});
