import * as THREE from 'three';

import { LIFE_GLSL, LIGHT_GLSL, Shared, TRAIL_GLSL } from './light';
import { TERRAIN_GLSL } from './terrain';

// Grass is one instanced blade drawn many times. The blades fill a square that follows the camera
// and wraps around it, so each blade keeps its spot in the world while the square never runs out.
// The fluffy look comes from normals bent toward the sky, which light a blade like a soft tuft
// instead of a flat card, and from the sun shining through blades you look toward.

/** How one layer of grass is laid out. */
export type GrassOptions = {
  /** side of the square that follows the camera, in meters */
  size: number;
  /** blades along each side of the square */
  across: number;
  segments: number;
  height: number;
  width: number;
  /** blades closer than this grow in from nothing, so a nearer layer can take over */
  inner: number;
  /** blades past this shrink away */
  outer: number;
  /** distance over which blades grow in and shrink away */
  fade: number;
  seed: number;
};

const vertexShader = `
uniform float uTime;
uniform vec3 uCam;
uniform vec2 uWind;
uniform float uSize;
uniform float uInner;
uniform float uOuter;
uniform float uFade;
uniform float uHeight;
uniform float uWidth;
attribute vec2 offset;
attribute vec4 rnd;
varying float vT;
varying float vPressed;
varying float vWorn;
varying float vTint;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vDown;
varying vec3 vGround;
varying float vLife;
${TERRAIN_GLSL}
${TRAIL_GLSL}
${LIFE_GLSL}

void main() {
  vec2 c = uCam.xz;
  vec2 lo = c - uSize * 0.5;
  vec2 xz = lo + mod(offset - lo, uSize);
  float d = distance(xz, c);
  // across a fade, blades drop out one by one rather than shrinking, so no bare band opens up
  float fade = smoothstep(uInner - uFade, uInner, d) * (1.0 - smoothstep(uOuter - uFade, uOuter, d));
  float grow = smoothstep(0.0, 0.1, fade - fract(rnd.x * 7.13 + rnd.w * 3.71));

  vec4 tr = trailAt(xz);
  float pressed = clamp(tr.r, 0.0, 1.0);
  // on a worn path blades thin out, the rest grow short, and each blade's own threshold
  // keeps the path's edge ragged
  float worn = smoothstep(0.3, 1.0, tr.a - rnd.y * 0.2 + 0.1);
  grow *= step(worn * 0.9, fract(rnd.z * 13.1));
  vec2 push = tr.gb;
  vec2 pushDir = dot(push, push) > 1e-8 ? normalize(push) : vec2(0.0, 1.0);

  // gray grass, not yet touched back to life, droops lower and barely stirs
  float life = lifeAt(xz);

  // clumps: patches of taller, lusher grass
  float clump = sin(xz.x * 0.21 + sin(xz.y * 0.13) * 2.0) * sin(xz.y * 0.17 + 1.7) * 0.5 + 0.5;
  float h = uHeight * (0.55 + rnd.x * 0.7 + clump * 0.45) * grow * (1.0 + 0.25 * pressed) * (1.0 - 0.85 * worn) * mix(0.8, 1.0, life);

  float facing = rnd.y * 6.2831853;
  vec2 across = vec2(cos(facing), sin(facing));
  float leanAngle = rnd.w * 6.2831853;
  vec2 lean = vec2(cos(leanAngle), sin(leanAngle)) * (0.12 + rnd.z * 0.3) * mix(2.0, 1.0, life);
  float gust = sin(uTime * 1.1 + dot(xz, uWind) * 0.18) * 0.5 + 0.5;
  float flutter = sin(uTime * 2.7 + xz.x * 0.9 - xz.y * 0.7 + rnd.x * 6.0) * 0.12;
  vec2 wind = uWind * (gust * 0.45 + flutter) * (1.0 - pressed) * mix(0.15, 1.0, life);
  vec2 bend = lean * (1.0 - pressed) + wind + pushDir * pressed * 1.5;
  float total = min(length(bend), 1.52);
  vec2 bendDir = total > 1e-4 ? normalize(bend) : vec2(0.0, 1.0);

  // a pressed blade folds near its root and lies along the push
  float t = position.y;
  float a = total * mix(t, 1.0, pressed * 0.8);
  float s = h * t;
  vec3 tangent = vec3(bendDir.x * sin(a), cos(a), bendDir.y * sin(a));
  float w = uWidth * (0.7 + rnd.z * 0.6) * (1.0 - pow(t, 1.4)) * grow;

  vec3 p = vec3(xz.x, terrain(xz), xz.y) + tangent * s;
  vec3 side = vec3(across.x, 0.0, across.y);
  p += side * position.x * w;

  vec3 n = normalize(cross(side, tangent));
  n = normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.55) + side * position.x * 0.5);

  vT = t;
  vLife = life;
  vGround = terrainNormal(xz);
  vDown = clamp(normalize(uCam - p).y, 0.0, 1.0);
  vPressed = pressed;
  vWorn = worn;
  vTint = rnd.x * 0.5 + clump * 0.5;
  vNormal = n;
  vWorld = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const fragmentShader = `
