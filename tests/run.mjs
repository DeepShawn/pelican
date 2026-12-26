// npm test -- --fast 跳过浏览器部分。
import { spawn } from 'child_process';
import { join } from 'path';

const fast = process.argv.includes('--fast');
const t0 = Date.now();
const run = ([file, ...args]) =>
  new Promise((res) => {
    const p = spawn(process.execPath, [join(import.meta.dirname, file), ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.on('close', (code) => {
      console.log(out.trimEnd() + '\n');
      res([`${file.replace('.mjs', '')} ${args.join(' ')}`.trim(), code]);
    });
  });

// 限时的路线生成测试和浏览器的 WebGL 软件渲染错开，每批最多同时打开两个页面。
const results = await Promise.all([['core.mjs'], ['ai.mjs'], ['net.mjs']].map(run));
if (!fast) {
  results.push(...(await Promise.all([run(['browser.mjs', 'race']), run(['browser.mjs', 'editor'])])));
  results.push(await run(['browser.mjs', 'online']));
}
const bad = results.filter(([, c]) => c);
console.log(
  `${bad.length ? `没有全部通过：${bad.map(([n]) => n).join('、')}` : '全部通过'}，用时 ${((Date.now() - t0) / 1000).toFixed(0)} 秒`,
);
process.exitCode = bad.length ? 1 : 0;
