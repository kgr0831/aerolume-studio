// Night-look shader materials for venues. All share uTime/uScale uniform objects so one update drives them.
import * as THREE from 'three'

export interface SharedUniforms {
  uTime: THREE.IUniform<number>
  /** pixels per metre at 1 m distance = drawingBufferHeight / (2 tan(fov/2)) */
  uScale: THREE.IUniform<number>
}

const fogU = (): Record<string, THREE.IUniform> => THREE.UniformsUtils.clone(THREE.UniformsLib.fog)

const NOISE = /* glsl */ `
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(h12(i), h12(i+vec2(1.,0.)), u.x), mix(h12(i+vec2(0.,1.)), h12(i+vec2(1.,1.)), u.x), u.y); }
vec3 hue(float h){ return clamp(abs(mod(h*6.0+vec3(0.,4.,2.),6.0)-3.0)-1.0, 0.0, 1.0); }
const vec3 MOON = vec3(-0.35, 0.55, -0.75);
`
const OUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
`
// additive lights fade to black in fog instead of towards the fog colour
const ADDITIVE_FOG = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float ff = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  #else
    float ff = smoothstep(fogNear, fogFar, vFogDepth);
  #endif
  gl_FragColor.rgb *= 1.0 - ff * 0.8;
#endif
`

// ---------------------------------------------------------------- buildings (procedural window grid)
// attributes: uv = (metres along facade, metres above base), aInfo = (seed, kind, building height)
export function buildingMaterial(s: SharedUniforms, fog = true): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    fog,
    uniforms: { ...fogU(), uTime: s.uTime },
    vertexShader: /* glsl */ `
      attribute vec3 aInfo;
      varying vec3 vInfo; varying vec2 vUv; varying vec3 vN;
      #include <fog_pars_vertex>
      void main(){
        vInfo = aInfo; vUv = uv; vN = normalize(mat3(modelMatrix) * normal);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vInfo; varying vec2 vUv; varying vec3 vN;
      #include <fog_pars_fragment>
      ${NOISE}
      void main(){
        float seed = vInfo.x; int kind = int(vInfo.y + 0.5); float H = vInfo.z;
        vec3 n = normalize(vN);
        float moon = 0.55 + 0.45 * max(dot(n, normalize(MOON)), 0.0);
        vec3 col;
        if (n.y > 0.7) {
          col = vec3(0.004, 0.0045, 0.006) * moon;
        } else {
          float floorH = 3.0, colW = 3.0, lit = 0.34, ww = 0.62, wh = 0.52, cool = 0.25, gain = 1.0;
          vec3 wall = vec3(0.0055, 0.0062, 0.0085);
          if (kind == 1) { floorH = 3.8; colW = 1.7; lit = 0.30; ww = 0.86; wh = 0.66; cool = 0.65; wall = vec3(0.0045, 0.006, 0.009); }
          else if (kind == 2) { floorH = 4.5; colW = 2.2; lit = 0.9; ww = 0.92; wh = 0.8; cool = 0.0; gain = 1.3; wall = vec3(0.015, 0.01, 0.006); }
          else if (kind == 3) { floorH = 4.0; colW = 4.0; lit = 0.05; }
          else if (kind == 4) { floorH = 4.2; colW = 1.4; lit = 0.55; ww = 0.9; wh = 0.7; cool = 0.9; wall = vec3(0.008, 0.01, 0.014); }
          else if (kind == 5) { floorH = 3.6; colW = 1.3; lit = 0.5; ww = 0.85; wh = 0.6; cool = 0.0; lit = 0.35; wall = vec3(0.03, 0.02, 0.007); }
          lit *= 0.55 + 0.9 * fract(seed * 7.31);
          col = wall * moon;
          vec2 g = vec2(vUv.x / colW, vUv.y / floorH);
          vec2 cell = floor(g); vec2 f = fract(g) - 0.5;
          float r = h12(cell + seed * 97.3);
          float r2 = h12(cell * 1.37 + floor(uTime / 45.0 + seed * 13.0)); // a few windows change every ~45 s
          float on = step(r, lit) * step(0.04, r2) + step(0.985, r2) * step(r, lit * 1.6);
          if (cell.y == 0.0 && (kind == 1 || (kind == 0 && H < 25.0))) { // storefronts: wide, mostly lit panes
            on = step(r, kind == 1 ? 0.8 : 0.45); ww = 0.92; wh = 0.7;
          }
          float win = step(abs(f.x), ww * 0.5) * step(abs(f.y), wh * 0.5) * step(0.0, vUv.y);
          vec3 warmC = vec3(1.0, 0.70, 0.40), coolC = vec3(0.72, 0.84, 1.0);
          vec3 wc = mix(warmC, coolC, step(1.0 - cool, h12(cell.yx + seed * 11.7))) * (0.45 + 0.75 * h12(cell * 1.91 + seed));
          vec2 fw = fwidth(g);
          float aa = clamp(max(fw.x, fw.y) * 1.2 - 0.25, 0.0, 1.0); // sub-pixel windows -> average glow (no moire)
          float mottle = 0.2 + 1.6 * vnoise(g / vec2(5.0, 2.5) + seed * 53.0); // keeps far facades from reading as flat grey
          vec3 emis = mix(win * on * wc, vec3(lit * ww * wh * 0.25 * mottle) * mix(warmC, coolC, cool), aa) * gain;
          if (kind == 6) {        // LED media mesh (세빛섬, DDP): dot grid, slow colour waves, dim metal panels
            vec2 q = vUv / 1.2; vec2 fq = fract(q) - 0.5;
            float aq = clamp(max(fwidth(q).x, fwidth(q).y) * 1.5 - 0.3, 0.0, 1.0);
            float dots = mix(smoothstep(0.24, 0.1, length(fq)), 0.12, aq);
            float wave = 0.5 + 0.5 * sin(vUv.x * 0.05 - uTime * 0.5 + vUv.y * 0.08);
            emis = hue(fract(vUv.x * 0.002 + vUv.y * 0.003 + uTime * 0.02 + seed)) * dots * (0.2 + 0.9 * wave)
                 + vec3(0.012, 0.013, 0.016);
          } else if (kind == 7) { // floodlit tower (N서울타워)
            float t = clamp(vUv.y / max(H, 1.0), 0.0, 1.0);
            emis = mix(vec3(0.15, 0.25, 1.0), vec3(0.75, 0.35, 1.0), t) * (0.55 + 0.15 * sin(uTime * 0.2));
            emis += step(abs(vUv.y - 134.0), 9.0) * step(0.5, fract(vUv.x / 2.0)) * warmC * 1.3;
          } else if (kind == 8) { // heritage: warm uplighting, no windows
            emis = vec3(1.0, 0.62, 0.3) * 0.55 * exp(-vUv.y / 5.0);
          }
          if (H > 100.0 && kind != 7) emis += smoothstep(2.5, 0.0, H - vUv.y) * vec3(0.85, 0.92, 1.0) * 1.4; // crown band
          col += emis;
          col += vec3(0.35, 0.2, 0.08) * 0.04 * exp(-vUv.y / 7.0); // street glow on lower facades
        }
        gl_FragColor = vec4(col, 1.0);
        ${OUT}
      }`
  })
}

