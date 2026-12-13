import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://latewatchdefense.com',
  compressHTML: true,
  build: {
    // The stylesheet is small. Inline it so the first paint is not waiting on a CSS request.
    inlineStylesheets: 'always',
  },
});
