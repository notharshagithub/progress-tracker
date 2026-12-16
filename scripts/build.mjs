import { build } from 'esbuild';
import { cp, mkdir, readFile, rm } from 'node:fs/promises';

const manifest = JSON.parse(await readFile('manifest.json', 'utf8'));
const target = 'chrome' + manifest.minimum_chrome_version;
await rm('dist', { recursive: true, force: true });
await mkdir('dist/icons', { recursive: true });

const common = { bundle: true, minify: true, target, legalComments: 'none' };
const entryPoints = Object.fromEntries(['background', 'popup', 'options'].map(name => [name, `src/${name}/${name}.ts`]));
const files = ['manifest.json', 'popup.html', 'options.html', ...new Set(Object.values(manifest.icons))];

await Promise.all([
  build({ ...common, entryPoints, outdir: 'dist', format: 'esm', splitting: true, chunkNames: 'chunks/[name]-[hash]' }),
  build({ ...common, entryPoints: ['src/content/content.ts'], outfile: 'dist/content.js', format: 'iife' }),
  build({ ...common, entryPoints: ['styles.css'], outfile: 'dist/styles.css' }),
  ...files.map(file => cp(file, `dist/${file}`))
]);
