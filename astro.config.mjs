import { defineConfig } from 'astro/config';

// TODO: no channel domain is registered yet. Replace this placeholder
// with the real origin before the site is deployed.
export default defineConfig({
  site: 'https://example.invalid',
  compressHTML: true,
  build: {
    // The stylesheet is small. Inline it so the first paint is not waiting on a CSS request.
    inlineStylesheets: 'always',
  },
});
