import { build } from 'esbuild';
import { globSync } from 'node:fs';

const files = globSync('src/**/*.test.ts');
if (!files.length) throw new Error('No unit tests found.');
const { outputFiles } = await build({
  stdin: {
    contents: files.map(file => `import ${JSON.stringify('./' + file)};`).join('\n'),
    resolveDir: process.cwd()
  },
  platform: 'node', format: 'esm', bundle: true, write: false
});
await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
