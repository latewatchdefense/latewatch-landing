/**
 * Bundles workers/contact-mail/index.js and src/lib/contact-delivery.js into
 * dist-contact-mail/worker.js. Does not deploy.
 */
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outfile = join(root, 'dist-contact-mail/worker.js');

mkdirSync(dirname(outfile), { recursive: true });

await esbuild.build({
  absWorkingDir: root,
  entryPoints: ['workers/contact-mail/index.js'],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  logLevel: 'info',
});

console.log('Wrote dist-contact-mail/worker.js');
