import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: { assetsInlineLimit: 64 * 1024, modulePreload: { polyfill: false } },
});
