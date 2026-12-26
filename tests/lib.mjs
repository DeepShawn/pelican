// 测试工具：用 esbuild 把源码打成 Node 可执行的模块；没有 WebGL 也能组装出"物理世界"。
import * as esbuild from 'esbuild';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { pathToFileURL } from 'url';

export const root = resolve(import.meta.dirname, '..');

/** 打包一段引用 src 的代码并导入 */
export async function load(code) {
  const dir = mkdtempSync(join(tmpdir(), 'pelican-'));
  const out = join(dir, 'm.mjs');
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

/** 物理与路线相关的全部导出，外加 world(def)：只有地形、赛道和路面判定，没有渲染 */
export const loadSim = () =>
  load(`
    import { Sim, interact } from './src/game/physics.js';
    import { Brain, LEVELS } from './src/game/ai.js';
    import { World, SURF } from './src/world/world.js';
    import { Terrain } from './src/world/terrain.js';
    import { Track, randomTrack, defaultDef, encodeTrack, decodeTrack, strokeToPoints, mountainRoute, centerline, CLEAR } from './src/world/track.js';
    import { TRACKS, medalTimes, trackStats } from './src/world/tracks.js';
    import { BIOMES } from './src/world/biomes.js';
    export async function world(def) {
      const w = Object.create(World.prototype), b = BIOMES[def.biome];
      Object.assign(w, { def, biome: b, wet: def.weather === 'rain' ? 1 : 0, surf: SURF, veg: { hit: () => null }, props: { hit: () => null } });
      w.terrain = new Terrain(b, def.seed);
      w.track = new Track(def, w.terrain.fn);
      await w.terrain.build(w.track, async () => {});
      return w;
    }
    export { Sim, interact, Brain, LEVELS, Track, randomTrack, defaultDef, encodeTrack, decodeTrack, strokeToPoints, mountainRoute, centerline, CLEAR, TRACKS, medalTimes, trackStats, BIOMES };
  `);

let bad = 0;
let good = 0;
export function ok(cond, msg, extra = '') {
  if (cond) good++;
  else bad++;
  console.log(cond ? '  ✓' : '  ✗', msg, extra === '' ? '' : `(${extra})`);
}
export function done() {
  console.log(`  ${good} 通过，${bad} 失败`);
  process.exitCode = bad ? 1 : 0;
}