uniform vec3 uBase;
uniform vec3 uTip;
uniform vec3 uPressed;
uniform vec3 uWorn;
varying float vT;
varying float vPressed;
varying float vWorn;
varying float vTint;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vDown;
varying vec3 vGround;
varying float vLife;
${LIGHT_GLSL}

void main() {
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n.xz = -n.xz;
  // far off and from above whole blades show, dark roots and all, so the gradient evens out
  float far = smoothstep(8.0, 40.0, distance(vWorld, uCam));
  float up = mix(vT, 0.75, max(far, vDown * vDown) * 0.85);
  n = normalize(mix(n, vec3(0.0, 1.0, 0.0), far * 0.6));
  vec3 col = mix(uBase, uTip, smoothstep(0.0, 1.0, up));
  col *= 0.8 + vTint * 0.4;
  col = slopeShade(col, normalize(vGround));
  // pressed grass turns its pale side up, which is what draws the trail
  col = mix(col, uPressed, smoothstep(0.1, 0.8, vPressed) * 0.8);
  // trampled stubble on a path goes to straw
  col = mix(col, mix(uPressed, uWorn, 0.5), vWorn * 0.7);
  float ao = mix(mix(0.35, 0.85, max(vDown * vDown, far)), 1.0, max(vT, vPressed));
  col = lit(col, n) * ao;
  vec3 view = normalize(vWorld - uCam);
  float through = pow(max(dot(view, uSunDir), 0.0), 4.0) * vT;
  col += uSunCol * uTip * through * 0.45;
  gl_FragColor = vec4(fogged(drained(col, vLife), vWorld), 1.0);
}
`;

// mulberry32, so a layer of grass is the same on every load
const seeded = (seed: number): (() => number) => {
  let s = seed >>> 0;
  return (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const bladeGeometry = (segments: number): THREE.InstancedBufferGeometry => {
  const geometry = new THREE.InstancedBufferGeometry();
  // x is the side of the blade (-0.5 or 0.5), y how far up it (0 to 1)
  const position: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < segments; i++) {
    const t = i / segments;
    position.push(-0.5, t, 0, 0.5, t, 0);
  }
  position.push(0, 1, 0);
  for (let i = 0; i < segments - 1; i++) {
    const v = i * 2;
    index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
  }
  const last = (segments - 1) * 2;
  index.push(last, last + 1, last + 2);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  return geometry;
};

/** Makes one layer of grass. */
export const makeGrass = (opts: GrassOptions, shared: Shared): THREE.Mesh => {
  const geometry = bladeGeometry(opts.segments);
  const count = opts.across * opts.across;
  const offset = new Float32Array(count * 2);
  const rnd = new Float32Array(count * 4);
  const random = seeded(opts.seed);
  const cell = opts.size / opts.across;
  for (let i = 0; i < count; i++) {
    // a jittered grid covers the ground evenly without looking planted in rows
    offset[i * 2] = ((i % opts.across) + random()) * cell;
    offset[i * 2 + 1] = (Math.floor(i / opts.across) + random()) * cell;
    for (let k = 0; k < 4; k++) rnd[i * 4 + k] = random();
  }
  geometry.setAttribute('offset', new THREE.InstancedBufferAttribute(offset, 2));
  geometry.setAttribute('rnd', new THREE.InstancedBufferAttribute(rnd, 4));
  geometry.instanceCount = count;

  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      ...shared,
      uSize: { value: opts.size },
      uInner: { value: opts.inner },
      uOuter: { value: opts.outer },
      uFade: { value: opts.fade },
      uHeight: { value: opts.height },
      uWidth: { value: opts.width },
    },
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
};
