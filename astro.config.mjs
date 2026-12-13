import { defineConfig } from 'astro/config';
import preact from '@astrojs/preact';

// TODO: no channel domain is registered yet. Replace this placeholder
// with the real origin before the site is deployed.
export default defineConfig({
  site: 'https://example.invalid',
  integrations: [preact()],
  compressHTML: true,
  build: {
    // The stylesheet is small. Inline it so the first paint is not waiting on a CSS request.
    inlineStylesheets: 'always',
  },
});
