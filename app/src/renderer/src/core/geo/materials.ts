// Night-look shader materials for venues. All share uTime/uScale/uGlow uniform objects so one update drives them.
// Emissive budget: city lights stay below ~0.5 luminance (Simulate's Bloom threshold is 0.55) so only the HDR drones bloom.
import * as THREE from 'three'

export interface SharedUniforms {
  uTime: THREE.IUniform<number>
  /** pixels per metre at 1 m distance = drawingBufferHeight / (2 tan(fov/2)) */
  uScale: THREE.IUniform<number>
  /** city emissive multiplier (1 = designed level, below the bloom threshold) */
  uGlow: THREE.IUniform<number>
}

/** horizon / zenith colours shared by sky dome, haze and reflections (linear) */
export const HORIZON = new THREE.Color(0.05, 0.033, 0.04)
export const ZENITH = new THREE.Color(0.0015, 0.0025, 0.007)

const fogU = (): Record<string, THREE.IUniform> => THREE.UniformsUtils.clone(THREE.UniformsLib.fog)

const NOISE = /* glsl */ `
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(h12(i), h12(i+vec2(1.,0.)), u.x), mix(h12(i+vec2(0.,1.)), h12(i+vec2(1.,1.)), u.x), u.y); }
vec3 hue(float h){ return clamp(abs(mod(h*6.0+vec3(0.,4.,2.),6.0)-3.0)-1.0, 0.0, 1.0); }
const vec3 MOON = vec3(-0.35, 0.55, -0.75);
vec3 envColor(vec3 d){   // night sky with city glow at the horizon; below it the lit city
  vec3 sky = mix(vec3(${HORIZON.r}, ${HORIZON.g}, ${HORIZON.b}), vec3(${ZENITH.r}, ${ZENITH.g}, ${ZENITH.b}), smoothstep(-0.02, 0.45, d.y));
  return mix(vec3(0.016, 0.010, 0.006), sky, smoothstep(-0.06, 0.0, d.y));
}
`
const OUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
`
// additive lights fade to black in haze instead of towards the haze colour
const ADDITIVE_FOG = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float ff = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  #else
    float ff = smoothstep(fogNear, fogFar, vFogDepth);
  #endif
  gl_FragColor.rgb *= 1.0 - ff * 0.85;
#endif
`

// ---------------------------------------------------------------- buildings (procedural facades)
// attributes: uv = (metres along facade, metres above ground), aInfo = (seed, kind, building height)
// instanced variant (far-field blocks): unit box x,z ∈ [-0.5,0.5], y ∈ [0,1], scale = (w, h, d) from instanceMatrix
const BUILDING_VERT = /* glsl */ `
  attribute vec3 aInfo;
  varying vec3 vInfo; varying vec2 vUv; varying vec3 vN; varying vec3 vW;
  #include <fog_pars_vertex>
  void main(){
    vInfo = aInfo;
  #ifdef USE_INSTANCING
    vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    vUv = abs(normal.x) > 0.5 ? vec2((position.z + 0.5) * sc.z, position.y * sc.y) : vec2((position.x + 0.5) * sc.x, position.y * sc.y);
    vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
    // blocks smaller than ~1.5 px on screen are skipped (the city-light carpet already carries them)
    vec4 base = viewMatrix * modelMatrix * instanceMatrix * vec4(0.0, 0.5, 0.0, 1.0);
    if (sc.y * projectionMatrix[1][1] / max(-base.z, 1.0) < 0.0025) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  #else
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vN = normalize(mat3(modelMatrix) * normal);
  #endif
    vW = w.xyz;
    vec4 mvPosition = viewMatrix * w;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`

