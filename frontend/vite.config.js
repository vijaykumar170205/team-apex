import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  server: {
    port: 3000,
    host: true,
    // During development, send every /api request to the backend (npm start in /backend)
    proxy: {
      '/api': 'http://localhost:4000'
    }
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        dashboard: resolve(__dirname, 'dashboard.html'),
        sensors: resolve(__dirname, 'sensors.html'),
        alerts: resolve(__dirname, 'alerts.html'),
      },
    },
  },
});
