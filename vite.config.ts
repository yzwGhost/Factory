import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiPort = env.PORT?.trim() || '8787';
  const rawHost = env.HOST?.trim();
  const apiHost = rawHost && rawHost !== '0.0.0.0' && rawHost !== '::' ? rawHost : '127.0.0.1';
  const apiTarget = 'http://' + apiHost + ':' + apiPort;
  return {
    plugins: [react()],
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': { target: apiTarget, changeOrigin: false },
      },
    },
    build: { outDir: 'dist', sourcemap: false },
  };
});
