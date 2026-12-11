import * as THREE from 'three';

import { groundHit, heightAt } from './world/terrain';
import { Stamp } from './world/trail';

// You, in the meadow, moving the way Minecraft's creative mode does. On foot your steps press a
// path; holding the mouse brushes the grass where you look. Lie down and you can roll over and
// over through the grass, or lie still and sweep arms and legs into an angel. Double-tap Space to
// fly up and see your traces from above; the brush still reaches the ground from up there.
// In snow your feet leave prints instead of a pressed swath, lying down leaves the shape of you,
// the angel waits for you to ask for it (F, or a click), and F on your feet is for snowballs.

/** How you are moving through the meadow. */
export type Mode = 'walk' | 'fly' | 'lying';

/** Called for each touch, with the area it covers in square meters. */
export type Touch = (stamp: Stamp, area: number, at: THREE.Vector3) => void;

const EYE = 1.65;
const SNEAK_EYE = 1.35;
const LYING = 0.28;
const CEILING = 160;
const BOUND = 118;
const GRAVITY = 14;
const ANGEL_SECONDS = 9;
// a snow angel is two full sweeps of the arms
const SNOW_ANGEL_SECONDS = (2 * 2 * Math.PI) / 2.2;
// snow prints: one every stride, each foot this far off your middle
const STRIDE = 0.7;
const FOOT_OFF = 0.17;
// rolling: sideways speed in m/s, and the body's radius, which turns that distance into turning
const ROLL_SPEED = 1.3;
const BODY_RADIUS = 0.26;
// a second press within this many milliseconds is a double-tap
const DOUBLE_TAP = 300;
// wear a footstep adds per meter; about five passes over a spot wear it down to dirt
const STEP_WEAR = 0.35;
// a thumb stick pushed this far, mostly forward, sprints
const STICK_SPRINT = 0.92;
// a look stick pushed to its rim turns the view this many radians a second
const TURN_RATE = 2.4;

const ease = (dt: number, rate: number): number => 1 - Math.exp(-dt * rate);

/** Position, view and the touches they make. */
export class Player {
  mode: Mode = 'walk';
  brushing = false;
  sprinting = false;
  rolling = false;
  /** A thumb stick's push, from -1 to 1: x to the right, y forward. */
  readonly stick: THREE.Vector2 = new THREE.Vector2();
  /** A look stick's push, from -1 to 1: x to the right, y up; held, it keeps turning the view. */
  readonly turn: THREE.Vector2 = new THREE.Vector2();
  /** Where a finger touches the screen, from -1 to 1 each way; the hand reaches there instead of where you look. */
  pointing: THREE.Vector2 | null = null;
  /** Whether the meadow is under snow. */
  snow = false;
  /** In snow, whether a snow angel is being swept right now. */
  angeling = false;
  /** Called with the middle of the body when an angel is finished. */
  onAngel: ((at: THREE.Vector2) => void) | null = null;
  /** In snow, called when F is pressed on your feet or in the air: for packing, lifting and setting down snowballs. */
  onUse: (() => void) | null = null;
  /** Nudges where you stand out of anything solid, given the height of your feet and how tall you are. */
  keepOut: ((at: THREE.Vector2, foot: number, height: number) => void) | null = null;
  readonly camera: THREE.PerspectiveCamera;
  private keys: Set<string> = new Set();
  private taps: Map<string, number> = new Map();
  private x = 0;
  private z = 0;
  private yaw = 0;
  private pitch = -0.08;
  private aim: number | null = null;
  // eye height above the ground underfoot, and how fast it is changing
  private alt = EYE;
  private climb = 0;
  private drift: THREE.Vector2 = new THREE.Vector2();
  private lastStep: THREE.Vector2 = new THREE.Vector2();
  private lastBrush: THREE.Vector3 | null = null;
  private leftFoot = false;
  private angelTime = 0;
  private lying = 0;
  // how far over you have rolled, in radians about the line from head to feet
  private roll = 0;
  private touch: Touch;

  constructor(camera: THREE.PerspectiveCamera, touch: Touch) {
    this.camera = camera;
    this.camera.rotation.order = 'YXZ';
    this.touch = touch;
  }

  /** Where you stand, or where your feet are when lying. */
  get feet(): THREE.Vector2 {
    return new THREE.Vector2(this.x, this.z);
  }

  /** In snow, whether lying here could make an angel now. */
  get canAngel(): boolean {
    return this.snow && this.mode === 'lying' && this.lying > 0.85 && !this.rolling && !this.angeling;
  }

  private get grounded(): boolean {
    return this.mode !== 'fly' && this.alt <= EYE + 0.01 && this.climb <= 0;
  }

