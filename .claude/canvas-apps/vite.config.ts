import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  root: '/workspace/.claude/canvas-apps/app',
  plugins: [react()],
  cacheDir: '/tmp/canvas-vite',
  resolve: { dedupe: ['react', 'react-dom'] },
  server: { host: '0.0.0.0', port: 5199, strictPort: true, fs: { allow: ['/workspace'] } },
});
