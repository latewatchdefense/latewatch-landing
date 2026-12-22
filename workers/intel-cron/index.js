/**
 * Cron Trigger Worker: refresh the intel JSON cache in Workers KV.
 * Deploy workers/intel-cron/index.js with Wrangler, or bundle first:
 *   node scripts/build-cron-worker.mjs
 * then deploy dist-cron/worker.js.
 */
import { buildIntelPayload } from '../../src/lib/intel-feed.js';

export default {
  async scheduled(event, env, ctx) {
    const payload = await buildIntelPayload();
    payload.cachedAt = new Date().toISOString();
    await env.INTEL_KV.put('intel:latest', JSON.stringify(payload), { expirationTtl: 7200 });
  },

  async fetch() {
    return new Response(JSON.stringify({ status: 'ok', worker: 'latewatch-intel-cron' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  },
};
