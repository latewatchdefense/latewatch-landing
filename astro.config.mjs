import { defineConfig } from 'astro/config';
import { handleIntelRequest } from './src/lib/intel-feed.js';

function intelApiPlugin() {
  async function serveIntel(req, res, next) {
    const path = req.url?.split('?')[0] ?? '';
    if (path !== '/api/intel.json') {
      next();
      return;
    }

    try {
      const request = new Request(`http://localhost${req.url}`, {
        method: req.method ?? 'GET',
      });
      const response = await handleIntelRequest(request);
      res.statusCode = response.status;
      response.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });
      if ((req.method ?? 'GET') === 'HEAD') {
        res.end();
        return;
      }
      res.end(await response.text());
    } catch (error) {
      next(error);
    }
  }

  return {
    name: 'latewatch-intel-api',
    configureServer(server) {
      server.middlewares.use(serveIntel);
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveIntel);
    },
  };
}

export default defineConfig({
  site: 'https://latewatchdefense.com',
  compressHTML: true,
  build: {
    // The stylesheet is small. Inline it so the first paint is not waiting on a CSS request.
    inlineStylesheets: 'always',
  },
  vite: {
    plugins: [intelApiPlugin()],
  },
});
