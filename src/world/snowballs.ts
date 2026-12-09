import * as THREE from 'three';

import { LIGHT_GLSL, Shared } from './light';
import { groundHit, heightAt } from './terrain';
import { Stamp } from './trail';

// Snowballs you pack by hand, push along, carry and stack. Rolling picks up snow, so a ball grows
// with every meter it rolls: its volume gains a strip as wide as it is, which makes the radius grow
// like the square root of the distance. On a steep enough slope a ball rolls off downhill by
// itself, gathering speed and snow, and every ball presses a track into the snow behind it.
//
// A small ball can be picked up and set down again, on the snow or on other balls. There is no
// grid: a ball settles wherever it comes to rest, on top of one ball or cradled between two, so a
// row of big ones with small ones in the gaps makes a wall. Anything resting on another ball stays
// put, and so does a ball with something resting on it; take the one underneath away and the one
// on top drops. Everything melts slowly, on the same clock as a worn path.
//
// And they can be thrown: a small one packed in the hand bursts where it lands, and a carried ball
// flies slower the bigger it is and stays where it comes down. A hit knocks a little snow off what
// it strikes and a loose ball rolling, and a hard enough one knocks a ball out of a stack or a
// wall, even from underneath, so whatever it held up comes down.

const MAX = 60;
const START_RADIUS = 0.22;
// how much snow a meter of rolling picks up: about 15 m makes a half-meter ball, 65 m a one-meter one
const PICKUP = 0.095;
// downhill pull for a rolling ball, rolling resistance, and air drag
const PULL = 5;
const RESIST = 0.5;
const DRAG = 0.15;
const TOP_SPEED = 9;
const BOUND = 118;
const GRAVITY = 14;
// how far a ball stands off the middle of you when you walk into it
const BODY = 0.3;
// the biggest ball you can lift, and how far off you can reach one
const LIFT = 0.45;
const REACH = 3.2;
// a look this close to a ball counts as on it, so a small one at your feet is easy to take, and
// setting one down on a stack can be a little high and still land on it
const SLACK = 0.18;
const STACK_SLACK = 0.35;
// a ball sinks this much of its radius into the snow under it
const SINK = 0.15;
// packed snow gives a little where balls press together
const PACK = 0.92;
// a ball resting on just one other one rolls off unless it sits within this angle of the top
const BALANCE = 0.42;
const GONE = 0.07;
// a snowball packed in the hand to throw, and how fast a throw goes, from a flick to a full wind-up
const THROWN = 0.085;
const FLICK = 7;
const HURL = 22;
const FALL = 9.8;
// a hit knocks off snow, this many times the thrown ball's own at full speed, and a ball in a
// stack or a wall is knocked out of it by a push faster than KNOCK, for LOOSE seconds
const CHIP = 4;
const KNOCK = 0.5;
const LOOSE = 0.6;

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

