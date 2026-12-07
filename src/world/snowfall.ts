import * as THREE from 'three';

import { Shared } from './light';

// Snow falling around you on a snowy day. Like the grass, the flakes fill a box that follows the
// camera and wraps, so each flake keeps falling through the world while the box never runs out.
// All the motion is in the vertex shader: a flake's place is its seed plus time.

const SIZE = 30;
const HEIGHT = 18;

const vertexShader = `
uniform float uTime;
uniform vec3 uCam;
uniform vec2 uWind;
uniform float uScale;
uniform float uFall;
attribute vec4 rnd;
varying float vAlpha;

void main() {
  float speed = 0.7 + rnd.w * 0.6;
  // each flake sways on its own little circle as it falls, and the wind carries them all
  float t = uTime + rnd.x * 40.0;
  vec3 p = position + vec3(sin(t * (0.6 + rnd.y)) * 0.35 + uWind.x * uTime * 0.6,
                           -speed * uTime,
                           cos(t * (0.5 + rnd.z)) * 0.35 + uWind.y * uTime * 0.6);
  vec3 box = vec3(${SIZE.toFixed(1)}, ${HEIGHT.toFixed(1)}, ${SIZE.toFixed(1)});
  vec3 lo = uCam - box * vec3(0.5, 0.35, 0.5);
  p = lo + mod(p - lo, box);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  // flakes thin out toward the edges of the box so it never shows, and only some fall in light snow
  vec3 edge = abs(p - uCam) / (box * 0.5);
  float inside = 1.0 - smoothstep(0.7, 1.0, max(edge.x, edge.z));
  float falling = step(rnd.x, uFall);
  vAlpha = inside * falling;
  gl_PointSize = vAlpha > 0.0 ? clamp(uScale * (0.02 + 0.016 * rnd.y) / -mv.z, 1.5, uScale * 0.022) : 0.0;
  gl_Position = projectionMatrix * mv;
}
`;

const fragmentShader = `
uniform float uNight;
varying float vAlpha;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.3, 1.0, r)) * vAlpha * 0.9;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vec3(1.0, 1.0, 1.0) * mix(1.0, 0.35, uNight), a);
}
`;

/** The falling snow. */
export class Snowfall {
  readonly points: THREE.Points;
  private material: THREE.ShaderMaterial;
  private amount = 0;

  constructor(shared: Shared, count: number) {
    const position = new Float32Array(count * 3);
    const rnd = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      position[i * 3] = Math.random() * SIZE;
      position[i * 3 + 1] = Math.random() * HEIGHT;
      position[i * 3 + 2] = Math.random() * SIZE;
      for (let k = 0; k < 4; k++) rnd[i * 4 + k] = Math.random();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('rnd', new THREE.BufferAttribute(rnd, 4));
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        uTime: shared.uTime, uCam: shared.uCam, uWind: shared.uWind, uNight: shared.uNight,
        uScale: { value: 800 },
        uFall: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  /** Sets how big a flake looks, from the height of the view in pixels. */
  resize(height: number): void {
    this.material.uniforms.uScale.value = height;
  }

  /** Eases the snow in or out; while it falls it comes and goes in long, slow spells. */
  update(dt: number, time: number, falling: boolean): void {
    const spell = 0.65 + 0.35 * Math.sin(time / 70);
    this.amount += ((falling ? spell : 0) - this.amount) * (1 - Math.exp(-dt * 0.4));
    this.material.uniforms.uFall.value = this.amount;
    this.points.visible = this.amount > 0.01;
  }
}
