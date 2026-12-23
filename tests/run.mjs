// npm test：各部分互不依赖，同时跑。npm test -- --fast 跳过浏览器部分。
import { spawn } from 'child_process';
import { join } from 'path';

const fast = process.argv.includes('--fast');
const parts = [
  ['core.mjs'],
  ['ai.mjs'],
  ['net.mjs'],
  ...(fast
    ? []
    : [
        ['browser.mjs', 'race'],
        ['browser.mjs', 'editor'],
        ['browser.mjs', 'online'],
      ]),
];
const t0 = Date.now();
const results = await Promise.all(
  parts.map(
    ([file, ...args]) =>
      new Promise((res) => {
        const p = spawn(process.execPath, [join(import.meta.dirname, file), ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        p.stdout.on('data', (d) => (out += d));
        p.stderr.on('data', (d) => (out += d));
        p.on('close', (code) => {
          console.log(out.trimEnd() + '\n');
          res([`${file.replace('.mjs', '')} ${args.join(' ')}`.trim(), code]);
        });
      }),
  ),
);
const bad = results.filter(([, c]) => c);
console.log(
  `${bad.length ? `没有全部通过：${bad.map(([n]) => n).join('、')}` : '全部通过'}，用时 ${((Date.now() - t0) / 1000).toFixed(0)} 秒`,
);
process.exitCode = bad.length ? 1 : 0;
