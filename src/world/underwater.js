// 窗外的海床、生物和水面共用一套水下光照。用世界坐标投射，光斑跨过物体边缘时不会跟着镜头走。
export const seaLight = /* glsl */ `
  float daylight() {
    return mix(0.035, (0.34 + 0.9 * max(0.,uSunDir.y)) * (1. - 0.51 * uWet), 1. - uNight);
  }
  vec2 seaUV(vec3 p) {
    // 空气到海水的折射率约为 1 : 1.33
    vec2 d = uSunDir.xz * 0.75;
    return p.xz - p.y * d * inversesqrt(1. - dot(d,d));
  }
  float caustic(vec3 p) {
    vec2 q = seaUV(p) * 0.049;
    vec2 t = vec2(0.012, -0.007) * uTime;
    vec2 wave = texture2D(uNoiseTex, q * 0.81 + t).rg - 0.5;
    q += wave * 0.072;
    float a = texture2D(uNoiseTex, q + t.yx * 0.43).a;
    float b = texture2D(uNoiseTex, q.yx * 1.28 - t * 0.59).a;
    float edge = min(abs(a - 0.48), abs(b - 0.54));
    return (1. - smoothstep(0.008, 0.083, edge)) * smoothstep(0.22, 0.68, a * b + 0.5 * wave.y + 0.21);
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
    if (seabed.y < 0.48 && cameraPosition.y < 4.) {
      float wet = (1. - smoothstep(1.,4.,cameraPosition.y)) * (1. - smoothstep(0.,0.48,seabed.y));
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
    vec3 waveN = normalize(vec3(vN.x,1.,vN.z) + n * 0.92);
    float nv = clamp(dot(waveN,d), 0., 1.);
    float windowK = smoothstep(0.638, 0.704, nv);
    float band = texture2D(uNoiseTex, vWP.xz * 0.048 + 0.009*t).g;
    vec3 col = mix(vec3(0.0008,0.038,0.118), vec3(0.15,1.84,1.98),
                   smoothstep(0.13, 0.67, nv + (band - 0.5) * 0.50));
    // 掠过波峰时局部透光，以真实波面法线打碎反光，保留暗部轮廓。
    float facets = smoothstep(0.32,0.79,nv + band*0.19);
    col += vec3(0.31,1.2,1.17)*facets*facets * (0.28+2.32*band);
    vec3 skyDir = refract(d,-waveN,1.333);
    float glint = pow(max(0.,dot(skyDir,uSunDir)), 80.);
    col *= daylight();
    if (nv > 0.662 && dot(skyDir,skyDir)>0.) col += windowK * (skyRefl(skyDir, 0.) * 1.25 + uSunCol * glint * 3.);
    vec3 surface = seaFog(col,vWP);
    surface += col * (0.29 + 0.38 * facets) * (1. - smoothstep(7.,29.,dist));
    gl_FragColor = vec4(surface,1.);
    return;
  }
`;