const BUILDING_FRAG = /* glsl */ `
  uniform float uTime; uniform float uGlow;
  varying vec3 vInfo; varying vec2 vUv; varying vec3 vN; varying vec3 vW;
  #include <fog_pars_fragment>
  ${NOISE}
  vec3 dots(vec2 g, float l, float seed, float lit, float ww, float wh, float cool){
    float sc = exp2(l);
    vec2 q = g / sc; vec2 c = floor(q); vec2 f = fract(q) - 0.5;
    float on = step(h12(c + seed * 97.3 + l * 7.1), lit);
    float w = step(abs(f.x), ww * 0.5) * step(abs(f.y), wh * 0.5);
    vec3 col = mix(vec3(1.0, 0.68, 0.38), vec3(0.74, 0.86, 1.0), step(1.0 - cool, h12(c.yx + seed * 11.7 + l)));
    return w * on * col * (0.26 + 0.32 * h12(c * 1.91 + seed + l));
  }
  void main(){
    float seed = vInfo.x; int kind = int(vInfo.y + 0.5); float H = vInfo.z;
    vec3 n = normalize(vN);
    vec3 V = normalize(cameraPosition - vW);
    float s1 = fract(seed * 7.31), s2 = fract(seed * 13.71), s3 = fract(seed * 29.13);
    float moon = 0.55 + 0.45 * max(dot(n, normalize(MOON)), 0.0);
    vec3 col;
    if (n.y > 0.7) {
      col = vec3(0.004, 0.0045, 0.006) * moon;
    } else {
      // per-building facade rhythm
      float floorH = 2.8 + 0.4 * s1, colW = 2.3 + 1.7 * s2, ww = 0.55, wh = 0.5, lit = 0.36, cool = 0.25, glass = 0.0;
      vec3 wall = vec3(0.0055, 0.0062, 0.0085);
      if (kind == 10) { floorH = 2.85; colW = 2.8 + 0.9 * s2; ww = 0.82; wh = 0.56; lit = 0.42; cool = 0.35; wall = vec3(0.0078, 0.008, 0.0088); }
      else if (kind == 1) { floorH = 3.7 + 0.4 * s1; colW = 1.3 + 0.8 * s2; ww = 0.9; wh = 0.72; lit = 0.3; cool = 0.7; glass = 0.55; wall = vec3(0.004, 0.0055, 0.008); }
      else if (kind == 2) { floorH = 4.5; colW = 2.2; ww = 0.92; wh = 0.82; lit = 0.9; cool = 0.0; glass = 0.3; wall = vec3(0.012, 0.008, 0.005); }
      else if (kind == 3) { floorH = 4.0; colW = 4.0; lit = 0.05; }
      else if (kind == 4) { floorH = 4.2; colW = 1.5; ww = 0.92; wh = 0.74; lit = 0.5; cool = 0.9; glass = 0.85; wall = vec3(0.006, 0.008, 0.012); }
      else if (kind == 5) { floorH = 3.6; colW = 1.3; ww = 0.88; wh = 0.62; lit = 0.38; cool = 0.0; glass = 0.75; wall = vec3(0.03, 0.02, 0.007); }
      lit *= 0.6 + 0.8 * s3;
      col = wall * moon;
      vec2 g = vec2(vUv.x / colW, vUv.y / floorH);
      vec2 cell = floor(g); vec2 f = fract(g) - 0.5;
      float r = h12(cell + seed * 97.3);
      if (kind == 1 || kind == 4) { // offices: whole floors on (night shift, cleaners) or mostly off
        lit = h12(vec2(cell.y, seed * 41.0)) < 0.22 ? 0.85 : lit * 0.35;
      }
      float r2 = h12(cell * 1.37 + floor(uTime / 45.0 + seed * 13.0)); // a few windows change every ~45 s
      float on = step(r, lit) * step(0.04, r2) + step(0.985, r2) * step(r, lit * 1.6);
      if (cell.y == 0.0 && (kind == 1 || (kind == 0 && H < 25.0))) { // storefronts
        on = step(r, kind == 1 ? 0.8 : 0.45); ww = 0.92; wh = 0.7;
      }
      float core = 0.0;
      if (kind == 10 && mod(cell.x + floor(s1 * 7.0), 7.0) < 0.5) { // stair core: column of always-lit small windows
        core = 1.0; on = step(0.12, r); ww = 0.32; wh = 0.38;
      }
      float win = step(abs(f.x), ww * 0.5) * step(abs(f.y), wh * 0.5) * step(0.0, vUv.y);
      vec3 warmC = vec3(1.0, 0.68, 0.38), coolC = vec3(0.74, 0.86, 1.0);
      vec3 wc = mix(warmC, coolC, step(1.0 - cool, h12(cell.yx + seed * 11.7)));
      if (core > 0.5) wc = vec3(0.72, 0.9, 1.0);
      wc *= 0.26 + 0.32 * h12(cell * 1.91 + seed); // luminance <= ~0.5: below the bloom threshold
      vec2 fw = fwidth(g);
      float aa = clamp(max(fw.x, fw.y) * 1.2 - 0.25, 0.0, 1.0);
      // distant facades: the same window pattern on a coarser grid (2^k windows per dot) keeps the average
      // light but stays a field of crisp dots - real night skylines read as dots, never as a grey wash
      vec3 emis = win * on * wc * (1.0 - aa);
      if (aa > 0.0) {
        float lev = max(0.0, log2(max(fw.x, fw.y) * 2.5));
        float l0 = floor(lev);
        emis += aa * mix(dots(g, l0, seed, lit, ww, wh, cool), dots(g, l0 + 1.0, seed, lit, ww, wh, cool), fract(lev));
      }
    #ifndef FAR_BLOCK
      if (glass > 0.0) { // curtain wall: night sky / city glow reflected where the glass is dark
        float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
        vec3 refl = envColor(reflect(-V, n)) * glass * (0.35 + 0.65 * fres);
        if (kind == 5) refl *= vec3(1.4, 0.95, 0.45);
        float mull = mix(step(abs(f.x), 0.46), 1.0, aa);
        col += refl * mull * (1.0 - win * on * (1.0 - aa));
        col += vec3(0.004, 0.005, 0.007) * (1.0 - step(abs(f.y), 0.42)) * (1.0 - aa); // floor slab lines
      }
      if (kind == 10) {
        // balcony railing under each window row, catching the spill of lit rooms
        float band = smoothstep(-0.5, -0.46, f.y) * (1.0 - smoothstep(-0.37, -0.33, f.y));
        col += band * (vec3(0.009, 0.009, 0.010) + on * wc * 0.22) * (1.0 - aa);
        // rooftop crown LEDs on about half of the complexes
        if (s3 > 0.45) emis += step(H - vUv.y, 3.2) * mix(vec3(0.9, 0.95, 1.0), hue(s2), 0.4) * 0.38;
      }
      if (kind == 6) { // LED media mesh (세빛섬 etc.)
        vec2 q = vUv / 1.2; vec2 fq = fract(q) - 0.5;
        float aq = clamp(max(fwidth(q).x, fwidth(q).y) * 1.5 - 0.3, 0.0, 1.0);
        float dots = mix(smoothstep(0.24, 0.1, length(fq)), 0.12, aq);
        float wave = 0.5 + 0.5 * sin(vUv.x * 0.05 - uTime * 0.5 + vUv.y * 0.08);
        emis = hue(fract(vUv.x * 0.002 + vUv.y * 0.003 + uTime * 0.02 + seed)) * dots * (0.15 + 0.4 * wave) + vec3(0.012, 0.013, 0.016);
      } else if (kind == 7) { // floodlit tower (N서울타워): slow colour cycle + bright observation drum
        float t = clamp(vUv.y / max(H, 1.0), 0.0, 1.0);
        vec3 a = hue(fract(uTime * 0.01)) * 0.35 + vec3(0.12, 0.18, 0.5);
        emis = mix(a, vec3(0.45, 0.3, 0.55), t) * 0.55;
        float deck = step(abs(vUv.y - 134.0), 10.0);
        emis += deck * step(0.45, fract(vUv.x / 1.8)) * step(0.3, fract(vUv.y / 3.2)) * warmC * 0.5;
      } else if (kind == 8) { // heritage: warm uplighting, no windows
        emis = vec3(1.0, 0.62, 0.3) * 0.42 * exp(-vUv.y / 5.0);
      } else if (kind == 9) { // DDP: perforated aluminium panels, point LEDs, uplit base
        vec2 q = vUv / 1.6; vec2 fq = fract(q) - 0.5;
        float aq = clamp(max(fwidth(q).x, fwidth(q).y) * 1.5 - 0.3, 0.0, 1.0);
        float dotOn = step(0.7, h12(floor(q) + floor(uTime * 0.2 + h12(floor(q)) * 3.0)));
        col = vec3(0.012, 0.013, 0.015) * moon + vec3(0.03, 0.032, 0.036) * exp(-max(vUv.y, 0.0) / 8.0);
        col += vec3(0.006) * (1.0 - smoothstep(0.0, 0.06, min(abs(fq.x), abs(fq.y)) )) * (1.0 - aq);
        emis = vec3(0.42, 0.46, 0.5) * mix(smoothstep(0.16, 0.05, length(fq)) * dotOn, 0.03, aq);
      }
    #endif
      if (H > 100.0 && kind != 7) emis += smoothstep(2.5, 0.0, H - vUv.y) * vec3(0.85, 0.92, 1.0) * 0.45; // crown band
      col += emis * uGlow;
      col += vec3(0.35, 0.2, 0.08) * 0.04 * exp(-max(vUv.y, 0.0) / 7.0); // street glow on lower facades
    }
    gl_FragColor = vec4(col, 1.0);
    ${OUT}
  }`

