// 画质档位。auto 会先按显卡名称猜测，再由帧时间动态调整渲染分辨率。
export const PRESETS = {
  low: {
    label: '流畅', dpr: 1, scale: 0.8, msaa: 0, ao: false, aoScale: 0.5, bloomMips: 4, rays: false, speedBlur: false, aniso: 2, tex: 512,
    cloudW: 1024, cloudH: 384, cloudSteps: 32, noise3: 48, envSize: 256, shadow0: 1024, shadow1: 0, shadowNear: 13, shadowFar: 13,
    terrainGrid: 48, terrainStep: 0.75, terrainLevels: 9, terrainDetail: 0, waterRings: 64, waterSegs: 72, grass: 0.22, grassDist: 34, trees: 0.55, treeNear: 26, treeMid: 80, treeFar: 560, feathers: 0, reflect: false, crowd: 0.4, petals: 0.4,
  },
  medium: {
    label: '均衡', dpr: 1.25, scale: 1, msaa: 2, ao: false, aoScale: 0.5, bloomMips: 5, rays: true, speedBlur: true, aniso: 4, tex: 512,
    cloudW: 1536, cloudH: 512, cloudSteps: 40, noise3: 64, envSize: 256, shadow0: 1536, shadow1: 1536, shadowNear: 13, shadowFar: 75,
    terrainGrid: 64, terrainStep: 0.5, terrainLevels: 10, terrainDetail: 1, waterRings: 88, waterSegs: 96, grass: 0.5, grassDist: 48, trees: 0.8, treeNear: 38, treeMid: 120, treeFar: 760, feathers: 1, reflect: false, crowd: 0.7, petals: 0.7,
  },
  high: {
    label: '精致', dpr: 1.5, scale: 1, msaa: 4, ao: true, aoScale: 0.5, bloomMips: 6, rays: true, speedBlur: true, aniso: 8, tex: 1024,
    cloudW: 2048, cloudH: 768, cloudSteps: 48, noise3: 64, envSize: 256, shadow0: 2048, shadow1: 2048, shadowNear: 14, shadowFar: 95,
    terrainGrid: 80, terrainStep: 0.5, terrainLevels: 10, terrainDetail: 1, waterRings: 112, waterSegs: 128, grass: 1, grassDist: 62, trees: 1, treeNear: 48, treeMid: 160, treeFar: 950, feathers: 1, reflect: false, crowd: 1, petals: 1,
  },
  ultra: {
    label: '极致', dpr: 2, scale: 1, msaa: 4, ao: true, aoScale: 0.5, bloomMips: 6, rays: true, speedBlur: true, aniso: 16, tex: 1024,
    cloudW: 3072, cloudH: 1024, cloudSteps: 64, noise3: 96, envSize: 512, shadow0: 4096, shadow1: 4096, shadowNear: 16, shadowFar: 130,
    terrainGrid: 96, terrainStep: 0.4, terrainLevels: 11, terrainDetail: 1, waterRings: 128, waterSegs: 160, grass: 1.7, grassDist: 80, trees: 1.15, treeNear: 70, treeMid: 220, treeFar: 1200, feathers: 1, reflect: true, crowd: 1.3, petals: 1.4,
  },
};

export function guessQuality(renderer) {
  let name = ''; try { const gl = renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); name = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); } catch { /* 忽略 */ }
  const mobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 2 && /Mac/.test(navigator.userAgent));
  let k = 'medium';
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) k = 'low';
  else if (/RTX|RX [5-9]\d{3}|RX\s?[67]\d00|Apple M[1-9]\d? (Pro|Max|Ultra)|Radeon Pro|Arc|GTX 1[06][678]0/i.test(name)) k = 'high';
  else if (/Apple M\d|Iris|GTX|Radeon|Vega|680M|780M|890M/i.test(name)) k = 'medium';
  else if (/Intel|UHD|HD Graphics/i.test(name)) k = 'low';
  if (mobile) k = /Apple GPU|Adreno \(TM\) [78]\d\d|Mali-G7[1-9]|Immortalis/i.test(name) ? 'medium' : 'low';
  return { key: k, name, mobile };
}
