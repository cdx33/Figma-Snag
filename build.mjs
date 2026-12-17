import * as esbuild from 'esbuild';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const watch = process.argv.includes('--watch');
const common = { bundle: true, logLevel: 'info', legalComments: 'none', minify: !watch };

async function buildUi() {
  const js = await esbuild.build({ ...common, entryPoints: ['src/ui/ui.ts'], format: 'iife', target: 'es2020', write: false });
  const css = await readFile('src/ui/ui.css', 'utf8');
  const html = await readFile('src/ui/ui.html', 'utf8');
  // Inline everything: plugin UIs are loaded from a single HTML string.
  const script = js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const out = html.replace('/*__CSS__*/', () => css).replace('/*__JS__*/', () => script);
  await writeFile('dist/ui.html', out);
}

const codeOptions = { ...common, entryPoints: ['src/code/main.ts'], outfile: 'dist/code.js', format: 'iife', target: 'es2017' };

await mkdir('dist', { recursive: true });
await copyFile('manifest.json', 'dist/manifest.json');

if (watch) {
  const code = await esbuild.context(codeOptions);
  await code.watch();
  const ui = await esbuild.context({
    ...common, entryPoints: ['src/ui/ui.ts'], format: 'iife', target: 'es2020', write: false,
    plugins: [{ name: 'inline', setup: (b) => b.onEnd(() => buildUi().catch((e) => console.error(e))) }],
  });
  await ui.watch();
  console.log('Watching… (manifest.json and ui.css changes need a restart)');
} else {
  await esbuild.build(codeOptions);
  await buildUi();
}
