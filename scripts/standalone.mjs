// Packs the whole game into one HTML file that opens with a double click: no server, no internet.
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const out = 'play/Shattered-Teeth.html';
// next/dynamic only matters for server rendering, which a single file never does
const dynamic = {
  name: 'next-dynamic',
  setup(b) {
    b.onResolve({ filter: /^next\/dynamic$/ }, () => ({ path: 'dynamic', namespace: 'shim' }));
    b.onLoad({ filter: /.*/, namespace: 'shim' }, () => ({
      contents: `import { createElement, lazy, Suspense } from 'react';
        export default (load) => { const C = lazy(load); return (p) => createElement(Suspense, { fallback: null }, createElement(C, p)); };`,
      resolveDir: process.cwd(),
    }));
    // Every browser that runs WebGL 2 reads woff2, so the older copies are dead weight
    b.onLoad({ filter: /\.woff$/ }, () => ({ contents: '', loader: 'dataurl' }));
  },
};
const result = await build({
  entryPoints: ['src/standalone.tsx'],
  outdir: 'play',
  bundle: true,
  minify: true,
  write: false,
  format: 'iife',
  target: 'es2022',
  jsx: 'automatic',
  charset: 'utf8',
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.woff2': 'dataurl' },
  alias: { '@': path.resolve('src') },
  plugins: [dynamic],
});
const text = (ext) => result.outputFiles.find((f) => f.path.endsWith(ext)).text;
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Battle for the Shattered Teeth</title>
<meta name="claude:search" content="A playable turn-based naval battle on a 3D hex sea. A game master and up to six players sail a violet moon-elf fleet through uncharted, cloud-covered islands, fire broadsides, investigate wrecks with d20 rolls and land a transport. Low-poly islands, lava and fog in deep violet and teal. Also known as a hex tactics game, a tabletop RPG ship combat minigame.">
<meta name="description" content="A turn-based 3D hex naval battle for one DM and six players.">
<style>${text('.css').replaceAll('</style', '<\\/style')}</style>
</head>
<body>
<div id="game"></div>
<script>${text('.js').replaceAll('</script', '<\\/script')}</script>
</body>
</html>
`;
mkdirSync('play', { recursive: true });
writeFileSync(out, html);
console.log(`${out}  ${(html.length / 1e6).toFixed(1)} MB`);