void main() {
  vec3 n = normalize(vNormal);
  float lump = (sin(dot(vLocal, vec3(7.1, 3.3, 5.7))) + sin(dot(vLocal, vec3(-4.3, 8.9, 2.1)))
              + sin(dot(vLocal, vec3(3.7, -6.1, 9.4)))) * 0.012 + 0.036;
  vec3 col = vec3(0.9, 0.93, 0.98) - lump;
  col = mix(col * vec3(0.82, 0.88, 1.0), col, smoothstep(-0.3, 0.4, dot(n, uSunDir)));
  gl_FragColor = vec4(fogged(lit(col * 0.9, n), vWorld), 1.0);
}
`;

type Ball = {
  mesh: THREE.Mesh;
  pos: THREE.Vector2;
  /** height of the middle */
  y: number;
  /** falling speed, when dropped or knocked off */
  vy: number;
  vel: THREE.Vector2;
  radius: number;
  held: boolean;
  /** the balls it rests on; empty when it sits on the snow */
  under: Ball[];
  /** whether anything rests on it */
  loaded: boolean;
  /** seconds left of being knocked loose: it moves even where it rests on or holds up others */
  loose: number;
};

/** A thrown snowball in the air; `ball` is the carried ball it was, if it was one. */
type Flight = { mesh: THREE.Mesh; pos: THREE.Vector3; vel: THREE.Vector3; radius: number; ball: Ball | null };

/** Where a look meets a ball. */
type Hit = { ball: Ball; t: number; point: THREE.Vector3 };

/** A snowman's face and arms, which belong to the three balls that make it. */
type Snowman = { base: Ball; body: Ball; face: THREE.Group; arms: THREE.Group; born: number };

const coal = new THREE.MeshBasicMaterial({ color: 0x1d1c20 });
const carrot = new THREE.MeshBasicMaterial({ color: 0xe0712a });
const wood = new THREE.MeshBasicMaterial({ color: 0x5b3d25 });

// a face for a head of radius 1, looking along +z
const makeFace = (): THREE.Group => {
  const face = new THREE.Group();
  const lump = new THREE.SphereGeometry(1, 10, 8);
  const dot = (x: number, y: number, size: number): void => {
    const m = new THREE.Mesh(lump, coal);
    m.position.set(x, y, Math.sqrt(Math.max(0, 1 - x * x - y * y)) * 0.97);
    m.scale.setScalar(size);
    face.add(m);
  };
  dot(-0.33, 0.27, 0.12);
  dot(0.33, 0.27, 0.12);
  // a smile of coal, lowest in the middle
  for (let i = 0; i < 5; i++) {
    const a = (i - 2) * 0.28;
    dot(Math.sin(a) * 0.5, -0.5 + a * a * 0.45, 0.07);
  }
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.7, 10), carrot);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 0.02, 1.25);
  face.add(nose);
  return face;
};

// a stick from one point to another, for a body of radius 1
const stick = (from: THREE.Vector3, to: THREE.Vector3, thick: number): THREE.Mesh => {
  const span = to.clone().sub(from);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(thick * 0.7, thick, span.length(), 6), wood);
  m.position.copy(from).addScaledVector(span, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), span.normalize());
  return m;
};

// two twiggy arms for a body of radius 1, reaching out to either side of +z
const makeArms = (): THREE.Group => {
  const arms = new THREE.Group();
  [1, -1].forEach((side) => {
    const shoulder = new THREE.Vector3(side * 0.8, 0.2, 0);
    const hand = new THREE.Vector3(side * 1.9, 0.85, 0.1);
    const fork = shoulder.clone().lerp(hand, 0.7);
    arms.add(stick(shoulder, hand, 0.05));
    arms.add(stick(fork, fork.clone().add(new THREE.Vector3(side * 0.25, 0.4, 0)), 0.03));
    arms.add(stick(hand, hand.clone().add(new THREE.Vector3(side * 0.3, 0.05, 0)), 0.025));
  });
  return arms;
};

// pops in a little past full size and settles back
const pop = (t: number): number => {
  const x = Math.min(t, 1) - 1;
  return 1 + 2.7 * x * x * x + 1.7 * x * x;
};

/** The snowballs in the meadow. */
export class Snowballs {
  readonly group: THREE.Group = new THREE.Group();
  /** Called with the middle of a new snowman's head, and its radius, when one comes to life. */
  onSnowman: ((at: THREE.Vector3, radius: number) => void) | null = null;
  /** Called where a thrown snowball bursts or lands, with its radius. */
  onBurst: ((at: THREE.Vector3, radius: number) => void) | null = null;
  private flights: Flight[] = [];
  private balls: Ball[] = [];
  private snowmen: Map<Ball, Snowman> = new Map();
  private geometry: THREE.SphereGeometry = new THREE.SphereGeometry(1, 28, 18);
  private material: THREE.ShaderMaterial;
  private press: (stamp: Stamp) => void;
  private clock = 0;

  /** `press` draws a ball's track into the trail map. */
  constructor(shared: Shared, press: (stamp: Stamp) => void) {
    this.material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...shared } });
    this.press = press;
  }

  /** Whether you are carrying a ball. */
  get holding(): boolean {
    return this.balls.some((b) => b.held);
  }

  /**
   * F on foot: sets down the ball you carry where you look, or picks up the small ball you look
   * at, or else packs a new one just ahead of you.
   */
  use(eye: THREE.Vector3, look: THREE.Vector3): void {
    const held = this.balls.find((b) => b.held);
    if (held) {
      this.setDown(held, eye, look);
      return;
    }
    if (this.take(eye, look)) return;
    this.make(new THREE.Vector2(eye.x, eye.z).addScaledVector(flat(look), 1.2));
  }

  /** Picks up the small ball you look at, if there is one and your hands are free; true if it did. */
  take(eye: THREE.Vector3, look: THREE.Vector3): boolean {
    if (this.holding) return false;
    const hit = this.pick(eye, look, REACH, SLACK);
    if (!hit || !this.liftable(hit.ball)) return false;
    hit.ball.held = true;
    hit.ball.vel.set(0, 0);
    return true;
  }

  /** What F would do with the balls where you look, for the hint under the crosshair. */
  hint(eye: THREE.Vector3, look: THREE.Vector3): 'set down' | 'pick up' | null {
    if (this.holding) return 'set down';
    const hit = this.pick(eye, look, REACH, SLACK);
    return hit && this.liftable(hit.ball) ? 'pick up' : null;
  }

  /**
   * Throws the ball you carry, or else a small one packed in the hand, the way you look; `power`
   * runs from a flick at 0 to a full wind-up at 1.
   */
  throw(eye: THREE.Vector3, look: THREE.Vector3, power: number): void {
    const held = this.balls.find((b) => b.held);
    const radius = held ? held.radius : THROWN;
    // a heavy ball goes slower
    const speed = THREE.MathUtils.lerp(FLICK, HURL, power) * THREE.MathUtils.clamp(0.2 / radius, 0.4, 1);
    // from the right hand, a little below the eye
    const right = new THREE.Vector3(-look.z, 0, look.x).normalize();
    const pos = eye.clone().addScaledVector(right, held ? 0 : 0.25).addScaledVector(look, held ? held.radius + 0.55 : 0.3);
    pos.y -= held ? 0.45 : 0.15;
    // aimed from the hand to where the crosshair points a dozen meters out, so it flies true
    const vel = eye.clone().addScaledVector(look, 12).sub(pos).normalize().multiplyScalar(speed);
    vel.y += 1.2;
    let mesh: THREE.Mesh;
    if (held) {
      held.held = false;
      this.balls.splice(this.balls.indexOf(held), 1);
      mesh = held.mesh;
    } else {
      mesh = new THREE.Mesh(this.geometry, this.material);
      mesh.scale.setScalar(THROWN);
      this.group.add(mesh);
    }
    mesh.position.copy(pos);
    this.flights.push({ mesh, pos, vel, radius, ball: held ?? null });
  }

  /** Drops the ball you carry where it is, as when you lie down. */
  letGo(): void {
    this.balls.forEach((b) => { b.held = false; });
  }

  /** Clears every ball away. */
  clear(): void {
    [...this.balls].forEach((b) => this.remove(b));
  }

  /** Keeps you out of balls that stand fast, when they reach between your feet and your head. */
  keepOut(at: THREE.Vector2, foot: number, height: number): void {
    this.balls.forEach((b) => {
      if (b.held || !this.fixed(b)) return;
      if (b.y + b.radius < foot + 0.15 || b.y - b.radius > foot + height) return;
      const off = at.clone().sub(b.pos);
      const gap = off.length();
      const reach = b.radius + BODY;
      if (gap < reach && gap > 1e-4) at.copy(b.pos).addScaledVector(off.divideScalar(gap), reach);
    });
  }

  /**
   * Moves the balls on by a frame: melting, rolling downhill, along from your push when you walk
   * into one, off each other, and down onto whatever is under them. `you` is where you stand, or
   * null when you are in the air, and `moved` how far you went this frame; `melt` is the half-life
   * of a ball's size in seconds, and `eye` and `look` place the one you carry.
   */
  update(dt: number, you: THREE.Vector2 | null, moved: THREE.Vector2, melt: number, eye: THREE.Vector3, look: THREE.Vector3): void {
    if (dt <= 0) return;
    this.clock += dt;
    const shrink = Math.pow(0.5, dt / melt);
    [...this.balls].forEach((b) => {
      b.radius *= shrink;
      b.loose = Math.max(0, b.loose - dt);
      if (b.radius < GONE) this.remove(b);
    });

    const e = 0.5;
    this.balls.forEach((b) => {
      if (b.held) {
        // carried at your chest, just out in front
        b.pos.set(eye.x, eye.z).addScaledVector(flat(look), b.radius + 0.55);
        b.y = eye.y - 0.45;
        return;
      }
      if (this.fixed(b)) {
        b.vel.set(0, 0);
        return;
      }
      if (b.y < this.rest(b) + 0.15) {
        // the slope pulls a ball downhill; resistance holds it still on gentle ground
        const slope = new THREE.Vector2(
          heightAt(b.pos.x + e, b.pos.y) - heightAt(b.pos.x - e, b.pos.y),
          heightAt(b.pos.x, b.pos.y + e) - heightAt(b.pos.x, b.pos.y - e),
        ).divideScalar(2 * e);
        b.vel.addScaledVector(slope, -PULL * dt);
        const speed = b.vel.length();
        const slowed = Math.max(0, speed - (RESIST + DRAG * speed * speed) * dt);
        b.vel.multiplyScalar(speed > 1e-5 ? Math.min(slowed, TOP_SPEED) / speed : 0);
      }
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
    this.balls.forEach((b) => {
      if (!b.held && !this.fixed(b)) this.roll(b, dt);
    });
    this.settle(dt);
    this.balls.forEach((b) => this.place(b));
    this.dress(eye);
    this.fly(dt);
  }

  // thrown snowballs arc down until they meet a ball or the snow. A hard throw covers a meter a
  // frame, so each frame is flown in short hops that can't skip over a ball.
  private fly(dt: number): void {
    [...this.flights].forEach((f) => {
      f.vel.y -= FALL * dt;
      f.vel.multiplyScalar(1 - 0.05 * dt);
      const step = f.vel.clone().multiplyScalar(dt);
      const axis = new THREE.Vector3(step.z, 0, -step.x);
      if (axis.lengthSq() > 1e-10) f.mesh.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis.normalize(), step.length() / f.radius));
      const hops = Math.max(1, Math.ceil(step.length() / 0.1));
      step.divideScalar(hops);
      for (let i = 0; i < hops; i++) {
        f.pos.add(step);
        const target = this.balls.find((b) => !b.held && f.pos.distanceTo(new THREE.Vector3(b.pos.x, b.y, b.pos.y)) < f.radius + b.radius);
        if (target) this.knock(target, f);
        const ground = heightAt(f.pos.x, f.pos.z);
        const away = Math.abs(f.pos.x) > BOUND + 40 || Math.abs(f.pos.z) > BOUND + 40;
        if (target || away || f.pos.y - f.radius * 0.5 <= ground) {
          this.land(f, ground);
          return;
        }
      }
      f.mesh.position.copy(f.pos);
    });
  }

  // a hit knocks a little snow off what it strikes and pushes a loose ball off rolling. A ball in a
  // stack or a wall takes the weight of whatever rests on it too, but a hard enough hit knocks it
  // out all the same, and what it held up comes down; a softer one only nudges it
  private knock(target: Ball, f: Flight): void {
    const lost = f.radius ** 3 * CHIP * f.vel.length() / HURL;
    target.radius = Math.cbrt(Math.max(target.radius ** 3 - lost, 0));
    const mass = target.radius ** 3 + this.above(target);
    const share = f.radius ** 3 / (f.radius ** 3 + mass);
    const push = new THREE.Vector2(f.vel.x, f.vel.z).multiplyScalar(share * 2);
    if (!this.fixed(target)) {
      target.vel.add(push);
    } else if (push.length() > KNOCK) {
      target.loose = LOOSE;
      target.vel.copy(push);
      // a little hop, so it comes up off its seat
      target.y += 0.02;
      target.vy = push.length() * 0.3;
    } else if (!target.loaded) {
      target.pos.addScaledVector(push, 0.15);
    }
  }

  // how much snow rests on a ball, all the way up, as radius cubed
  private above(b: Ball, seen = new Set<Ball>()): number {
    let weight = 0;
    this.balls.forEach((o) => {
      if (seen.has(o) || !o.under.includes(b)) return;
      seen.add(o);
      weight += o.radius ** 3 / o.under.length + this.above(o, seen);
    });
    return weight;
  }

  // a small snowball bursts and is gone; a carried one comes down and stays, rolling on a little
  private land(f: Flight, ground: number): void {
    this.flights.splice(this.flights.indexOf(f), 1);
    const splat = Math.max(0.15, f.radius * 1.6);
    if (f.pos.y - f.radius <= ground + 0.3) {
      this.press({ ax: f.pos.x, az: f.pos.z, bx: f.pos.x, bz: f.pos.z, radius: splat, strength: 0.7, dx: 0, dz: 0, wear: 0 });
    }
    this.onBurst?.(f.pos.clone(), f.radius);
    const b = f.ball;
    if (!b) {
      this.group.remove(f.mesh);
      return;
    }
    if (this.balls.length >= MAX) this.remove(this.balls[0]);
    b.pos.set(f.pos.x, f.pos.z);
    b.y = Math.max(f.pos.y, this.rest(b));
    b.vy = 0;
    b.vel.set(f.vel.x, f.vel.z).multiplyScalar(0.25);
    b.under = [];
    this.balls.push(b);
  }

  private make(at: THREE.Vector2): void {
    if (this.balls.length >= MAX) this.remove(this.balls[0]);
    const mesh = new THREE.Mesh(this.geometry, this.material);
    mesh.rotation.set(Math.random() * 6, Math.random() * 6, 0);
    const ball: Ball = {
      mesh, pos: at.clone(), y: 0, vy: 0, vel: new THREE.Vector2(), radius: START_RADIUS, held: false, under: [], loaded: false, loose: 0,
    };
    ball.y = this.rest(ball);
    this.balls.push(ball);
    this.group.add(mesh);
    this.place(ball);
  }

  private remove(b: Ball): void {
    this.balls.splice(this.balls.indexOf(b), 1);
    this.group.remove(b.mesh);
    this.balls.forEach((o) => { o.under = o.under.filter((u) => u !== b); });
  }

  // a ball stands fast while it rests on another, or holds one up, unless a hit knocked it loose
  private fixed(b: Ball): boolean {
    return (b.under.length > 0 || b.loaded) && b.loose <= 0;
  }

  private liftable(b: Ball): boolean {
    return b.radius <= LIFT && !b.loaded;
  }

  // where a ball's middle sits when it rests on the snow
  private rest(b: Ball): number {
    return heightAt(b.pos.x, b.pos.y) + b.radius * (1 - SINK);
  }

  // the nearest ball a look meets within `reach`, or passes within `slack` of, leaving out one being carried
  private pick(eye: THREE.Vector3, look: THREE.Vector3, reach: number, slack = 0): Hit | null {
    let best: Hit | null = null;
    this.balls.forEach((ball) => {
      if (ball.held) return;
      const oc = eye.clone().sub(new THREE.Vector3(ball.pos.x, ball.y, ball.pos.y));
      const b = oc.dot(look);
      const disc = b * b - (oc.lengthSq() - (ball.radius + slack) ** 2);
      if (disc < 0) return;
      const t = -b - Math.sqrt(disc);
      if (t < 0 || t > reach || (best && t > best.t)) return;
      best = { ball, t, point: eye.clone().addScaledVector(look, t) };
    });
    return best;
  }

  // a ball set down on the upper part of another, or just over it, goes in its middle, so a stack
  // stands; set against one's side it goes beside it, and on the snow it goes where you look
  private setDown(b: Ball, eye: THREE.Vector3, look: THREE.Vector3): void {
    const hit = this.pick(eye, look, REACH + 1, STACK_SLACK);
    const ground = groundHit(eye, look, REACH + 1);
    const ahead = flat(look);
    const at = new THREE.Vector2(eye.x, eye.z).addScaledVector(ahead, 1.4);
    if (hit && (!ground || hit.t < eye.distanceTo(ground))) {
      const s = hit.ball;
      const n = hit.point.clone().sub(new THREE.Vector3(s.pos.x, s.y, s.pos.y)).normalize();
      if (hit.point.y > s.y - s.radius * 0.3) at.copy(s.pos);
      else at.set(hit.point.x, hit.point.z).addScaledVector(new THREE.Vector2(n.x, n.z).normalize(), b.radius + STACK_SLACK);
    } else if (ground) {
      at.set(ground.x, ground.z);
    }
    // never on your own toes
    const off = at.clone().sub(new THREE.Vector2(eye.x, eye.z));
    const near = b.radius + BODY + 0.1;
    if (off.length() < near) at.set(eye.x, eye.z).addScaledVector(off.lengthSq() > 1e-6 ? off.normalize() : ahead, near);
    b.pos.copy(at);
    b.held = false;
    b.vel.set(0, 0);
    b.vy = 0;
  }

  // balls bump each other apart; a ball that stands fast does not give way at all
  private collide(): void {
    for (let i = 0; i < this.balls.length; i++) {
      for (let j = i + 1; j < this.balls.length; j++) {
        const a = this.balls[i];
        const b = this.balls[j];
        if (a.held || b.held) continue;
        const ma = this.fixed(a) ? 0 : a.radius ** 3;
        const mb = this.fixed(b) ? 0 : b.radius ** 3;
        if (ma + mb === 0) continue;
        const off = b.pos.clone().sub(a.pos);
        const gap = off.length();
        const rise = b.y - a.y;
        const reach = (a.radius + b.radius) * PACK;
        const dist = Math.hypot(gap, rise);
        // one sitting on the other is for settling to sort out, not a bump
        if (dist >= reach || gap < 1e-4 || Math.abs(rise) / dist > 0.5) continue;
        off.divideScalar(gap);
        const overlap = reach - dist;
        a.pos.addScaledVector(off, -overlap * ma / (ma + mb));
        b.pos.addScaledVector(off, overlap * mb / (ma + mb));
        // a soft, snowy bump: they share their speed along the line between them
        const closing = a.vel.dot(off) - b.vel.dot(off);
        if (closing <= 0) continue;
        if (ma === 0) b.vel.addScaledVector(off, closing * 1.3);
        else if (mb === 0) a.vel.addScaledVector(off, -closing * 1.3);
        else {
          const kick = closing * 1.4 / (ma + mb);
          a.vel.addScaledVector(off, -kick * mb);
          b.vel.addScaledVector(off, kick * ma);
        }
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
    if (dist < 1e-4) return;
    // turn about the axis across the way it rolls, by the distance over the radius
    const axis = new THREE.Vector3(step.y, 0, -step.x).normalize();
    b.mesh.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, dist / b.radius));
    // only rolling on the snow picks it up and leaves a track
    if (b.y > this.rest(b) + 0.15) return;
    b.radius = Math.sqrt(b.radius * b.radius + PICKUP * dist / (2 * Math.PI));
    const dir = step.clone().divideScalar(dist);
    this.press({ ax: from.x, az: from.y, bx: b.pos.x, bz: b.pos.y, radius: b.radius * 0.8 + 0.08, strength: 1, dx: dir.x, dz: dir.y, wear: 0 });
  }

  // from the lowest up, each ball finds what it rests on: the snow, or the tops of balls under it.
  // It falls onto that, and a ball balanced on just one other rolls off unless it sits near the top.
  private settle(dt: number): void {
    const order = this.balls.filter((b) => !b.held).sort((a, b) => a.y - b.y);
    order.forEach((b) => { b.loaded = false; });
    const done: Ball[] = [];
    order.forEach((b) => {
      const ground = this.rest(b);
      const seats: [Ball, number][] = [];
      done.forEach((s) => {
        const gap = b.pos.distanceTo(s.pos);
        const reach = (b.radius + s.radius) * PACK;
        if (gap >= reach) return;
        const up = Math.sqrt(reach * reach - gap * gap);
        // touching its side is not sitting on it
        if (up / reach < 0.5) return;
        seats.push([s, s.y + up]);
      });
      const top = Math.max(ground, ...seats.map(([, y]) => y));
      b.under = top > ground + 1e-3 ? seats.filter(([, y]) => y > top - 0.05).map(([s]) => s) : [];
      b.under.forEach((s) => { s.loaded = true; });
      if (b.under.length === 1) {
        const off = b.pos.clone().sub(b.under[0].pos);
        const reach = (b.radius + b.under[0].radius) * PACK;
        if (off.length() / reach > BALANCE) b.pos.addScaledVector(off.normalize(), 1.2 * dt);
      }
      if (b.y > top + 1e-3) {
        b.vy -= GRAVITY * dt;
        b.y = Math.max(top, b.y + b.vy * dt);
        // rolling down a slope keeps to the snow rather than skipping off it
        if (b.y - top < 0.15 && b.under.length === 0 && b.vy > -2) b.y = top;
      } else {
        b.y = top;
      }
      if (b.y === top) b.vy = 0;
      done.push(b);
    });
  }

  private place(b: Ball): void {
    b.mesh.position.set(b.pos.x, b.y, b.pos.y);
    b.mesh.scale.setScalar(b.radius);
  }

  // three balls stacked one on another come to life. Walls don't: their balls sit between two.
  private dress(eye: THREE.Vector3): void {
    const stacked = (top: Ball, under: Ball): boolean => top.under.length === 1 && top.under[0] === under;
    this.snowmen.forEach((man, head) => {
      const whole = this.balls.includes(head) && !head.held && stacked(head, man.body) && stacked(man.body, man.base)
                    && man.base.under.length === 0;
      if (whole) return;
      this.group.remove(man.face, man.arms);
      this.snowmen.delete(head);
    });
    this.balls.forEach((head) => {
      if (this.snowmen.has(head) || head.held) return;
      const body = head.under[0];
      if (!body || !stacked(head, body)) return;
      const base = body.under[0];
      if (!base || !stacked(body, base) || base.under.length > 0) return;
      const face = makeFace();
      const arms = makeArms();
      // it turns to look at whoever made it
      const yaw = Math.atan2(eye.x - head.pos.x, eye.z - head.pos.y);
      face.rotation.y = yaw;
      arms.rotation.y = yaw;
      this.group.add(face, arms);
      this.snowmen.set(head, { base, body, face, arms, born: this.clock });
      this.onSnowman?.(new THREE.Vector3(head.pos.x, head.y, head.pos.y), head.radius);
    });
    this.snowmen.forEach((man, head) => {
      const grown = pop((this.clock - man.born) / 0.45);
      man.face.position.set(head.pos.x, head.y, head.pos.y);
      man.face.scale.setScalar(head.radius * grown);
      man.arms.position.set(man.body.pos.x, man.body.y, man.body.pos.y);
      man.arms.scale.setScalar(man.body.radius * grown);
    });
  }
}

// the way you look, along the ground
const flat = (look: THREE.Vector3): THREE.Vector2 => {
  const v = new THREE.Vector2(look.x, look.z);
  return v.lengthSq() > 1e-6 ? v.normalize() : new THREE.Vector2(0, -1);
};
