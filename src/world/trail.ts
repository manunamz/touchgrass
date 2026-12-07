import * as THREE from 'three';

// The trail map remembers where the grass was pressed, like snow remembers an angel. It is a
// texture laid over the meadow: red is how flat the grass is, green and blue the way it was
// pushed. Each frame the old map fades a little and the new touches are drawn over it, on the gpu.
// Alpha is wear: every footstep adds to it and it regrows far slower than the pressing, so a spot
// trodden often enough wears down into a real path.

const BATCH = 24;

/**
 * One touch: a capsule from a to b that pushes the grass along d, or outward when d is zero, and
 * wears the ground by `wear` for each meter it travels.
 */
export type Stamp = {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  radius: number;
  strength: number;
  dx: number;
  dz: number;
  wear: number;
};

const vertexShader = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const fragmentShader = `
uniform sampler2D uPrev;
uniform float uDecay;
uniform float uWearDecay;
uniform float uWorld;
uniform int uCount;
uniform vec4 uSegs[${BATCH}];
uniform vec4 uParams[${BATCH}];
uniform float uWear[${BATCH}];
varying vec2 vUv;

void main() {
  vec4 t = texture2D(uPrev, vUv);
  t.rgb *= uDecay;
  t.a *= uWearDecay;
  vec2 p = (vUv - 0.5) * uWorld;
  for (int i = 0; i < ${BATCH}; i++) {
    if (i >= uCount) break;
    vec2 a = uSegs[i].xy;
    vec2 ab = uSegs[i].zw - a;
    float h = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-5), 0.0, 1.0);
    vec2 off = p - (a + ab * h);
    float dist = length(off);
    float r = uParams[i].x;
    float w = (1.0 - smoothstep(r * 0.45, r, dist)) * uParams[i].y;
    if (w <= 0.0) continue;
    vec2 out_ = dist > 1e-3 ? off / dist : vec2(0.0, 1.0);
    vec2 dir = uParams[i].zw;
    // a moving touch parts the grass like a wake: forward, and a little out to each side
    dir = dot(dir, dir) < 1e-4 ? out_ : normalize(dir + out_ * 0.7);
    float amount = max(t.r, w);
    t.gb = mix(t.gb, dir * amount, w);
    t.r = amount;
    // wear by distance travelled, so a pass counts the same at any pace
    t.a = min(t.a + w * uWear[i] * length(ab), 1.5);
  }
  gl_FragColor = t;
}
`;

/** The pressed-grass map and the touches waiting to be drawn into it. */
export class Trail {
  readonly world: number;
  readonly size: number;
  private targets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private material: THREE.ShaderMaterial;
  private scene: THREE.Scene = new THREE.Scene();
  private camera: THREE.OrthographicCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private queue: Stamp[] = [];

  /** `size` is texels along each side; finer holds a footprint's shape. */
  constructor(renderer: THREE.WebGLRenderer, world: number, size: number) {
    this.world = world;
    this.size = size;
    const make = (): THREE.WebGLRenderTarget => new THREE.WebGLRenderTarget(size, size, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    this.targets = [make(), make()];
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        uPrev: { value: null },
        uDecay: { value: 1 },
        uWearDecay: { value: 1 },
        uWorld: { value: world },
        uCount: { value: 0 },
        uSegs: { value: Array.from({ length: BATCH }, () => new THREE.Vector4()) },
        uParams: { value: Array.from({ length: BATCH }, () => new THREE.Vector4()) },
        uWear: { value: new Array<number>(BATCH).fill(0) },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material));
    const clear = new THREE.Color();
    renderer.getClearColor(clear);
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    this.targets.forEach((target) => {
      renderer.setRenderTarget(target);
      renderer.clear();
    });
    renderer.setRenderTarget(null);
    renderer.setClearColor(clear, alpha);
  }

  /** The map as it stands now. */
  get texture(): THREE.Texture {
    return this.targets[0].texture;
  }

  /** Queues a touch for the next update. */
  add(stamp: Stamp): void {
    this.queue.push(stamp);
  }

  /** Fades pressing and wear by `dt` against their half-lives in seconds, then draws the touches. */
  update(renderer: THREE.WebGLRenderer, dt: number, halfLife: number, wearHalfLife: number): void {
    const u = this.material.uniforms;
    u.uDecay.value = Math.pow(0.5, dt / halfLife);
    u.uWearDecay.value = Math.pow(0.5, dt / wearHalfLife);
    do {
      const batch = this.queue.splice(0, BATCH);
      batch.forEach((s, i) => {
        u.uSegs.value[i].set(s.ax, s.az, s.bx, s.bz);
        u.uParams.value[i].set(s.radius, s.strength, s.dx, s.dz);
        u.uWear.value[i] = s.wear;
      });
      u.uCount.value = batch.length;
      u.uPrev.value = this.targets[0].texture;
      renderer.setRenderTarget(this.targets[1]);
      renderer.render(this.scene, this.camera);
      this.targets.reverse();
      // only the first pass of a frame fades
      u.uDecay.value = 1;
      u.uWearDecay.value = 1;
    } while (this.queue.length > 0);
    renderer.setRenderTarget(null);
  }
}
