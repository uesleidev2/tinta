import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const signalingTarget = process.env.TINTA_SERVER ?? 'http://localhost:5174';

/** Public base path, e.g. "/tinta/" on GitHub Pages (VITE_BASE). Always starts and ends with "/". */
function basePath(): string {
  const raw = (process.env.VITE_BASE ?? '/').trim();
  if (raw === '' || raw === '/' || raw === './') return raw === './' ? './' : '/';
  return `/${raw.replace(/^\/+|\/+$/g, '')}/`;
}

export default defineConfig({
  base: basePath(),
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/socket.io': { target: signalingTarget, ws: true },
      '/healthz': { target: signalingTarget },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