/** farBlock: cheap facade for the instanced far-field blocks (no glass reflection, no special kinds) */
export function buildingMaterial(
  s: SharedUniforms,
  fog = true,
  farBlock = false
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    fog,
    defines: farBlock ? { FAR_BLOCK: '' } : {},
    uniforms: { ...fogU(), uTime: s.uTime, uGlow: s.uGlow },
    vertexShader: BUILDING_VERT,
    fragmentShader: BUILDING_FRAG
  })
}

// ---------------------------------------------------------------- Han river
const WAVES = /* glsl */ `
  float waves(vec2 p){
    return vnoise(p * 0.045 + vec2(uTime * 0.04, uTime * 0.025)) * 0.6
         + vnoise(p * 0.13 + vec2(-uTime * 0.06, uTime * 0.05)) * 0.3
         + vnoise(p * 0.41 + vec2(uTime * 0.11, -uTime * 0.08)) * 0.1;
  }
`

/** cheap water (quality 'low' / terrain venues): animated normals + fresnel sky + glints */
export function waterMaterial(s: SharedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    fog: true,
    uniforms: { ...fogU(), uTime: s.uTime },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      #include <fog_pars_vertex>
      void main(){
        vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vW;
      #include <fog_pars_fragment>
      ${NOISE}
      ${WAVES}
      void main(){
        vec2 p = vW.xz;
        float dist = length(cameraPosition - vW);
        float k = 2.2 * clamp(1.0 - dist / 3000.0, 0.15, 1.0);
        float e = 0.6, h0 = waves(p);
        vec3 N = normalize(vec3(-(waves(p + vec2(e, 0.)) - h0) / e * k, 1.0, -(waves(p + vec2(0., e)) - h0) / e * k));
        vec3 V = normalize(cameraPosition - vW);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 col = vec3(0.001, 0.002, 0.004) + envColor(reflect(-V, N)) * fres * 0.45;
        float gli = vnoise(p * 0.8 + uTime * 0.5) * vnoise(p * 1.3 - uTime * 0.4);
        col += vec3(1.0, 0.78, 0.5) * pow(gli, 8.0) * 1.5 * fres;
        gl_FragColor = vec4(col, 1.0);
        ${OUT}
      }`
  })
}

/**
 * Planar-reflection river (quality 'high'): shader for three's Reflector. Reflects everything in the scene
 * (bridges, city lights, drones), distorted by ripples and smeared along the view like a real river at night.
 */
export const reflectiveWaterShader = {
  name: 'VenueReflectiveWater',
  uniforms: {
    ...THREE.UniformsLib.fog,
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uTime: { value: 0 }
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv; varying vec3 vW;
    #include <fog_pars_vertex>
    void main(){
      vUv = textureMatrix * vec4(position, 1.0);
      vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
      vec4 mvPosition = viewMatrix * w;
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime;
    varying vec4 vUv; varying vec3 vW;
    #include <fog_pars_fragment>
    ${NOISE}
    ${WAVES}
    void main(){
      vec2 p = vW.xz;
      float dist = length(cameraPosition - vW);
      float k = 2.0 * clamp(1.0 - dist / 3500.0, 0.2, 1.0);
      float e = 0.6, h0 = waves(p);
      vec2 slope = vec2(waves(p + vec2(e, 0.)) - h0, waves(p + vec2(0., e)) - h0) / e;
      vec3 N = normalize(vec3(-slope.x * k, 1.0, -slope.y * k));
      vec3 V = normalize(cameraPosition - vW);
      float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
      vec2 off = slope * k * 0.012;
      // ripples stretch every reflection into a streak hanging from its mirror point toward the viewer:
      // gather from points nearer the horizon (texture v grows toward it on the water plane)
      float len = 0.05 * (1.0 - 0.6 * fres);
      vec3 refl = vec3(0.0);
      float wsum = 0.0;
      for (int i = 0; i < 8; i++) {
        float t = float(i) / 7.0;
        float wt = 1.0 - 0.8 * t;
        vec4 q = vUv;
        q.xy += (off * (1.0 + 2.0 * t) + vec2(0.0, t * len)) * q.w;
        refl += texture2DProj(tDiffuse, q).rgb * wt;
        wsum += wt;
      }
      refl /= wsum;
      vec3 col = vec3(0.0012, 0.0022, 0.004) + refl * (0.35 + 0.5 * fres);
      gl_FragColor = vec4(col, 1.0);
      ${OUT}
    }`
}

// ---------------------------------------------------------------- near ground: landcover texture (R green, G water)
export function groundMaterial(
  s: SharedUniforms,
  land: THREE.Texture,
  radius: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    fog: true,
    polygonOffset: true,
    polygonOffsetFactor: 4,
    polygonOffsetUnits: 4,
    uniforms: { ...fogU(), uTime: s.uTime, uLand: { value: land }, uR: { value: radius } },
    vertexShader: /* glsl */ `
      varying vec3 vL; varying vec3 vN;
      #include <fog_pars_vertex>
      void main(){
        vL = position; vN = normal;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uLand; uniform float uR;
      varying vec3 vL; varying vec3 vN;
      #include <fog_pars_fragment>
      ${NOISE}
      void main(){
        float r = length(vL.xz);
        if (r > uR) discard; // the shared far field takes over beyond the baked radius
        float moon = 0.6 + 0.4 * max(dot(normalize(vN), normalize(MOON)), 0.0);
        vec4 lc = texture2D(uLand, (vL.xz + uR) / (2.0 * uR));
        vec3 col = mix(vec3(0.004, 0.0036, 0.004), vec3(0.0012, 0.0035, 0.002), lc.r) * moon;
        col += vec3(0.006, 0.0035, 0.0015) * (1.0 - lc.r) * (1.0 - lc.g) * (0.35 + 0.65 * vnoise(vL.xz * 0.02));
        gl_FragColor = vec4(col, 1.0);
        ${OUT}
      }`
  })
}

