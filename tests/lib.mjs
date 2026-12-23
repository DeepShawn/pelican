// 测试工具：用 esbuild 把源码打成 Node 可执行的模块；无 WebGL 环境下组装"物理世界"。
import * as esbuild from 'esbuild';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { pathToFileURL } from 'url';

const root = resolve(import.meta.dirname, '..');
export async function load(code) {
  const dir = mkdtempSync(join(tmpdir(), 'pelican-')),
    out = join(dir, 'm.mjs');
  try {
    await esbuild.build({
      stdin: { contents: code, resolveDir: root, loader: 'js' },
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: out,
      logLevel: 'error',
      define: { __DEBUG__: 'true' },
    });
    return await import(pathToFileURL(out));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
let bad = 0,
  good = 0;
export const ok = (c, msg, extra = '') => {
  if (c) {
    good++;
    console.log('  ✓', msg, extra);
  } else {
    bad++;
    console.log('  ✗', msg, extra);
  }
};
export const done = () => {
  console.log(`\n${good} 通过，${bad} 失败`);
  process.exitCode = bad ? 1 : 0;
  return bad;
};
