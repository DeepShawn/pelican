// Offline compiler. Only mesh buffers, animation keyframes and route data go into the APK.
import fs from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { Vector3 } from 'three';
import { Bike, BIKES, PAINTS } from '../src/entities/bike.js';
import { make, Pelican, SPECIES } from '../src/entities/pelican.js';
import { BIOMES } from '../src/world/biomes.js';
import { Terrain } from '../src/world/terrain.js';
import { Track } from '../src/world/track.js';
import { TRACKS, trackStats } from '../src/world/tracks.js';

const out = 'build/assets/';
fs.mkdirSync(out, { recursive: true });
globalThis.document = { createElement: () => createCanvas(1, 1) };
const q = { tex: 512, aniso: 1, feathers: false };
const ids = ['moto', 'electric', 'turbo', 'nitro', 'road', 'gravel', 'retro'];
const players = ids.map((key) => ({ key, ...BIKES[key] }));
const catalog = { vehicles: players, paints: PAINTS, routes: [] };
const save = (name, data) => fs.writeFileSync(out + name, data);
function stream(name) {
  const parts = [];
  const push = (arr) => parts.push(Buffer.from(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength)));
  return {
    i: (...x) => push(new Int32Array(x)),
    f: (...x) => push(new Float32Array(x)),
    push,
    close: () => save(name, Buffer.concat(parts)),
  };
}
const vec = new Vector3();
const scratch = new Vector3();
function mesh(bin, parts, skinned) {
  const vertices = [],
    indices = [];
  for (const { geometry: g, matrixWorld: m, joint, color } of parts) {
    const { position: p, normal: n, uv, color: c, aP, aC, aT, aH, skinIndex, skinWeight } = g.attributes;
    const offset = vertices.length / (skinned ? 20 : 12);
    for (let j = 0; j < p.count; j++) {
      vec.fromBufferAttribute(p, j);
      scratch.fromBufferAttribute(n, j);
      if (!skinned) {
        vec.applyMatrix4(m);
        scratch.transformDirection(m);
      }
      vertices.push(vec.x, vec.y, vec.z, scratch.x, scratch.y, scratch.z);
      if (skinned) {
        if (aC) {
          vertices.push(aC.getX(j), aC.getY(j), aC.getZ(j), aC.getW(j), aT.getX(j) < 0.5 ? uv.getX(j) : -1, uv.getY(j));
          for (const a of [skinIndex, skinWeight]) vertices.push(a.getX(j), a.getY(j), a.getZ(j), a.getW(j));
        } else {
          let rgb = color;
          if (aH) rgb = aH.getX(j) < 0 ? [0.85, 0.055, 0.025] : [aH.getX(j), aH.getY(j), aH.getZ(j)];
          vertices.push(...rgb, -1, -1, 0, joint, 0, 0, 0, 1, 0, 0, 0);
        }
      } else {
        vertices.push(
          c ? c.getX(j) : 0.14,
          c ? c.getY(j) : 0.15,
          c ? c.getZ(j) : 0.16,
          aP?.getX(j) || 0,
          aP?.getY(j) || 0,
          aP?.getW(j) || 0,
        );
      }
    }
    for (let j = 0; j < (g.index?.count || p.count); j++) indices.push(offset + (g.index ? g.index.getX(j) : j));
  }
  bin.i(vertices.length, indices.length);
  bin.push(new Float32Array(vertices));
  bin.push(new Uint32Array(indices));
}
function models() {
  const a = make(null, q);
  const bird = new Pelican(a, 0, q, { hat: 1 });
  const bones = bird.skel.bones.length;
  if (bones + 2 > 48) throw new Error('Too many bones');
  const av = stream('bird.bin');
  av.i(bones + 2);
  mesh(
    av,
    [
      bird.mesh,
      { geometry: bird.eyes.geometry, joint: bones, color: [0.009, 0.014, 0.018] },
      { geometry: bird.hat.geometry, joint: bones, color: [0.85, 0.05, 0.03] },
      { geometry: bird.pouch.geometry, joint: bones + 1, color: [0.94, 0.47, 0.046] },
    ],
    true,
  );
  catalog.species = SPECIES.map((s, i) => {
    const b = new Pelican(a, i, q);
    const pal = b.uPal.value.flatMap((v) => v.toArray());
    av.push(new Float32Array(pal));
    return s.name;
  });
  av.close();
  const { data, width } = a.tex.map.image;
  const rg = new Uint8Array(2 * width * width);
  for (let i = 0; i < width * width; i++) {
    rg[2 * i] = data[4 * i + 1];
    rg[2 * i + 1] = data[4 * i + 3];
  }
  save('feathers.bin', rg);
  for (const id of ids) {
    const b = new Bike(id),
      bin = stream(id + '.bin');
    b.set({ wheel: 0, crank: 0, steer: 0 });
    b.group.updateMatrixWorld(true);
    const body = [];
    b.group.traverse((o) => {
      if (o.isMesh && o !== b.plumes && o !== b.wf && o !== b.wr) body.push(o);
    });
    mesh(bin, body);
    mesh(bin, [b.wf, b.wr]);
    // Motion clips use the same rig and foot IK as the Web version.
    const pose = (crank, open, flap, tuck = 0) => {
      b.set({ wheel: 0, crank, steer: 0 });
      bird.flap = flap;
      bird.update(0, b, { crank, effort: b.motor ? 0.1 : 0.6, speed: 8, open, flap: open ? 12 : 0, tuck });
      bin.push(bird.skel.boneMatrices.subarray(0, bones * 16));
      bin.f(...bird.eyes.matrix.elements, ...bird.pouch.matrix.elements);
    };
    bird.t = 0;
    bird.open = 0;
    bird.tuck = 0;
    bird.jaw = 0;
    for (let i = 0; i < 12; i++) pose((i * Math.PI) / 6, 0, 0);
    bird.open = 1;
    for (let i = 0; i < 12; i++) pose(0, 1, (i * Math.PI) / 6);
    bird.open = 0;
    bird.tuck = 0.78;
    pose(0, 0, 0, 0.78);
    bin.close();
  }
}