// ---------------------------------------------------------------- Han river: animated normals + fresnel sky + glints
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
      float waves(vec2 p){
        return vnoise(p * 0.045 + vec2(uTime * 0.04, uTime * 0.025)) * 0.6
             + vnoise(p * 0.13 + vec2(-uTime * 0.06, uTime * 0.05)) * 0.3
             + vnoise(p * 0.41 + vec2(uTime * 0.11, -uTime * 0.08)) * 0.1;
      }
      void main(){
        vec2 p = vW.xz;
        float dist = length(cameraPosition - vW);
        float k = 2.2 * clamp(1.0 - dist / 3000.0, 0.15, 1.0);
        float e = 0.6, h0 = waves(p);
        vec3 N = normalize(vec3(-(waves(p + vec2(e, 0.)) - h0) / e * k, 1.0, -(waves(p + vec2(0., e)) - h0) / e * k));
        vec3 V = normalize(cameraPosition - vW);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 R = reflect(-V, N);
        vec3 sky = mix(vec3(0.05, 0.034, 0.045), vec3(0.002, 0.003, 0.008), smoothstep(0.0, 0.4, R.y));
        vec3 col = vec3(0.001, 0.002, 0.004) + sky * fres * 0.45;
        float gli = vnoise(p * 0.8 + uTime * 0.5) * vnoise(p * 1.3 - uTime * 0.4);
        col += vec3(1.0, 0.78, 0.5) * pow(gli, 8.0) * 3.0 * fres;
        gl_FragColor = vec4(col, 1.0);
        ${OUT}
      }`
  })
}

// ---------------------------------------------------------------- ground: landcover texture (R green, G water), far city lights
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
        float moon = 0.6 + 0.4 * max(dot(normalize(vN), normalize(MOON)), 0.0);
        vec3 col;
        if (r < uR) {
          vec4 lc = texture2D(uLand, (vL.xz + uR) / (2.0 * uR));
          col = mix(vec3(0.004, 0.0036, 0.004), vec3(0.0012, 0.0035, 0.002), lc.r) * moon;
          col += vec3(0.006, 0.0035, 0.0015) * (1.0 - lc.r) * (1.0 - lc.g) * (0.35 + 0.65 * vnoise(vL.xz * 0.02));
        } else {
          col = vec3(0.003, 0.0028, 0.0035);
        }
        // procedural far city beyond the baked radius (and as haze under it near the edge)
        float edge = smoothstep(uR * 0.9, uR * 1.02, r);
        vec2 p = vL.xz / 16.0; vec2 c = floor(p); vec2 f = fract(p) - 0.5;
        float density = 0.03 + 0.12 * smoothstep(0.3, 0.8, vnoise(vL.xz * 0.0011));
        float on = step(1.0 - density, h12(c));
        float light = on * smoothstep(0.28, 0.0, length(f));
        vec2 fw = fwidth(p);
        light = mix(light, density * 0.2, clamp(max(fw.x, fw.y) * 1.5 - 0.3, 0.0, 1.0));
        col += edge * light * mix(vec3(1.0, 0.55, 0.22), vec3(0.85, 0.9, 1.0), step(0.6, h12(c + 3.1))) * 1.3;
        gl_FragColor = vec4(col, 1.0);
        ${OUT}
      }`
  })
}

