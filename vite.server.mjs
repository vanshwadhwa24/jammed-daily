import { build } from 'esbuild';
await build({ entryPoints: ['src/server/index.ts'], bundle: true, platform: 'node', format: 'cjs', outfile: 'dist/server/index.cjs', target: 'node22', logLevel: 'info' });