async function route(entry, tunnel = false) {
  const def = { ...entry.def, tunnel },
    bio = BIOMES[def.biome];
  const land = new Terrain(bio, def.seed);
  const t = new Track(def, land.fn),
    stats = trackStats(t);
  await land.build(t, async () => {});
  const name = entry.id + (tunnel ? '-tube' : '') + '.trk';
  if (!tunnel) {
    const preview = [];
    for (let i = 0; i < t.n; i += Math.max(1, Math.floor(t.n / 145)))
      preview.push(Math.round(t.x[i]), Math.round(t.z[i]), Math.round(t.y[i]));
    catalog.routes.push({
      id: entry.id,
      name: def.name,
      note: entry.note,
      biome: def.biome,
      tod: def.tod,
      weather: def.weather,
      tunnel: !!t.tube,
      closed: t.closed,
      level: stats.level,
      advice: stats.advice,
      distance: Math.round(stats.distance),
      climb: Math.round(t.ascent),
      drop: Math.round(t.drop),
      preview,
    });
  }
  const bin = stream(name);
  bin.i(t.n, t.closed ? 1 : 0);
  bin.f(t.ds, t.len, t.startS, t.finishS, t.hw, t.surface.mu, t.surface.roll);
  const road = [];
  for (let i = 0; i < t.n; i++) {
    road.push(
      t.x[i],
      t.y[i],
      t.z[i],
      t.tx[i],
      t.tz[i],
      t.roadGrade[i],
      t.bank[i],
      t.k[i],
      t.motorVmax[i],
      +!!t.bridge[i],
      +!!t.tunnel?.[i],
      t.line[i],
    );
  }
  bin.push(new Float32Array(road));
  // Quantised relief. Lower only the ground close to asphalt; never lift the
  // seabed to a bridge deck or erase the hillside over a tunnel.
  const N = 513,
    step = 4,
    half = 1024,
    H = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[j * N + i] = land.heightAt(i * step - half, j * step - half);
  const clear = t.hw + 6.2;
  for (let i = 0; i < t.n; i++) {
    if (t.tunnel?.[i]) continue;
    const cx = (t.x[i] + half) / step,
      cz = (t.z[i] + half) / step;
    for (let z = Math.max(0, Math.floor(cz - clear / step)); z <= Math.min(N - 1, cz + clear / step); z++)
      for (let x = Math.max(0, Math.floor(cx - clear / step)); x <= Math.min(N - 1, cx + clear / step); x++) {
        if ((x - cx) ** 2 + (z - cz) ** 2 <= (clear / step) ** 2)
          H[z * N + x] = Math.min(H[z * N + x], t.y[i] - 0.38 - Math.abs(t.bank[i]) * t.hw);
      }
  }
  bin.i(N);
  bin.f(step);
  bin.push(Int16Array.from(H, (x) => Math.max(-32767, Math.min(32767, Math.round(x * 48)))));
  bin.i(t.fish.length);
  for (const f of t.fish) bin.f(f.s, f.lat, f.h);
  bin.i(t.ramps.length);
  for (const r of t.ramps) bin.f(r.s, r.lat, r.len, r.w, r.h);
  bin.close();
  console.log(name, t.n, 'samples', Math.round(t.len) + 'm', stats.level);
  if (t.tube && !tunnel) await route(entry, true);
}
models();
for (const t of TRACKS) await route(t);
save('catalog.json', JSON.stringify(catalog));
