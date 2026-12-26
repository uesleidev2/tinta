import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const signalingTarget = process.env.TINTA_SERVER ?? 'http://localhost:5174';

export default defineConfig({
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
