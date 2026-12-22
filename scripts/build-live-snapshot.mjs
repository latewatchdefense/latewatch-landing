/**
 * Writes public/data/live-intel-snapshot.json from the same aggregator used by
 * /api/intel.json. Run at commit time so /live/ has a real fallback payload.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIntelPayload } from '../src/lib/intel-feed.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outfile = join(root, 'public/data/live-intel-snapshot.json');

const payload = await buildIntelPayload();
if (!Array.isArray(payload.kevs) || payload.kevs.length === 0) {
  throw new Error('Live intel snapshot requires real CISA KEV entries');
}

mkdirSync(dirname(outfile), { recursive: true });
writeFileSync(outfile, `${JSON.stringify(payload)}\n`);
console.log(
  `Wrote ${outfile} with ${payload.kevs.length} KEVs, ${payload.advisories.length} advisories, ${payload.news.length} headlines, ${payload.threatIntel?.length ?? 0} threat intel items, InfoCon ${payload.infocon || 'unavailable'}, Feodo C2 ${payload.botnetPulse?.activeC2 ?? 'unavailable'}, cloud ${payload.cloudStatus?.summary?.operational ?? 0}/${payload.cloudStatus?.summary?.total ?? 0} operational.`,
);
