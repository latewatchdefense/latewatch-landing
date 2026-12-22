/**
 * Bundles workers/intel-cron/index.js and src/lib/intel-feed.js into a single
 * deployable ES module at dist-cron/worker.js.
 */
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outfile = join(root, 'dist-cron/worker.js');

mkdirSync(dirname(outfile), { recursive: true });

await esbuild.build({
  absWorkingDir: root,
  entryPoints: ['workers/intel-cron/index.js'],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  logLevel: 'info',
});

console.log('Wrote dist-cron/worker.js');
