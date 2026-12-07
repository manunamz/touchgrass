import * as THREE from 'three';

import { LIFE_GLSL, LIGHT_GLSL, Shared, TRAIL_GLSL } from './light';
import { heightAt } from './terrain';

// The ground under the grass: dark and shaded up close where the blades stand thick, and the
// meadow's own color far off, where the blades have thinned away and only the ground carries it.
// In snow it is the snow itself: the trail map's pressing becomes how deep it is pushed in, and
// the slope of that depth tilts the light, so every print has a lit rim and a blue shadowed side.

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
uniform float uSnow;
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

// a depth of 1 on the trail map sinks the snow this many meters, for its shading
const float SINK = 0.2;

// how deep the snow is pressed, softened over a few texels: a slope taken straight off the
// map would step texel by texel
float depth(vec2 xz) {
  const float b = 0.07;
  return 0.25 * (trailAt(xz + vec2(b, b)).r + trailAt(xz + vec2(-b, b)).r
               + trailAt(xz + vec2(b, -b)).r + trailAt(xz + vec2(-b, -b)).r);
}

vec3 snow() {
  vec4 tr = trailAt(vWorld.xz);
  float e = 0.1;
  float dx = depth(vWorld.xz + vec2(e, 0.0)) - depth(vWorld.xz - vec2(e, 0.0));
  float dz = depth(vWorld.xz + vec2(0.0, e)) - depth(vWorld.xz - vec2(0.0, e));
  // the snow's height is the ground less the pressing, so its normal leans away from the deep part
  vec3 n = normalize(normalize(vNormal) + vec3(dx, 0.0, dz) * SINK / (2.0 * e));
  float grain = noise(vWorld.xz * 2.0) * 0.6 + noise(vWorld.xz * 9.0) * 0.4;
  vec3 col = vec3(0.93, 0.95, 0.99) * (0.96 + grain * 0.06);
  // pressed snow is packed and shaded blue in its hollow; a well-trodden path goes grey
  float pressed = smoothstep(0.1, 0.9, tr.r);
  col = mix(col, vec3(0.7, 0.78, 0.93), pressed * 0.55);
  col = mix(col, vec3(0.7, 0.72, 0.76), smoothstep(0.35, 1.2, tr.a + (grain - 0.5) * 0.3) * 0.6);
  // a low sun barely reaches flat ground, but snow catches what light there is
  col = lit(col * (0.9 + max(0.0, 0.55 - uSunDir.y) * 1.2), n);
  // glints: a few crystals catch the sun up close, and twinkle as you move
  float d = distance(vWorld, uCam);
  vec2 cell = floor(vWorld.xz * 90.0);
  float glint = step(0.9985, hash(cell + floor(uCam.xz * 4.0))) * (1.0 - smoothstep(2.0, 9.0, d));
  col += uSunCol * glint * 0.5 * (1.0 - uOvercast) * (1.0 - pressed);
  return col;
}

void main() {
  if (uSnow > 0.5) {
    gl_FragColor = vec4(fogged(drained(snow(), lifeAt(vWorld.xz)), vWorld), 1.0);
    return;
  }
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
