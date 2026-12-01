// Volumetric scattering of the drone light in Seoul's night haze. For every pixel the view ray from the camera to
// the scene depth is integrated against each swarm (soft area light, SHOW_LIGHTS) in closed form:
//   ∫ dt / (|o + t·d − p|² + r²) = [atan((t − t0)/a)]₀^tMax / a,  a² = h² + r²  (h = ray-to-swarm distance)
// (times the extinction from the swarm to the ray), so the glow is depth-correct, occluded by buildings in front of it, and costs 4 atan pairs per pixel.
import * as THREE from 'three'
import { BlendFunction, Effect, EffectAttribute } from 'postprocessing'
import { SHOW_LIGHTS } from '@renderer/core/geo/materials'

const FRAG = /* glsl */ `
uniform mat4 uProjInv; uniform mat4 uCamWorld; uniform float uDensity;
uniform vec4 uShowPos[4]; uniform vec3 uShowCol[4];
void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor){
  vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  vec3 dv = normalize(v.xyz / v.w);
  float tMax = depth >= 0.99999 ? 8000.0 : min(getViewZ(depth) / dv.z, 8000.0);
  vec3 ro = uCamWorld[3].xyz, rd = normalize(mat3(uCamWorld) * dv);
  vec3 s = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec3 c = uShowCol[i];
    if (c.x + c.y + c.z <= 0.0) continue;
    vec3 op = uShowPos[i].xyz - ro;
    float t0 = dot(op, rd);
    float h = sqrt(max(dot(op, op) - t0 * t0, 0.0));
    float a = sqrt(h * h + 0.6 * uShowPos[i].w * uShowPos[i].w);
    // extinction on the way from the swarm to the ray (urban night haze, ~1 km visibility) keeps the glow local
    s += c * (atan((tMax - t0) / a) - atan(-t0 / a)) / a * exp(-h / 260.0);
  }
  outputColor = vec4(s * uDensity, 1.0);
}`

export class ShowHazeEffect extends Effect {
  constructor(private cam: THREE.Camera, density = 3e-4) {
    super('ShowHazeEffect', FRAG, {
      attributes: EffectAttribute.DEPTH,
      blendFunction: BlendFunction.ADD,
      uniforms: new Map<string, THREE.Uniform>([
        ['uProjInv', new THREE.Uniform(new THREE.Matrix4())],
        ['uCamWorld', new THREE.Uniform(new THREE.Matrix4())],
        ['uDensity', new THREE.Uniform(density)],
        ['uShowPos', SHOW_LIGHTS.uShowPos as THREE.Uniform],
        ['uShowCol', SHOW_LIGHTS.uShowCol as THREE.Uniform]
      ])
    })
  }
  set density(v: number) {
    this.uniforms.get('uDensity')!.value = v
  }
  update(): void {
    this.uniforms.get('uProjInv')!.value.copy(this.cam.projectionMatrixInverse)
    this.uniforms.get('uCamWorld')!.value.copy(this.cam.matrixWorld)
  }
}