// ---------------------------------------------------------------- roads: sodium glow + head/tail-light streams
// aRoad = (metres along, side -1..1, class, seed)
export function roadMaterial(s: SharedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    fog: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: { ...fogU(), uTime: s.uTime },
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
      uniform float uTime; varying vec4 vRoad;
      #include <fog_pars_fragment>
      ${NOISE}
      void main(){
        float side = vRoad.y, w = abs(side); int cls = int(vRoad.z + 0.5); float seed = vRoad.w;
        vec3 col = vec3(0.012, 0.008, 0.005) * (1.0 - 0.5 * w);
        col += vec3(0.9, 0.5, 0.2) * 0.05 * smoothstep(0.75, 1.0, w);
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
          col += car * (lane > 0.0 ? vec3(1.0, 0.9, 0.75) * 1.6 : vec3(1.0, 0.08, 0.04) * 1.5);
        }
        gl_FragColor = vec4(col, 1.0);
        ${OUT}
      }`
  })
}

// ---------------------------------------------------------------- point lights (street, bridge strings, aviation)
// aColor (HDR rgb), aSize (glow diameter m), aBlink = (Hz, phase); Hz 0 = steady
const POINT_VERT_HEAD = /* glsl */ `
  attribute vec3 aColor; attribute float aSize; attribute vec2 aBlink;
  uniform float uTime; uniform float uScale;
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
    uniforms: { ...fogU(), uTime: s.uTime, uScale: s.uScale },
    vertexShader: /* glsl */ `
      ${POINT_VERT_HEAD}
      void main(){
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float px = aSize * uScale / max(-mvPosition.z, 0.1);
        gl_PointSize = clamp(px, 1.5, 28.0);
        vColor = aColor * blink() * clamp(px / 1.5, 0.2, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      #include <fog_pars_fragment>
      void main(){
        vec2 c = gl_PointCoord - 0.5;
        float a = exp(-dot(c, c) * 16.0);
        if (a < 0.02) discard;
        gl_FragColor = vec4(vColor * a, 1.0);
        ${ADDITIVE_FOG}
      }`
  })
}

/**
 * Reflections of the same light points in the river: each light is re-projected to where its mirror image
 * meets the water plane for the current camera and drawn as a vertical shimmering streak (water mask = land G).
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
        vColor = aColor * blink() * 0.1 * smoothstep(0.4, 0.9, wet) * clamp(px / 1.5, 0.2, 1.0);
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
        vColor = hue(fract(aJet.w + uTime * 0.08)) * 1.1 * (1.0 - t * 0.6) * clamp(px, 0.3, 1.0);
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

// ---------------------------------------------------------------- sky dome: city-glow horizon, faint stars (drawn at far plane)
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
        vec3 col = mix(vec3(0.04, 0.026, 0.036), vec3(0.0015, 0.0025, 0.007), smoothstep(-0.02, 0.45, h));
        col = mix(col, vec3(0.003, 0.003, 0.004), smoothstep(0.0, -0.08, h));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
}
