// Playing with thumbs on a phone or tablet. A finger on the grass touches it, right where it is,
// and dragging runs your hand through it. Two sticks wait faintly in the bottom corners, each
// named until a thumb is on it: walk on the left (push it all the way forward to sprint) and look
// on the right, which keeps turning the view for as long as it is held over. The buttons ring
// the look stick and stand in for keys: jump is Space, so a double-tap flies and holding it rises,
// down is Shift, lie is E, and in snow the snow button is F. Throw winds up while it is held.

import * as THREE from 'three';

import { Player } from './player';

// how far a stick's knob travels from its middle, in css pixels
const STICK_REACH = 48;
// a push smaller than this, of the reach, is a resting thumb rather than a step
const STICK_DEAD = 0.15;
// the buttons sit on an arc round the look stick: at least this far from its middle, in css
// pixels, and farther when there are enough that neighbors would be closer than SPACING apart;
// the arc runs from low on its left round over the top to a little past it, in degrees counterclockwise
const RING = 116;
const SPACING = 72;
const RING_FROM = 205;
const RING_TO = 70;

/** The page's pieces the thumbs work with. */
export type ThumbsOptions = {
  /** the grass, where a finger touches */
  surface: HTMLElement;
  /** the walking and looking sticks, each with a `.knob` inside */
  walk: HTMLElement;
  look: HTMLElement;
  /** buttons round the look stick: each holds a key down, named by `data-key`, or does an act, named by `data-act` */
  buttons: HTMLButtonElement[];
  /** the acts, told when their button goes down and comes up */
  acts: { [name: string]: (down: boolean) => void };
  /** a finger landing on the grass, which may be taken for something else; true when it was */
  tap: () => boolean;
  /** whether thumbs move you now: in the meadow, not behind the menu */
  active: () => boolean;
};

// one stick: a thumb on it pushes `out`, from -1 to 1 each way with up positive
class Stick {
  thumb: number | null = null;
  private host: HTMLElement;
  private knob: HTMLElement;
  private out: THREE.Vector2;

  constructor(host: HTMLElement, out: THREE.Vector2) {
    this.host = host;
    this.knob = host.querySelector('.knob') as HTMLElement;
    this.out = out;
  }

  grab(t: Touch): void {
    this.thumb = t.identifier;
    this.host.classList.add('held');
    this.move(t);
  }

  move(t: Touch): void {
    const box = this.host.getBoundingClientRect();
    let dx = t.clientX - (box.left + box.width / 2);
    let dy = t.clientY - (box.top + box.height / 2);
    const far = Math.hypot(dx, dy);
    if (far > STICK_REACH) {
      dx *= STICK_REACH / far;
      dy *= STICK_REACH / far;
    }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    if (far < STICK_DEAD * STICK_REACH) this.out.set(0, 0);
    else this.out.set(dx / STICK_REACH, -dy / STICK_REACH);
  }

  letGo(): void {
    this.thumb = null;
    this.out.set(0, 0);
    this.knob.style.transform = '';
    this.host.classList.remove('held');
  }
}

/** Thumbs on a touch screen, turned into the player's walking, looking, touching and keys. */
export class Thumbs {
  private player: Player;
  private opts: ThumbsOptions;
  private sticks: Stick[];
  private touching: number | null = null;
  private arranged = '';

  constructor(player: Player, opts: ThumbsOptions) {
    this.player = player;
    this.opts = opts;
    const { surface, buttons } = opts;
    // passive: false lets these keep the browser from scrolling, zooming or faking a mouse click
    const listen = (target: HTMLElement, type: string, fn: (e: TouchEvent) => void): void =>
      target.addEventListener(type, fn as EventListener, { passive: false });

    listen(surface, 'touchstart', (e) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      if (!opts.active() || this.touching !== null || opts.tap()) return;
      this.touching = t.identifier;
      this.point(t);
      this.player.brushing = true;
    });
    this.sticks = [new Stick(opts.walk, player.stick), new Stick(opts.look, player.turn)];
    this.sticks.forEach((stick, i) => {
      listen([opts.walk, opts.look][i], 'touchstart', (e) => {
        e.preventDefault();
        if (opts.active() && stick.thumb === null) stick.grab(e.changedTouches[0]);
      });
    });
    buttons.forEach((button) => {
      const { key, act } = button.dataset;
      listen(button, 'touchstart', (e) => {
        e.preventDefault();
        if (!opts.active()) return;
        button.classList.add('held');
        if (act) opts.acts[act](true);
        else this.player.press(key as string, false);
      });
      const up = (): void => {
        if (!button.classList.contains('held')) return;
        button.classList.remove('held');
        if (act) opts.acts[act](false);
        else this.player.release(key as string);
      };
      listen(button, 'touchend', up);
      listen(button, 'touchcancel', up);
    });
    // moves and lifts are heard on the whole page, since a thumb wanders off what it first touched
    document.addEventListener('touchmove', (e) => {
      Array.from(e.changedTouches).forEach((t) => {
        if (this.touching === t.identifier) this.point(t);
        this.sticks.forEach((stick) => stick.thumb === t.identifier && stick.move(t));
      });
    }, { passive: true });
    const lift = (e: TouchEvent): void => {
      Array.from(e.changedTouches).forEach((t) => {
        if (this.touching === t.identifier) this.stopTouching();
        this.sticks.forEach((stick) => stick.thumb === t.identifier && stick.letGo());
      });
    };
    document.addEventListener('touchend', lift);
    document.addEventListener('touchcancel', lift);
  }

  /** Lets go of every thumb, as when the menu opens. */
  releaseAll(): void {
    this.stopTouching();
    this.sticks.forEach((stick) => stick.letGo());
    this.opts.buttons.forEach((b) => b.classList.remove('held'));
  }

  /** Spaces the shown buttons evenly round the look stick, whenever which are shown changes. */
  arrange(): void {
    const shown = this.opts.buttons.filter((b) => !b.hidden);
    const key = shown.map((b) => b.id).join(' ');
    // a hidden stick has no size yet to ring
    const middle = this.opts.look.offsetWidth / 2;
    if (key === this.arranged || !middle) return;
    this.arranged = key;
    const step = THREE.MathUtils.degToRad(Math.abs(RING_TO - RING_FROM) / Math.max(shown.length - 1, 1));
    const ring = Math.max(RING, SPACING / (2 * Math.sin(step / 2)));
    shown.forEach((b, i) => {
      const along = shown.length > 1 ? i / (shown.length - 1) : 0.5;
      const angle = THREE.MathUtils.degToRad(RING_FROM + (RING_TO - RING_FROM) * along);
      b.style.left = `${middle + Math.cos(angle) * ring}px`;
      b.style.top = `${middle - Math.sin(angle) * ring}px`;
    });
  }

  private stopTouching(): void {
    this.touching = null;
    this.player.brushing = false;
    this.player.pointing = null;
  }

  // where the finger is, as the player's hand wants it: -1 to 1 across, and up
  private point(t: Touch): void {
    const x = (t.clientX / window.innerWidth) * 2 - 1;
    const y = 1 - (t.clientY / window.innerHeight) * 2;
    if (this.player.pointing) this.player.pointing.set(x, y);
    else this.player.pointing = new THREE.Vector2(x, y);
  }
}