// ---------------------------------------------------------------- far field ground: DEM mountains + city-light carpet
// raster: R lit floor-area density, G major roads, B 255 water / 150 forest / 80 park (far frame, north row first)
export function farGroundMaterial(
  s: SharedUniforms,
  raster: THREE.Texture,
  o: { half: number; farOrigin: THREE.Vector2; innerR: number }
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    fog: true,
    uniforms: {
      ...fogU(),
      uTime: s.uTime,
      uGlow: s.uGlow,
      uFar: { value: raster },
      uHalf: { value: o.half },
      uFarOrigin: { value: o.farOrigin },
      uInner: { value: o.innerR }
    },
    vertexShader: /* glsl */ `
      varying vec3 vL; varying vec3 vN; varying vec3 vW;
      #include <fog_pars_vertex>
      void main(){
        vL = position; vN = normal;
        vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uFar; uniform float uHalf; uniform vec2 uFarOrigin; uniform float uInner; uniform float uGlow; uniform float uTime;
      varying vec3 vL; varying vec3 vN; varying vec3 vW;
      #include <fog_pars_fragment>
      ${NOISE}
      void main(){
        if (length(vL.xz) < uInner) discard; // the detailed venue covers the inside
        vec2 fp = vL.xz - uFarOrigin;
        vec3 t = texture2D(uFar, (fp + uHalf) / (2.0 * uHalf)).rgb;
        float water = smoothstep(0.85, 0.95, t.b);
        float forest = smoothstep(0.5, 0.6, t.b) * (1.0 - water);
        float park = smoothstep(0.25, 0.35, t.b) * (1.0 - forest - water);
        vec3 n = normalize(vN);
        float moon = 0.5 + 0.5 * max(dot(n, normalize(MOON)), 0.0);
        vec3 col = mix(vec3(0.0035, 0.0032, 0.0036), vec3(0.0010, 0.0018, 0.0012), max(forest, park * 0.7)) * moon;
        vec3 V = normalize(cameraPosition - vW);
        float fres = 0.02 + 0.98 * pow(1.0 - max(V.y, 0.0), 5.0);
        col = mix(col, vec3(0.001, 0.002, 0.004) + envColor(reflect(-V, vec3(0.0, 1.0, 0.0))) * fres * 0.5, water);
        // city-light carpet: one light per 9 m cell with probability from the lit floor-area density
        float dens = t.r * (1.0 - water) * (1.0 - forest);
        vec2 p = fp / 9.0; vec2 c = floor(p); vec2 f = fract(p) - 0.5;
        float on = step(1.0 - dens * 0.4, h12(c));
        float light = on * smoothstep(0.32, 0.0, length(f));
        vec2 fw = fwidth(p);
        light = mix(light, dens * 0.4 * 0.12, clamp(max(fw.x, fw.y) * 1.5 - 0.3, 0.0, 1.0));
        vec3 lc = mix(vec3(1.0, 0.58, 0.26), vec3(0.85, 0.9, 1.0), step(0.55, h12(c + 3.1)));
        col += (light * 0.42 * lc + dens * vec3(0.006, 0.0035, 0.0016) + t.g * vec3(1.0, 0.55, 0.22) * 0.07 * (1.0 - water)) * uGlow;
        gl_FragColor = vec4(col, 1.0);
        ${OUT}
      }`
  })
}

