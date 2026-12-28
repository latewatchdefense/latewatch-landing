import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://apps.latewatchdefense.com',
  compressHTML: true,
  build: {
    inlineStylesheets: 'always',
  },
});
