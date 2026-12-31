// Prepares the desktop app: his page, the helper, and the window.
import { build } from 'esbuild';
const common = { bundle: true, platform: 'node', target: 'node22', packages: 'external', logLevel: 'warning' };
await build({ ...common, entryPoints: ['server/index.ts'], outfile: 'dist-app/server.mjs', format: 'esm' });
await build({ ...common, entryPoints: ['desktop/main.ts'], outfile: 'dist-app/main.cjs', format: 'cjs' });
await build({ ...common, entryPoints: ['desktop/preload.ts'], outfile: 'dist-app/preload.cjs', format: 'cjs' });