// ---------------------------------------------------------------- trees (instanced canopies)
export function treeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    fog: true,
    uniforms: { ...fogU() },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying float vY; varying vec3 vW; varying float vSeed;
      #include <fog_pars_vertex>
      void main(){
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vW = w.xyz; vY = position.y;
        vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vSeed = fract(instanceMatrix[3].x * 0.137 + instanceMatrix[3].z * 0.071);
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vN; varying float vY; varying vec3 vW; varying float vSeed;
      #include <fog_pars_fragment>
      ${NOISE}
      void main(){
        vec3 n = normalize(vN);
        vec3 V = normalize(cameraPosition - vW);
        vec3 col = mix(vec3(0.0016, 0.0036, 0.0018), vec3(0.0024, 0.0042, 0.0016), vSeed);
        col *= (0.6 + 0.4 * max(dot(n, normalize(MOON)), 0.0)) * (0.45 + 1.1 * vnoise(vW.xz * 0.9 + vW.y * 0.7));
        col += vec3(0.020, 0.013, 0.005) * smoothstep(0.2, -1.0, vY) * 0.5;    // street light from below
        col += vec3(0.004, 0.005, 0.008) * pow(1.0 - abs(dot(n, V)), 3.0);      // rim against the sky glow
        gl_FragColor = vec4(col, 1.0);
        ${OUT}
      }`
  })
}

// ---------------------------------------------------------------- roads: sodium glow, lamp pools, head/tail-light streams
// aRoad = (metres along, side -1..1, class, seed)
export function roadMaterial(s: SharedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    fog: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: { ...fogU(), uTime: s.uTime, uGlow: s.uGlow },
    vertexShader: /* glsl */ `
      attribute vec4 aRoad; varying vec4 vRoad;
      #include <fog_pars_vertex>
      void main(){
        vRoad = aRoad;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uGlow; varying vec4 vRoad;
      #include <fog_pars_fragment>
      ${NOISE}
      void main(){
        float side = vRoad.y, w = abs(side); int cls = int(vRoad.z + 0.5); float seed = vRoad.w;
        vec3 col = vec3(0.010, 0.0068, 0.0045) * (1.0 - 0.5 * w);
        // pools of light under the street lamps (every 32 m along both kerbs)
        float pool = exp(-pow((fract(vRoad.x / 32.0 + 0.5) - 0.5) * 32.0 / 9.0, 2.0)) * smoothstep(0.2, 1.0, w);
        col += vec3(1.0, 0.6, 0.28) * 0.045 * pool * step(float(cls), 2.5);
        col += vec3(0.9, 0.5, 0.2) * 0.03 * smoothstep(0.75, 1.0, w);
        if (cls < 4) {
          float lane = side < 0.0 ? 1.0 : -1.0;
          float speed = cls == 0 ? 0.75 : 0.45;               // cells per second (cell = 25 m)
          float dens = cls == 0 ? 0.55 : cls == 1 ? 0.4 : 0.22;
          float sCell = vRoad.x / 25.0 + uTime * speed * lane + seed * 17.0 + (lane > 0.0 ? 0.0 : 0.5);
          float cell = floor(sCell), f = fract(sCell);
          float has = step(1.0 - dens, h12(vec2(cell, seed * 31.0 + lane)));
          float car = smoothstep(0.0, 0.02, f) * smoothstep(0.17, 0.13, f) * has;
          float inLane = max(smoothstep(0.08, 0.0, abs(w - 0.32)), smoothstep(0.08, 0.0, abs(w - 0.62)));
          float aa = clamp(fwidth(sCell) * 2.0 - 0.3, 0.0, 1.0);
          car = mix(car, dens * 0.12, aa) * inLane;
          col += car * (lane > 0.0 ? vec3(1.0, 0.9, 0.75) * 0.5 : vec3(1.0, 0.08, 0.04) * 0.6) * uGlow;
        }
        gl_FragColor = vec4(col, 1.0);
        ${OUT}
      }`
  })
}

// ---------------------------------------------------------------- point lights (street, bridge strings, aviation)
// aColor (rgb, luminance <= 0.5), aSize (glow diameter m), aBlink = (Hz, phase); Hz 0 = steady.
// The sprite carries its own soft halo so lights read as glowing without triggering Bloom.
const POINT_VERT_HEAD = /* glsl */ `
  attribute vec3 aColor; attribute float aSize; attribute vec2 aBlink;
  uniform float uTime; uniform float uScale; uniform float uGlow;
  varying vec3 vColor;
  #include <fog_pars_vertex>
  float blink(){
    if (aBlink.x <= 0.0) return 1.0;
    float ph = fract(uTime * aBlink.x + aBlink.y);
    return smoothstep(0.0, 0.03, ph) * smoothstep(0.3, 0.15, ph);
  }
`
export function lightsMaterial(s: SharedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    fog: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { ...fogU(), uTime: s.uTime, uScale: s.uScale, uGlow: s.uGlow },
    vertexShader: /* glsl */ `
      ${POINT_VERT_HEAD}
      void main(){
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float px = aSize * uScale / max(-mvPosition.z, 0.1) * 2.2;
        gl_PointSize = clamp(px, 2.0, 40.0);
        vColor = aColor * blink() * uGlow * clamp(px / 3.0, 0.25, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      #include <fog_pars_fragment>
      void main(){
        vec2 c = gl_PointCoord - 0.5;
        float d2 = dot(c, c) * 4.0;
        float a = exp(-d2 * 30.0) + 0.16 * exp(-d2 * 5.0);
        if (a < 0.01) discard;
        gl_FragColor = vec4(vColor * a, 1.0);
        ${ADDITIVE_FOG}
      }`
  })
}

/**
 * Cheap river reflections (quality 'low'): each light re-projected to where its mirror image meets the water
 * plane for the current camera, drawn as a downward shimmering streak (water mask = land G channel).
 */
export function lightReflectionMaterial(
  s: SharedUniforms,
  land: THREE.Texture,
  radius: number,
  waterY: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    fog: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      ...fogU(),
      uTime: s.uTime,
      uScale: s.uScale,
      uGlow: s.uGlow,
      uLand: { value: land },
      uR: { value: radius },
      uWaterY: { value: waterY }
    },
    vertexShader: /* glsl */ `
      ${POINT_VERT_HEAD}
      uniform sampler2D uLand; uniform float uR; uniform float uWaterY;
      varying float vPhase;
      void main(){
        vec3 L = (modelMatrix * vec4(position, 1.0)).xyz;
        vec3 O = (modelMatrix * vec4(0.0, uWaterY, 0.0, 1.0)).xyz; // venue origin at water level (world)
        float h = L.y - O.y;
        if (h < 0.5 || cameraPosition.y <= O.y + 0.2) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        vec3 M = vec3(L.x, O.y - h, L.z);
        float t = (cameraPosition.y - O.y) / (cameraPosition.y - M.y);
        vec3 P = cameraPosition + (M - cameraPosition) * t;
        P.y = O.y + 0.1;
        float wet = texture2D(uLand, (P.xz - O.xz + uR) / (2.0 * uR)).g;
        if (wet < 0.4) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } // only over the river
        vec4 mvPosition = viewMatrix * vec4(P, 1.0);
        float px = aSize * uScale / max(-mvPosition.z, 0.1);
        gl_PointSize = clamp(px * 10.0, 3.0, 128.0); // ripples stretch reflections into tall streaks
        vColor = aColor * blink() * uGlow * 0.1 * smoothstep(0.4, 0.9, wet) * clamp(px / 1.5, 0.2, 1.0);
        vPhase = fract(position.x * 0.137 + position.z * 0.071);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vColor; varying float vPhase;
      #include <fog_pars_fragment>
      void main(){
        vec2 c = gl_PointCoord - 0.5;                     // y grows downward: keep the half below the image point
        float a = exp(-(c.x * c.x * 700.0 + c.y * c.y * 6.0)) * smoothstep(-0.04, 0.04, c.y);
        a *= 0.5 + 0.5 * sin(c.y * 60.0 - uTime * 2.5 + vPhase * 40.0);  // ripple breaks along the streak
        if (a < 0.02) discard;
        gl_FragColor = vec4(vColor * a, 1.0);
        ${ADDITIVE_FOG}
      }`
  })
}

// ---------------------------------------------------------------- 달빛무지개분수: animated rainbow jets
// position = nozzle (deck edge), aJet = (outward x, outward z, phase, hue)
export function fountainMaterial(s: SharedUniforms, deckY: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    fog: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { ...fogU(), uTime: s.uTime, uScale: s.uScale, uDeck: { value: deckY } },
    vertexShader: /* glsl */ `
      attribute vec4 aJet;
      uniform float uTime; uniform float uScale; uniform float uDeck;
      varying vec3 vColor;
      #include <fog_pars_vertex>
      vec3 hue(float h){ return clamp(abs(mod(h*6.0+vec3(0.,4.,2.),6.0)-3.0)-1.0, 0.0, 1.0); }
      void main(){
        float t = fract(uTime * 0.28 + aJet.z);
        float reach = 20.0 + 6.0 * sin(uTime * 0.4 + aJet.w * 6.28);
        vec3 p = position + vec3(aJet.x, 0.0, aJet.y) * reach * t;
        p.y += 3.0 * t - (uDeck + 3.0) * t * t;             // lands on the water (y=0) at t=1
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        float px = 0.8 * uScale / max(-mvPosition.z, 0.1);
        gl_PointSize = clamp(px, 1.0, 16.0);
        vColor = hue(fract(aJet.w + uTime * 0.08)) * 0.5 * (1.0 - t * 0.6) * clamp(px, 0.3, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      #include <fog_pars_fragment>
      void main(){
        vec2 c = gl_PointCoord - 0.5;
        float a = exp(-dot(c, c) * 14.0);
        gl_FragColor = vec4(vColor * a, 1.0);
        ${ADDITIVE_FOG}
      }`
  })
}

// ---------------------------------------------------------------- sky dome: city-glow horizon (drawn at the far plane)
export function skyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main(){
        vDir = position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(vec3(${HORIZON.r}, ${HORIZON.g}, ${HORIZON.b}), vec3(0.012, 0.009, 0.016), smoothstep(-0.02, 0.12, h));
        col = mix(col, vec3(${ZENITH.r}, ${ZENITH.g}, ${ZENITH.b}), smoothstep(0.08, 0.55, h));
        col = mix(col, vec3(0.003, 0.003, 0.004), smoothstep(0.0, -0.08, h));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
}
