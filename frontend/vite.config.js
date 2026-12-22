import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// FastAPI 在同源的 /static 下托管构建产物，API 仍走同源的 /api。
export default defineConfig({
  plugins: [vue()],
  base: '/static/',
  build: { outDir: 'dist', emptyOutDir: true, assetsDir: 'assets' },
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:8000', changeOrigin: true } }
  }
});
