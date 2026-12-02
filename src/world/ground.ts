import * as THREE from 'three';

import { LIFE_GLSL, LIGHT_GLSL, Shared, TRAIL_GLSL } from './light';
import { heightAt } from './terrain';

// The ground under the grass: dark and shaded up close where the blades stand thick, and the
// meadow's own color far off, where the blades have thinned away and only the ground carries it.

const vertexShader = `
varying vec3 vWorld;
varying vec3 vNormal;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const fragmentShader = `
uniform vec3 uBase;
uniform vec3 uTip;
uniform vec3 uPressed;
uniform vec3 uWorn;
varying vec3 vWorld;
varying vec3 vNormal;
${LIGHT_GLSL}
${TRAIL_GLSL}
${LIFE_GLSL}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

void main() {
  float d = distance(vWorld, uCam);
  vec3 col = mix(uBase * 0.8, mix(uBase, uTip, 0.5), smoothstep(6.0, 40.0, d));
  float patchy = sin(vWorld.x * 0.21 + sin(vWorld.z * 0.13) * 2.0) * sin(vWorld.z * 0.17 + 1.7);
  col *= 0.92 + patchy * 0.08;
  vec4 tr = trailAt(vWorld.xz);
  col = mix(col, uPressed * 0.8, smoothstep(0.1, 0.8, tr.r) * 0.7);
  // packed earth where a path has worn through: mottled, darker in the ruts, ragged at the edge
  float grain = noise(vWorld.xz * 3.0) * 0.6 + noise(vWorld.xz * 11.0) * 0.4;
  float worn = smoothstep(0.35, 1.0, tr.a + (grain - 0.5) * 0.3);
  vec3 earth = uWorn * (0.78 + grain * 0.3) * mix(1.0, 0.88, smoothstep(1.1, 1.5, tr.a));
  col = mix(col, earth, worn);
  col = slopeShade(col, normalize(vNormal));
  // lit like the blades on it, which face the sun more than the ground does
  vec3 n = normalize(normalize(vNormal) + uSunDir * 0.7);
  gl_FragColor = vec4(fogged(drained(lit(col, n), lifeAt(vWorld.xz)), vWorld), 1.0);
}
`;

/** Makes the rolling ground, `size` meters across. */
export const makeGround = (size: number, shared: Shared): THREE.Mesh => {
  const geometry = new THREE.PlaneGeometry(size, size, 300, 300);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    position.setY(i, heightAt(position.getX(i), position.getZ(i)));
  }
  geometry.computeVertexNormals();
  const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...shared } });
  return new THREE.Mesh(geometry, material);
};
