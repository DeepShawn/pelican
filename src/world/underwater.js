import { causticSize } from './caustics.js';

// 窗外的海床、生物和水面共用一套水下光照。用世界坐标投射，光斑跨过物体边缘时不会跟着镜头走。
export const seaLight = /* glsl */ `
  uniform highp sampler2D uCausticAtlas;
  float daylight() {
    return mix(0.019, (0.34 + 0.9 * max(0.,uSunDir.y)) * (1. - 0.62 * uWet), 1. - uNight);
  }
  vec2 seaUV(vec3 p) {
    // 空气到海水的折射率约为 1 : 1.33
    vec2 d = uSunDir.xz * 0.75;
    return p.xz - p.y * d * inversesqrt(1. - dot(d,d));
  }
  float caustic(vec3 p) {
    if (uNight > 0.99 || uWet > 0.99) return 0.;
    float focus = texture2D(uCausticAtlas, seaUV(p)/${causticSize}., 0.52).r;
    float strength = smoothstep(0.03,0.58,uSunDir.y) * (1. - uNight) * (1. - uWet);
    return smoothstep(0.12,0.68,focus) * strength * smoothstep(0.,2.,-p.y);
  }
  vec3 seaFog(vec3 c, vec3 p) {
    vec3 ray = p - cameraPosition;
    float dist = length(ray);
    vec3 dir = ray / max(dist, 0.01);
    float h = clamp(1. + (cameraPosition.y + dir.y * min(dist, 14.)) * 0.12, 0., 1.);
    float rim = smoothstep(-0.25,0.68,dir.y);
    vec3 scatter = mix(vec3(0.002,0.051,0.146), vec3(0.04,0.86,1.15), h * 0.31 + rim * 0.69);
    // 近处的散射来自海面下斜射的阳光。远处的海床和波面趋向相同的水色。
    vec2 q = seaUV(cameraPosition + dir * min(dist, 11.)) * 0.054;
    vec2 axis = normalize(vec2(uSunDir.z,-uSunDir.x) + 0.62*uSunDir.xz + 0.0001);
    float band = dot(q,axis);
    float beams = texture2D(uNoiseTex, vec2(band,0.35 + uTime*0.009)).g;
    float rays = texture2D(uNoiseTex, vec2(band*3.6 - uTime*0.011,0.7)).b;
    float shaft = smoothstep(0.43,0.76,beams) * (0.4+rays) * (1.-0.84*uWet);
    scatter *= (0.59 + 0.49*beams + 1.05*shaft);
    vec3 transmit = exp(-vec3(0.105,0.072,0.060) * max(0.,dist - 5.));
    return c * transmit + scatter * daylight() * (1. - transmit);
  }
`;

// s 是在每一跨两端对齐的纵向坐标。拱灯照向内下方，低位灯槽照向路肩。
// 只调制受到日照的部分，阴影、环境光和人工照明都不带水纹。
export const tunnelLight = /* glsl */ `
  ${seaLight}
  float ribDistance(float s) { return abs(mod(s+6.,12.)-6.); }
  vec3 lampColour() {
    return vec3(1.,0.72,0.42) * mix(1.,0.18,uNight) * (1.-0.33*uWet);
  }
  vec3 filteredSun(vec3 p, vec3 radiance, vec3 direct) {
    float depth = max(-p.y,0.);
    vec3 transmission = exp(-depth * vec3(0.162,0.074,0.046));
    vec3 skylight = mix(transmission, vec3(1.), uNight);
    vec3 beam = transmission * exp(-depth * (0.09*uWet+0.10*uNight));
    return max(radiance-direct, 0.) * skylight +
           direct * beam * (1. + 1.90 * caustic(p));
  }
  vec3 tunnelLamps(vec3 albedo, float s, float edge, float h) {
    float d = ribDistance(s);
    float falloff = 1. - smoothstep(0.4,6.,d);
    float lateral = max(0.,edge);
    float drop = 4.39-h;
    float r2 = d*d + lateral*lateral + drop*drop;
    float pool = falloff * smoothstep(-0.4,1.7,drop) * 15. / (3.2+r2);
    float strip = exp(-1.92*lateral - 2.85*abs(h-0.48));
    return lampColour() * albedo * (pool + 2.35*strip);
  }
`;

// 先计算水体消光再叠加大气雾会让远处出现亮边。水下的海床、桥墩只经过水体。
export function seabedFog(vertex, fragment) {
  return [
    vertex,
    fragment.replace(
      '#include <fog_fragment>',
      /* glsl */ `
    vec3 seabed = cameraPosition + vFogRay;
    vec3 incident = gl_FragColor.rgb;
    #include <fog_fragment>
    // 从深水中平视时，一个远岸像素可能同时采到水面和岸坡。让两者在远处
    // 都收敛到水体散射色，避免多重采样漏出一排亮点。洞口近景仍按实际水位过渡。
    float offshore = smoothstep(0.3,2.,-cameraPosition.y) * smoothstep(50.,135.,length(vFogRay));
    float limit = mix(0.48,4.,offshore);
    if (seabed.y < limit && cameraPosition.y < 4.) {
      float wet = (1. - smoothstep(1.,4.,cameraPosition.y)) * (1. - smoothstep(1.5*offshore,limit,seabed.y));
      gl_FragColor.rgb = mix(gl_FragColor.rgb,seaFog(incident,seabed),wet);
    }
  `,
    ),
  ];
}

// 从水下仰视波面。掠射角全反射，临界角以内透出天光。
export const seaCeiling = /* glsl */ `
  if (!gl_FrontFacing) {
    vec3 d = -V;
    vec2 tilt = swellSlope(vWP.xz);
    vec3 waveN = normalize(vec3(vN.x-tilt.x,1.,vN.z-tilt.y) + n * 0.34);
    float nv = clamp(dot(waveN,d), 0., 1.);
    float windowK = smoothstep(0.638, 0.704, nv);
    float band = texture2D(uNoiseTex, vWP.xz * 0.048 + 0.009*t).g;
    vec3 col = mix(vec3(0.0008,0.038,0.118), vec3(0.15,1.84,1.98),
                   smoothstep(0.13, 0.67, nv + (band - 0.5) * 0.50));
    // 掠过波峰时局部透光，以真实波面法线打碎反光，保留暗部轮廓。
    float facets = smoothstep(0.32,0.79,nv + band*0.19);
    col += vec3(0.31,1.2,1.17)*facets*facets * (0.28+2.32*band);
    vec3 skyDir = refract(d,-waveN,1.333);
    float glint = pow(clamp(dot(skyDir,uSunDir),0.,1.), 80.);
    col *= daylight();
    if (nv > 0.662 && dot(skyDir,skyDir)>0.) col += windowK * (skyRefl(skyDir, 0.) * 1.25 + uSunCol * glint * 3.);
    vec3 surface = seaFog(col,vWP);
    surface += col * (0.29 + 0.38 * facets) * (1. - smoothstep(7.,29.,dist));
    gl_FragColor = vec4(surface,1.);
    return;
  }
`;
