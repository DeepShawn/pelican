// 打包：把 JS / CSS / 字体全部内联成一个 index.html，双击即可运行。
import { join } from 'node:path';
import * as esbuild from 'esbuild';
import { readFileSync, writeFileSync, existsSync } from 'fs';

const android = process.argv.includes('--android');
const target = android ? 'android/build/assets/index.html' : 'index.html';
const watch = process.argv.includes('--watch');
const debug = watch || process.argv.includes('--debug');

async function build() {
  const t = Date.now();
  const r = await esbuild.build({
    plugins: android
      ? [
          {
            name: 'android-platform',
            setup(build) {
              build.onResolve({ filter: /\/core\/platform\.js$/ }, () => ({
                path: join(import.meta.dirname, 'android/platform.js'),
              }));
            },
          },
        ]
      : [],
    entryPoints: [android ? 'android/entry.js' : 'src/main.js'],
    bundle: true,
    write: false,
    format: 'iife',
    target: android ? 'chrome84' : 'es2022',
    minify: !debug,
    legalComments: 'none',
    charset: 'utf8',
    loader: { '.woff2': 'dataurl', '.css': 'text' },
    define: { __DEBUG__: String(debug) },
  });
  const js = r.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
  const css = existsSync('src/ui/style.css')
    ? (await esbuild.transform(readFileSync('src/ui/style.css', 'utf8'), { loader: 'css', target: android ? 'chrome84' : undefined, minify: !debug })).code
    : '';
  const fonts = existsSync('src/ui/fonts.css') ? readFileSync('src/ui/fonts.css', 'utf8') : '';
  const html = readFileSync('src/index.template.html', 'utf8')
    .replace('/*__CSS__*/', () => fonts + css)
    .replace('/*__JS__*/', () => js);
  writeFileSync(target, html);
  console.log(`${target} ${(html.length / 1024).toFixed(0)} KB, ${Date.now() - t} ms`);
}
await build();
if (watch) {
  const { watch: fsw } = await import('fs');
  let timer;
  fsw('src', { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => build().catch((e) => console.error(e.message)), 80);
  });
  console.log('watching src/ ...');
}
