import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

const buildCommit = (process.env.GITHUB_SHA || process.env.BUILD_COMMIT || '').slice(0, 7);

export default defineConfig({
  plugins: [vue()],
  base: './',
  define: {
    __WEB_BUILD_COMMIT__: JSON.stringify(buildCommit),
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: true,
      },
      '/downloads': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1000,
  },
});
