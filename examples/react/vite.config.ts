import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import muser from 'vite-plugin-muser';

export default defineConfig({
  base: './',
  plugins: [muser(), react()],
  resolve: { dedupe: ['react', 'react-dom'] },
});
