// Bundles the server, the packages it uses and `ws` into one JavaScript file for hosting.
// Run from source, Node opens and strips types from about 30 files on every start, which is slow on a
// small machine that has just woken up. `npm run server` still runs the sources directly.
import { defineConfig } from 'rolldown';

export default defineConfig({
  input: 'src/main.ts',
  platform: 'node',
  // Optional native add-ons of `ws`: it tries to load them and carries on without.
  external: ['bufferutil', 'utf-8-validate'],
  // In dist/, as deep as src/, so main.ts finds the web build and the data folder the same way.
  output: { file: 'dist/main.js', format: 'esm' },
});
