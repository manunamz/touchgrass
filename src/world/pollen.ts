import * as THREE from 'three';

// Pollen motes that a touch lofts into the sunlight. A small pool, reused oldest first. The same
// pool in white is powdery snow, which is drawn over the scene rather than added to it, so it
// shows against a bright sky.

const COUNT = 600;
const LIFE = 4;

const vertexShader = `
uniform float uScale;
attribute float life;
varying float vLife;
void main() {
  vLife = life;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = life > 0.0 ? min(uScale * (0.03 + 0.02 * life) / -mv.z, uScale * 0.012) : 0.0;
  gl_Position = projectionMatrix * mv;
}
`;

const fragmentShader = `
uniform vec3 uColor;
varying float vLife;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.2, 1.0, r)) * min(vLife * 2.0, 1.0) * 0.8;
  gl_FragColor = vec4(uColor * a, a);
}
`;

/** The pool of motes. */
export class Pollen {
  readonly points: THREE.Points;
  private position: Float32Array = new Float32Array(COUNT * 3);
  private velocity: Float32Array = new Float32Array(COUNT * 3);
  private life: Float32Array = new Float32Array(COUNT);
  private next = 0;

  constructor(color = 0xffdb80, glow = true) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.position, 3));
    geometry.setAttribute('life', new THREE.BufferAttribute(this.life, 1));
    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: { uScale: { value: 800 }, uColor: { value: new THREE.Color(color) } },
      transparent: true,
      depthWrite: false,
      blending: glow ? THREE.AdditiveBlending : THREE.CustomBlending,
      // premultiplied alpha, drawn over
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
  }

  /** Sets how big a mote looks, from the height of the view in pixels. */
  resize(height: number): void {
    (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = height;
  }

  /** Lofts `n` motes from around a point, `spread` meters wide. */
  puff(at: THREE.Vector3, n: number, spread: number): void {
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % COUNT;
      this.position[i * 3] = at.x + (Math.random() - 0.5) * spread;
      this.position[i * 3 + 1] = at.y + Math.random() * 0.3;
      this.position[i * 3 + 2] = at.z + (Math.random() - 0.5) * spread;
      this.velocity[i * 3] = (Math.random() - 0.5) * 0.4;
      this.velocity[i * 3 + 1] = 0.25 + Math.random() * 0.5;
      this.velocity[i * 3 + 2] = (Math.random() - 0.5) * 0.4;
      this.life[i] = LIFE * (0.6 + Math.random() * 0.4);
    }
  }

  /** Drifts the motes up and along the wind. */
  update(dt: number, time: number, wind: THREE.Vector2): void {
    for (let i = 0; i < COUNT; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] = Math.max(0, this.life[i] - dt);
      const wobble = Math.sin(time * 2 + i) * 0.15;
      this.position[i * 3] += (this.velocity[i * 3] + wind.x * 0.5 + wobble) * dt;
      this.position[i * 3 + 1] += this.velocity[i * 3 + 1] * dt;
      this.position[i * 3 + 2] += (this.velocity[i * 3 + 2] + wind.y * 0.5) * dt;
      this.velocity[i * 3 + 1] *= 1 - dt * 0.4;
    }
    const geometry = this.points.geometry;
    geometry.getAttribute('position').needsUpdate = true;
    geometry.getAttribute('life').needsUpdate = true;
  }
}
