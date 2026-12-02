import * as THREE from 'three';

import { Stamp } from './trail';

// In colorify mode the valley starts gray, and the life map records where touch has brought the
// color back. It never fades. A touch brings color back a little wider than it pressed, and
// colored ground bleeds a few meters outward over a few seconds, so color spreads from wherever
// you have been. Like the trail map it lies over the meadow and is drawn into on the gpu.

const SIZE = 512;
const BATCH = 24;
// how far color bleeds past what you touched, and how long that takes
const SPREAD_METERS = 4;
const SPREAD_SECONDS = 5;
// the part of the map you can reach, as a share of its width, which is what progress counts
const REACHABLE = 236 / 256;

const vertexShader = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const fragmentShader = `
uniform sampler2D uPrev;
uniform float uStep;
uniform float uTexel;
uniform float uWorld;
uniform int uCount;
uniform vec4 uSegs[${BATCH}];
uniform vec2 uParams[${BATCH}];
varying vec2 vUv;

float at(vec2 offset) {
  return texture2D(uPrev, vUv + offset * uTexel).r;
}

void main() {
  float c = at(vec2(0.0));
  if (uStep > 0.0) {
    // spread: take the brightest neighbor, less a step for the distance to it
    float side = max(max(at(vec2(1.0, 0.0)), at(vec2(-1.0, 0.0))), max(at(vec2(0.0, 1.0)), at(vec2(0.0, -1.0))));
    float corner = max(max(at(vec2(1.0, 1.0)), at(vec2(-1.0, 1.0))), max(at(vec2(1.0, -1.0)), at(vec2(-1.0, -1.0))));
    c = max(c, max(side - uStep, corner - uStep * 1.41));
  }
  vec2 p = (vUv - 0.5) * uWorld;
  for (int i = 0; i < ${BATCH}; i++) {
    if (i >= uCount) break;
    vec2 a = uSegs[i].xy;
    vec2 ab = uSegs[i].zw - a;
    float h = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-5), 0.0, 1.0);
    float dist = length(p - (a + ab * h));
    float r = uParams[i].x;
    c = max(c, (1.0 - smoothstep(r * 0.6, r, dist)) * uParams[i].y);
  }
  gl_FragColor = vec4(c, 0.0, 0.0, 1.0);
}
`;

const copyShader = `
uniform sampler2D uPrev;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(texture2D(uPrev, vUv).r, 0.0, 0.0, 1.0);
}
`;

/** The life map and the touches waiting to be drawn into it. */
export class Bloom {
  private targets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private material: THREE.ShaderMaterial;
  private copy: THREE.ShaderMaterial;
  private quad: THREE.Mesh;
  private scene: THREE.Scene = new THREE.Scene();
  private camera: THREE.OrthographicCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private queue: Stamp[] = [];
  private spread = 0;
  private stepEvery: number;
  // how much life a step of spread costs per texel
  private step: number;

  constructor(renderer: THREE.WebGLRenderer, world: number) {
    const make = (): THREE.WebGLRenderTarget => new THREE.WebGLRenderTarget(SIZE, SIZE, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    this.targets = [make(), make()];
    const texelMeters = world / SIZE;
    const steps = SPREAD_METERS / texelMeters;
    this.stepEvery = SPREAD_SECONDS / steps;
    this.step = 1 / steps;
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        uPrev: { value: null },
        uStep: { value: 0 },
        uTexel: { value: 1 / SIZE },
        uWorld: { value: world },
        uCount: { value: 0 },
        uSegs: { value: Array.from({ length: BATCH }, () => new THREE.Vector4()) },
        uParams: { value: Array.from({ length: BATCH }, () => new THREE.Vector2()) },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.copy = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader: copyShader,
      uniforms: { uPrev: { value: null } },
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.scene.add(this.quad);
    this.clear(renderer);
  }

  /** The map as it stands now. */
  get texture(): THREE.Texture {
    return this.targets[0].texture;
  }

  /** Queues a touch for the next update. */
  add(stamp: Stamp): void {
    this.queue.push(stamp);
  }

  /** Spreads the color a step when one is due, then draws the queued touches. */
  update(renderer: THREE.WebGLRenderer, dt: number): void {
    this.spread += dt;
    const spreading = this.spread >= this.stepEvery;
    if (!spreading && this.queue.length === 0) return;
    if (spreading) this.spread = 0;
    const u = this.material.uniforms;
    u.uStep.value = spreading ? this.step : 0;
    do {
      const batch = this.queue.splice(0, BATCH);
      batch.forEach((s, i) => {
        u.uSegs.value[i].set(s.ax, s.az, s.bx, s.bz);
        u.uParams.value[i].set(s.radius, s.strength);
      });
      u.uCount.value = batch.length;
      u.uPrev.value = this.targets[0].texture;
      renderer.setRenderTarget(this.targets[1]);
      renderer.render(this.scene, this.camera);
      this.targets.reverse();
      u.uStep.value = 0;
    } while (this.queue.length > 0);
    renderer.setRenderTarget(null);
  }

  /** Reads the map back: one byte of life per texel, row by row. */
  read(renderer: THREE.WebGLRenderer): Uint8Array {
    const rgba = new Uint8Array(SIZE * SIZE * 4);
    renderer.readRenderTargetPixels(this.targets[0], 0, 0, SIZE, SIZE, rgba);
    const life = new Uint8Array(SIZE * SIZE);
    for (let i = 0; i < life.length; i++) life[i] = rgba[i * 4];
    return life;
  }

  /** How much of the reachable valley is green again, from 0 to 1. */
  static progress(life: Uint8Array): number {
    const lo = Math.floor(SIZE * (1 - REACHABLE) / 2);
    const hi = SIZE - lo;
    let green = 0;
    for (let y = lo; y < hi; y++) {
      for (let x = lo; x < hi; x++) if (life[y * SIZE + x] >= 128) green++;
    }
    return green / ((hi - lo) * (hi - lo));
  }

  /** Replaces the map with a saved one, as from `read`. */
  load(renderer: THREE.WebGLRenderer, life: Uint8Array): void {
    if (life.length !== SIZE * SIZE) {
      console.warn(`saved valley has ${life.length} texels, expected ${SIZE * SIZE}; starting gray`);
      return;
    }
    const rgba = new Uint8Array(SIZE * SIZE * 4);
    for (let i = 0; i < life.length; i++) rgba[i * 4] = life[i];
    const saved = new THREE.DataTexture(rgba, SIZE, SIZE, THREE.RGBAFormat);
    saved.needsUpdate = true;
    this.copy.uniforms.uPrev.value = saved;
    this.quad.material = this.copy;
    this.targets.forEach((target) => {
      renderer.setRenderTarget(target);
      renderer.render(this.scene, this.camera);
    });
    renderer.setRenderTarget(null);
    this.quad.material = this.material;
    saved.dispose();
  }

  /** Turns the whole valley gray again. */
  clear(renderer: THREE.WebGLRenderer): void {
    const clear = new THREE.Color();
    renderer.getClearColor(clear);
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 1);
    this.targets.forEach((target) => {
      renderer.setRenderTarget(target);
      renderer.clear();
    });
    renderer.setRenderTarget(null);
    renderer.setClearColor(clear, alpha);
    this.queue = [];
  }
}
