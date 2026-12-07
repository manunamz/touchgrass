import * as THREE from 'three';

import { LIGHT_GLSL, Shared } from './light';
import { heightAt } from './terrain';
import { Stamp } from './trail';

// Snowballs you pack by hand and push along. Rolling picks up snow, so a ball grows with every
// meter it rolls: its volume gains a strip as wide as it is, which makes the radius grow like the
// square root of the distance. On a steep enough slope a ball rolls off downhill by itself,
// gathering speed and snow, and every ball presses a track into the snow behind it.

const MAX = 16;
const START_RADIUS = 0.22;
const MAX_RADIUS = 1.6;
// how much snow a meter of rolling picks up: about 15 m makes a half-meter ball, 65 m a one-meter one
const PICKUP = 0.095;
// downhill pull for a rolling ball, rolling resistance, and air drag
const PULL = 5;
const RESIST = 0.5;
const DRAG = 0.15;
const TOP_SPEED = 9;
const BOUND = 118;
// how far a ball stands off the middle of you when you walk into it
const BODY = 0.3;

const vertexShader = `
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLocal;
void main() {
  vLocal = position;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

// packed snow: white, lumpy where it was picked up, a little blue in its own shade
const fragmentShader = `
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLocal;
${LIGHT_GLSL}

float hash(vec3 p) {
  return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453);
}

void main() {
  vec3 n = normalize(vNormal);
  float lump = hash(floor(vLocal * 9.0)) * 0.06;
  vec3 col = vec3(0.9, 0.93, 0.98) - lump;
  col = mix(col * vec3(0.82, 0.88, 1.0), col, smoothstep(-0.3, 0.4, dot(n, uSunDir)));
  gl_FragColor = vec4(fogged(lit(col * 0.9, n), vWorld), 1.0);
}
`;

type Ball = {
  mesh: THREE.Mesh;
  pos: THREE.Vector2;
  vel: THREE.Vector2;
  radius: number;
};

/** The snowballs in the meadow. */
export class Snowballs {
  readonly group: THREE.Group = new THREE.Group();
  private balls: Ball[] = [];
  private geometry: THREE.SphereGeometry = new THREE.SphereGeometry(1, 28, 18);
  private material: THREE.ShaderMaterial;
  private press: (stamp: Stamp) => void;

  /** `press` draws a ball's track into the trail map. */
  constructor(shared: Shared, press: (stamp: Stamp) => void) {
    this.material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...shared } });
    this.press = press;
  }

  /** Packs a new little snowball at a spot; the oldest melts away when there are too many. */
  make(at: THREE.Vector2): void {
    if (this.balls.length >= MAX) {
      const old = this.balls.shift() as Ball;
      this.group.remove(old.mesh);
    }
    const mesh = new THREE.Mesh(this.geometry, this.material);
    mesh.rotation.set(Math.random() * 6, Math.random() * 6, 0);
    const ball = { mesh, pos: at.clone(), vel: new THREE.Vector2(), radius: START_RADIUS };
    this.balls.push(ball);
    this.group.add(mesh);
    this.place(ball);
  }

  /** Clears every ball away. */
  clear(): void {
    this.balls.forEach((b) => this.group.remove(b.mesh));
    this.balls = [];
  }

  /**
   * Rolls the balls for a frame: downhill, along from your push when you walk into one, and off
   * each other. `you` is where you stand and `moved` how far you went this frame, or null when
   * you are in the air.
   */
  update(dt: number, you: THREE.Vector2 | null, moved: THREE.Vector2): void {
    if (dt <= 0) return;
    const e = 0.5;
    this.balls.forEach((b) => {
      // the slope pulls a ball downhill; resistance holds it still on gentle ground
      const slope = new THREE.Vector2(
        heightAt(b.pos.x + e, b.pos.y) - heightAt(b.pos.x - e, b.pos.y),
        heightAt(b.pos.x, b.pos.y + e) - heightAt(b.pos.x, b.pos.y - e),
      ).divideScalar(2 * e);
      b.vel.addScaledVector(slope, -PULL * dt);
      const speed = b.vel.length();
      const slowed = Math.max(0, speed - (RESIST + DRAG * speed * speed) * dt);
      b.vel.multiplyScalar(speed > 1e-5 ? Math.min(slowed, TOP_SPEED) / speed : 0);

      // walking into a ball pushes it ahead of you at your own pace
      if (you) {
        const off = b.pos.clone().sub(you);
        const gap = off.length();
        const reach = b.radius + BODY;
        if (gap < reach && gap > 1e-4) {
          off.divideScalar(gap);
          b.pos.copy(you).addScaledVector(off, reach);
          const pushed = moved.dot(off) / dt;
          const along = b.vel.dot(off);
          if (pushed > along) b.vel.addScaledVector(off, pushed - along);
        }
      }
    });
    this.collide();
    this.balls.forEach((b) => this.roll(b, dt));
  }

  // balls bump each other apart, the smaller one giving way more
  private collide(): void {
    for (let i = 0; i < this.balls.length; i++) {
      for (let j = i + 1; j < this.balls.length; j++) {
        const a = this.balls[i];
        const b = this.balls[j];
        const off = b.pos.clone().sub(a.pos);
        const gap = off.length();
        const reach = a.radius + b.radius;
        if (gap >= reach || gap < 1e-4) continue;
        off.divideScalar(gap);
        const ma = a.radius ** 3;
        const mb = b.radius ** 3;
        const overlap = reach - gap;
        a.pos.addScaledVector(off, -overlap * mb / (ma + mb));
        b.pos.addScaledVector(off, overlap * ma / (ma + mb));
        // a soft, snowy bump: they share their speed along the line between them
        const closing = a.vel.dot(off) - b.vel.dot(off);
        if (closing <= 0) continue;
        const kick = closing * 1.4 / (ma + mb);
        a.vel.addScaledVector(off, -kick * mb);
        b.vel.addScaledVector(off, kick * ma);
      }
    }
  }

  private roll(b: Ball, dt: number): void {
    const from = b.pos.clone();
    b.pos.addScaledVector(b.vel, dt);
    // the meadow's edge stops a ball dead
    if (Math.abs(b.pos.x) > BOUND || Math.abs(b.pos.y) > BOUND) {
      b.pos.set(THREE.MathUtils.clamp(b.pos.x, -BOUND, BOUND), THREE.MathUtils.clamp(b.pos.y, -BOUND, BOUND));
      b.vel.set(0, 0);
    }
    const step = b.pos.clone().sub(from);
    const dist = step.length();
    if (dist > 1e-4) {
      b.radius = Math.min(Math.sqrt(b.radius * b.radius + PICKUP * dist / (2 * Math.PI)), MAX_RADIUS);
      // turn about the axis across the way it rolls, by the distance over the radius
      const axis = new THREE.Vector3(step.y, 0, -step.x).normalize();
      b.mesh.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, dist / b.radius));
      const dir = step.clone().divideScalar(dist);
      this.press({ ax: from.x, az: from.y, bx: b.pos.x, bz: b.pos.y, radius: b.radius * 0.8 + 0.08, strength: 1, dx: dir.x, dz: dir.y, wear: 0 });
    }
    this.place(b);
  }

  private place(b: Ball): void {
    // a ball settles into the snow a little under its own weight
    b.mesh.position.set(b.pos.x, heightAt(b.pos.x, b.pos.y) + b.radius * 0.85, b.pos.y);
    b.mesh.scale.setScalar(b.radius);
  }
}