  /** Turns the view by a mouse movement in pixels. */
  look(dx: number, dy: number): void {
    this.yaw -= dx * 0.0022;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.0022, -1.55, 1.55);
    this.aim = null;
  }

  /** A key went down; returns true when it was one of ours. */
  press(code: string, repeat: boolean): boolean {
    this.keys.add(code);
    if (!repeat) {
      const now = performance.now();
      const doubled = now - (this.taps.get(code) ?? -Infinity) < DOUBLE_TAP;
      // a third press starts a new double-tap rather than finishing another
      this.taps.set(code, doubled ? -Infinity : now);
      if (code === 'KeyE') this.setMode(this.mode === 'lying' ? 'walk' : 'lying');
      else if (code === 'KeyF') this.make();
      else if (code === 'KeyW' && doubled) this.sprinting = true;
      else if (code === 'Space' && doubled && this.mode !== 'lying') {
        this.setMode(this.mode === 'fly' ? 'walk' : 'fly');
      } else if (code === 'Space' && this.mode === 'walk' && this.grounded) this.climb = 4.6;
    }
    return ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyF', 'Space',
            'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code);
  }

  /** A key came up. */
  release(code: string): void {
    this.keys.delete(code);
    if (code === 'KeyW') this.sprinting = false;
  }

  /** Lets go of every key, as when the window loses focus. */
  releaseAll(): void {
    this.keys.clear();
    this.stick.set(0, 0);
    this.turn.set(0, 0);
    this.pointing = null;
    this.brushing = false;
    this.sprinting = false;
  }

  /** In snow: lying down, starts a snow angel; otherwise it is for the snowballs. */
  make(): void {
    if (!this.snow) return;
    if (this.canAngel) {
      this.angeling = true;
      this.angelTime = 0;
    } else if (this.mode !== 'lying') {
      this.onUse?.();
    }
  }

  private setMode(mode: Mode): void {
    if (mode === 'lying' && !this.grounded) return;
    this.mode = mode;
    this.angelTime = 0;
    this.angeling = false;
    this.lastBrush = null;
    // taking off or letting go starts from a standstill, as in Minecraft
    this.climb = 0;
    if (mode === 'lying') this.aim = 0.75;
    else if (mode === 'walk' && this.pitch > 0.6) this.aim = 0;
  }

  /** Moves, steps, brushes and places the camera for a frame `dt` seconds long. */
  update(dt: number): void {
    const held = (...codes: string[]): number => (codes.some((c) => this.keys.has(c)) ? 1 : 0);
    const forward = THREE.MathUtils.clamp(held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown') + this.stick.y, -1, 1);
    const strafe = THREE.MathUtils.clamp(held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft') + this.stick.x, -1, 1);
    const shift = held('ShiftLeft', 'ShiftRight');
    if (this.stick.length() > STICK_SPRINT && this.stick.y > 0.7 && this.mode !== 'lying') this.sprinting = true;
    if (forward <= 0) this.sprinting = false;

    // gentle near the middle for aiming, quick at the rim for turning round
    if (this.turn.lengthSq() > 0) {
      const rate = TURN_RATE * this.turn.length() * dt;
      this.yaw -= this.turn.x * rate;
      this.pitch = THREE.MathUtils.clamp(this.pitch + this.turn.y * rate, -1.55, 1.55);
      this.aim = null;
    }
    if (this.aim !== null) {
      this.pitch += (this.aim - this.pitch) * ease(dt, 3);
      if (Math.abs(this.aim - this.pitch) < 0.01) this.aim = null;
    }

    const ahead = new THREE.Vector2(-Math.sin(this.yaw), -Math.cos(this.yaw));
    const right = new THREE.Vector2(Math.cos(this.yaw), -Math.sin(this.yaw));
    const move = ahead.clone().multiplyScalar(forward).add(right.clone().multiplyScalar(strafe));
    if (move.lengthSq() > 1) move.normalize();

    if (this.mode === 'walk') {
      const sneaking = shift === 1 && this.grounded;
      move.multiplyScalar((sneaking ? 1.4 : this.sprinting ? 6.5 : 3.6) * dt);
      if (this.grounded) {
        // standing up, crouching to sneak, or getting up off the grass
        this.alt += ((sneaking ? SNEAK_EYE : EYE) - this.alt) * ease(dt, this.alt < LYING + 0.5 ? 2.5 : 8);
      } else {
        this.climb -= GRAVITY * dt;
        this.alt += this.climb * dt;
        if (this.alt <= EYE) {
          this.alt = EYE;
          this.climb = 0;
        }
      }
    } else if (this.mode === 'fly') {
      // level flight: WASD keeps your height, Space rises, Shift sinks, and both ease in and out
      const speed = this.sprinting ? 20 : 10;
      this.drift.lerp(move.multiplyScalar(speed), ease(dt, 6));
      move.copy(this.drift).multiplyScalar(dt);
      this.climb += ((held('Space') - shift) * 8 - this.climb) * ease(dt, 8);
      this.alt = Math.min(this.alt + this.climb * dt, CEILING);
      // sinking onto the ground lands you
      if (this.alt <= EYE) {
        this.alt = EYE;
        this.setMode('walk');
      }
    } else {
      // lying down: A and D roll you over sideways, W and S shuffle you along your length
      this.rolling = this.lying > 0.85 && (forward !== 0 || strafe !== 0);
      if (this.rolling) {
        move.copy(right).multiplyScalar(strafe * ROLL_SPEED).addScaledVector(ahead, forward * 0.5).multiplyScalar(dt);
        this.roll += (strafe * ROLL_SPEED * dt) / BODY_RADIUS;
      } else {
        move.set(0, 0);
      }
      this.alt += (LYING - this.alt) * ease(dt, 2.2);
    }
    if (this.mode !== 'lying') {
      this.rolling = false;
      // getting up rights you the shorter way round
      this.roll = Math.atan2(Math.sin(this.roll), Math.cos(this.roll));
      this.roll *= 1 - ease(dt, 4);
    }
    if (this.mode !== 'fly') this.drift.set(0, 0);
    this.x = THREE.MathUtils.clamp(this.x + move.x, -BOUND, BOUND);
    this.z = THREE.MathUtils.clamp(this.z + move.y, -BOUND, BOUND);
    if (this.keepOut) {
      const at = new THREE.Vector2(this.x, this.z);
      this.keepOut(at, heightAt(this.x, this.z) + Math.max(0, this.alt - EYE), this.mode === 'lying' ? 0.5 : 1.8);
      this.x = at.x;
      this.z = at.y;
    }

    this.place(dt, ahead);
    this.step();
    this.brush();
    if (this.mode === 'lying') this.lie(dt, ahead, right, move);
  }

  private place(dt: number, ahead: THREE.Vector2): void {
    // lying down falls backward, so the head ends up a body's length behind the feet
    this.lying += ((this.mode === 'lying' ? 1 : 0) - this.lying) * ease(dt, 2.5);
    const cx = this.x - ahead.x * 1.5 * this.lying;
    const cz = this.z - ahead.y * 1.5 * this.lying;
    this.camera.position.set(cx, heightAt(cx, cz) + this.alt, cz);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
    // a roll turns the whole view about the line from head to feet: sky, side, grass, side, sky
    if (this.roll !== 0) {
      const spin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(ahead.x, 0, ahead.y), this.roll);
      this.camera.quaternion.premultiply(spin);
    }
  }

  private step(): void {
    const here = new THREE.Vector2(this.x, this.z);
    const walked = here.distanceTo(this.lastStep);
    const onFoot = this.mode === 'walk' && this.grounded;
    if (!onFoot || walked > 3) {
      this.lastStep.copy(here);
      return;
    }
    if (this.snow) {
      this.print(here, walked);
      return;
    }
    if (walked < 0.15) return;
    const dir = here.clone().sub(this.lastStep).normalize();
    const radius = 0.42;
    this.touch(
      { ax: this.lastStep.x, az: this.lastStep.y, bx: here.x, bz: here.y, radius, strength: 0.95, dx: dir.x, dz: dir.y, wear: STEP_WEAR },
      walked * radius * 2,
      new THREE.Vector3(here.x, heightAt(here.x, here.y), here.y),
    );
    this.lastStep.copy(here);
  }

  // one footprint a stride, left and right in turn, each a short oval pressed along the way you walk
  private print(here: THREE.Vector2, walked: number): void {
    if (walked < STRIDE) return;
    const dir = here.clone().sub(this.lastStep).normalize();
    const side = new THREE.Vector2(-dir.y, dir.x).multiplyScalar(this.leftFoot ? FOOT_OFF : -FOOT_OFF);
    this.leftFoot = !this.leftFoot;
    const heel = here.clone().add(side).addScaledVector(dir, -0.1);
    const toe = here.clone().add(side).addScaledVector(dir, 0.1);
    this.touch(
      // wear by the stride rather than the print, so paths still pack down in about five passes
      { ax: heel.x, az: heel.y, bx: toe.x, bz: toe.y, radius: 0.16, strength: 0.95, dx: dir.x, dz: dir.y, wear: STEP_WEAR * walked / 0.2 },
      walked * 0.84,
      new THREE.Vector3(here.x, heightAt(here.x, here.y), here.y),
    );
    this.lastStep.copy(here);
  }

  private brush(): void {
    if (!this.brushing || this.mode === 'lying') {
      this.lastBrush = null;
      return;
    }
    const dir = new THREE.Vector3();
    // the camera was just placed, so bring its matrix up to date before casting through the finger
    if (this.pointing) this.camera.updateMatrixWorld();
    if (this.pointing) dir.set(this.pointing.x, this.pointing.y, 0.5).unproject(this.camera).sub(this.camera.position).normalize();
    else this.camera.getWorldDirection(dir);
    const reach = this.mode === 'walk' ? 5 : 500;
    const hit = groundHit(this.camera.position, dir, reach);
    if (!hit) {
      this.lastBrush = null;
      return;
    }
    // from high up a hand would be invisible, so the brush widens with height
    const radius = this.mode === 'walk' ? 0.5 : THREE.MathUtils.clamp(this.alt * 0.03, 0.7, 2.6);
    const from = this.lastBrush && this.lastBrush.distanceTo(hit) < radius * 6 ? this.lastBrush : hit;
    const swept = new THREE.Vector2(hit.x - from.x, hit.z - from.z);
    const length = swept.length();
    if (this.lastBrush && length < radius * 0.1) return;
    if (length > 1e-3) swept.divideScalar(length);
    this.touch(
      { ax: from.x, az: from.z, bx: hit.x, bz: hit.z, radius, strength: 1, dx: swept.x, dz: swept.y, wear: 0 },
      length * radius * 2 + (this.lastBrush ? 0 : Math.PI * radius * radius),
      hit,
    );
    this.lastBrush = hit;
  }

  private lie(dt: number, ahead: THREE.Vector2, right: THREE.Vector2, moved: THREE.Vector2): void {
    if (this.lying < 0.85) return;
    const along = (from: number): THREE.Vector2 => new THREE.Vector2(this.x, this.z).addScaledVector(ahead, -from);
    const ground = new THREE.Vector3(this.x, heightAt(this.x, this.z), this.z);
    if (this.rolling) {
      // rolling flattens a swath as long as you are, pushed the way you roll; stopping starts a new angel
      this.angelTime = 0;
      this.angeling = false;
      const head = along(1.6);
      const feet = along(0);
      const dir = moved.clone().normalize();
      const stamp: Stamp = { ax: head.x, az: head.y, bx: feet.x, bz: feet.y, radius: 0.38, strength: 1, dx: dir.x, dz: dir.y, wear: 0 };
      this.touch(stamp, moved.length() * 1.7, ground);
      return;
    }
    // in grass lying still sweeps an angel by itself; in snow you lie in your own shape until you ask
    const sweeping = !this.snow || this.angeling;
    const seconds = this.snow ? SNOW_ANGEL_SECONDS : ANGEL_SECONDS;
    if (sweeping) {
      const before = this.angelTime;
      this.angelTime += dt;
      if (this.angelTime > seconds) {
        if (before <= seconds) this.onAngel?.(along(0.8));
        this.angeling = false;
        if (!this.snow) return;
      }
    }
    // arms sweep from the hips up past the head and back; legs open and close with them
    const sweep = this.angeling || !this.snow ? 0.5 - 0.5 * Math.cos(this.angelTime * 2.2) : 0;
    const arm = THREE.MathUtils.lerp(0.3, 2.7, sweep);
    const leg = THREE.MathUtils.lerp(0.05, 0.42, sweep);
    const reach = (at: THREE.Vector2, angle: number, side: number, length: number): THREE.Vector2 =>
      at.clone()
        .addScaledVector(ahead, Math.cos(angle) * length)
        .addScaledVector(right, Math.sin(angle) * side * length);
    const shoulders = along(1.25);
    const hips = along(0.75);
    const limbs: [THREE.Vector2, THREE.Vector2, number][] = [
      [along(1.6), along(0), 0.3],
      [shoulders, reach(shoulders, arm, 1, 0.75), 0.17],
      [shoulders, reach(shoulders, arm, -1, 0.75), 0.17],
      [hips, reach(hips, leg, 1, 0.8), 0.2],
      [hips, reach(hips, leg, -1, 0.8), 0.2],
    ];
    // an angel covers about three square meters, counted out over the sweeping
    limbs.forEach(([a, b, radius], i) => {
      this.touch({ ax: a.x, az: a.y, bx: b.x, bz: b.y, radius, strength: 1, dx: 0, dz: 0, wear: 0 }, i === 0 && sweeping ? dt * 0.35 : 0, ground);
    });
  }
}
