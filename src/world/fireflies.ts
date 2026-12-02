import * as THREE from 'three';

import { Shared } from './light';
import { heightAt } from './terrain';

// Fireflies at night: a loose cloud of them drifting over the grass around you, each blinking
// on its own slow rhythm. One that drifts too far away comes back on the other side of you.

const COUNT = 70;
const RANGE = 22;

const vertexShader = `
uniform float uTime;
uniform float uScale;
attribute float phase;
varying float vGlow;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  // long dark spells, then a soft flash
  float blink = pow(max(sin(uTime * (0.5 + phase * 0.4) + phase * 40.0), 0.0), 14.0);
  vGlow = blink;
  gl_PointSize = blink > 0.01 ? min(uScale * 0.06 / -mv.z, uScale * 0.012) : 0.0;
  gl_Position = projectionMatrix * mv;
}
`;

const fragmentShader = `
uniform float uNight;
varying float vGlow;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.0, 1.0, r)) * vGlow * uNight;
  gl_FragColor = vec4(vec3(0.75, 1.0, 0.35) * a, a);
}
`;

/** The fireflies around you. */
export class Fireflies {
  readonly points: THREE.Points;
  private position: Float32Array = new Float32Array(COUNT * 3);
  private drift: Float32Array = new Float32Array(COUNT * 2);
  private material: THREE.ShaderMaterial;

  constructor(shared: Shared) {
    const phase = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++) {
      phase[i] = Math.random();
      this.place(i, 0, 0, true);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.position, 3));
    geometry.setAttribute('phase', new THREE.BufferAttribute(phase, 1));
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: { uTime: shared.uTime, uNight: shared.uNight, uScale: { value: 800 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
  }

  private place(i: number, cx: number, cz: number, anywhere: boolean): void {
    const angle = Math.random() * Math.PI * 2;
    const r = anywhere ? Math.sqrt(Math.random()) * RANGE : RANGE * (0.7 + Math.random() * 0.3);
    const x = cx + Math.cos(angle) * r;
    const z = cz + Math.sin(angle) * r;
    this.position[i * 3] = x;
    this.position[i * 3 + 1] = heightAt(x, z) + 0.25 + Math.random() * 0.9;
    this.position[i * 3 + 2] = z;
    this.drift[i * 2] = (Math.random() - 0.5) * 0.6;
    this.drift[i * 2 + 1] = (Math.random() - 0.5) * 0.6;
  }

  /** Sets how big a firefly looks, from the height of the view in pixels. */
  resize(height: number): void {
    this.material.uniforms.uScale.value = height;
  }

  /** Drifts the fireflies, keeping them around the camera; only while `night` is on. */
  update(dt: number, time: number, camera: THREE.Vector3, night: boolean): void {
    this.points.visible = night;
    if (!night) return;
    for (let i = 0; i < COUNT; i++) {
      const x = this.position[i * 3] + (this.drift[i * 2] + Math.sin(time * 0.7 + i) * 0.25) * dt;
      const z = this.position[i * 3 + 2] + (this.drift[i * 2 + 1] + Math.cos(time * 0.6 + i * 1.3) * 0.25) * dt;
      if (Math.hypot(x - camera.x, z - camera.z) > RANGE) {
        this.place(i, camera.x, camera.z, false);
        continue;
      }
      this.position[i * 3] = x;
      this.position[i * 3 + 2] = z;
      const ground = heightAt(x, z);
      const y = this.position[i * 3 + 1] + Math.sin(time * 0.9 + i * 2.1) * 0.15 * dt;
      this.position[i * 3 + 1] = THREE.MathUtils.clamp(y, ground + 0.2, ground + 1.2);
    }
    this.points.geometry.getAttribute('position').needsUpdate = true;
  }
}
