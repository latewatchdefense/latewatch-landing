import { defineConfig } from 'astro/config';
import { handleIntelRequest } from './src/lib/intel-feed.js';
import { handleCheckRequest } from './src/lib/domain-check.js';
import { handleContactRequest } from './src/lib/contact.js';

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function intelApiPlugin() {
  async function serveApi(req, res, next) {
    const path = req.url?.split('?')[0] ?? '';
    if (path !== '/api/intel.json' && path !== '/api/check' && path !== '/api/contact') {
      next();
      return;
    }

    try {
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (typeof value === 'string') headers.set(key, value);
        else if (Array.isArray(value)) headers.set(key, value.join(', '));
      }

      const method = req.method ?? 'GET';
      const init = { method, headers };
      if (method !== 'GET' && method !== 'HEAD') {
        init.body = await readRequestBody(req);
      }

      const request = new Request(`http://localhost${req.url}`, init);
      const env = {
        TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
        CF_INTEL_API_TOKEN: process.env.CF_INTEL_API_TOKEN,
        CF_ACCOUNT_ID: process.env.CF_ACCOUNT_ID,
        INTEL_KV: null,
      };
      const response =
        path === '/api/check'
          ? await handleCheckRequest(request, env)
          : path === '/api/contact'
            ? await handleContactRequest(request, env)
            : await handleIntelRequest(request);
      res.statusCode = response.status;
      response.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });
      if (method === 'HEAD') {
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
      server.middlewares.use(serveApi);
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveApi);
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
