// Playing with thumbs on a phone or tablet. A finger on the grass touches it, right where it is,
// and dragging runs your hand through it. The stick sits faintly in the bottom left corner for
// walking (push it all the way forward to sprint); holding look and dragging turns the view. The
// other buttons stand in for keys: jump is Space, so a double-tap flies and holding it rises,
// down is Shift, lie is E.

import * as THREE from 'three';

import { Player } from './player';

// how far the stick's knob travels from its middle, in css pixels
const STICK_REACH = 48;
// a push smaller than this, of the reach, is a resting thumb rather than a step
const STICK_DEAD = 0.15;
// a touch drag turns the view this much more than the same mouse movement
const LOOK_GAIN = 1.5;

/** The page's pieces the thumbs work with. */
export type ThumbsOptions = {
  /** the grass, where a finger touches */
  surface: HTMLElement;
  /** the stick in the corner, and its knob */
  stick: HTMLElement;
  knob: HTMLElement;
  /** held and dragged to turn the view */
  look: HTMLElement;
  /** buttons that hold a key down, named by `data-key` */
  buttons: HTMLButtonElement[];
  /** whether thumbs move you now: in the meadow, not behind the menu */
  active: () => boolean;
};

/** Thumbs on a touch screen, turned into the player's walking, looking, touching and keys. */
export class Thumbs {
  private player: Player;
  private opts: ThumbsOptions;
  private walking: number | null = null;
  private touching: number | null = null;
  // the thumbs looking, by touch id, at where each last was
  private looking: Map<number, { x: number; y: number }> = new Map();

  constructor(player: Player, opts: ThumbsOptions) {
    this.player = player;
    this.opts = opts;
    const { surface, stick, look, buttons } = opts;
    // passive: false lets these keep the browser from scrolling, zooming or faking a mouse click
    const listen = (target: HTMLElement, type: string, fn: (e: TouchEvent) => void): void =>
      target.addEventListener(type, fn as EventListener, { passive: false });

    listen(surface, 'touchstart', (e) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      if (!opts.active() || this.touching !== null) return;
      this.touching = t.identifier;
      this.point(t);
      this.player.brushing = true;
    });
    listen(stick, 'touchstart', (e) => {
      e.preventDefault();
      if (!opts.active() || this.walking !== null) return;
      this.walking = e.changedTouches[0].identifier;
      stick.classList.add('held');
      this.move(e.changedTouches[0]);
    });
    listen(look, 'touchstart', (e) => {
      e.preventDefault();
      if (!opts.active()) return;
      const t = e.changedTouches[0];
      look.classList.add('held');
      this.looking.set(t.identifier, { x: t.clientX, y: t.clientY });
    });
    buttons.forEach((button) => {
      const key = button.dataset.key as string;
      listen(button, 'touchstart', (e) => {
        e.preventDefault();
        if (!opts.active()) return;
        button.classList.add('held');
        this.player.press(key, false);
      });
      const up = (): void => {
        button.classList.remove('held');
        this.player.release(key);
      };
      listen(button, 'touchend', up);
      listen(button, 'touchcancel', up);
    });
    // moves and lifts are heard on the whole page, since a thumb wanders off what it first touched
    document.addEventListener('touchmove', (e) => {
      Array.from(e.changedTouches).forEach((t) => this.move(t));
    }, { passive: true });
    const lift = (e: TouchEvent): void => {
      Array.from(e.changedTouches).forEach((t) => {
        if (this.looking.delete(t.identifier) && !this.looking.size) look.classList.remove('held');
        if (this.walking === t.identifier) this.stopWalking();
        if (this.touching === t.identifier) this.stopTouching();
      });
    };
    document.addEventListener('touchend', lift);
    document.addEventListener('touchcancel', lift);
  }

  /** Lets go of every thumb, as when the menu opens. */
  releaseAll(): void {
    this.looking.clear();
    this.stopWalking();
    this.stopTouching();
    [this.opts.look, ...this.opts.buttons].forEach((b) => b.classList.remove('held'));
  }

  private stopWalking(): void {
    this.walking = null;
    this.player.stick.set(0, 0);
    this.opts.knob.style.transform = '';
    this.opts.stick.classList.remove('held');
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

  private move(t: Touch): void {
    if (this.touching === t.identifier) {
      this.point(t);
      return;
    }
    if (this.walking === t.identifier) {
      const box = this.opts.stick.getBoundingClientRect();
      let dx = t.clientX - (box.left + box.width / 2);
      let dy = t.clientY - (box.top + box.height / 2);
      const far = Math.hypot(dx, dy);
      if (far > STICK_REACH) {
        dx *= STICK_REACH / far;
        dy *= STICK_REACH / far;
      }
      this.opts.knob.style.transform = `translate(${dx}px, ${dy}px)`;
      // screen up is forward
      if (far < STICK_DEAD * STICK_REACH) this.player.stick.set(0, 0);
      else this.player.stick.set(dx / STICK_REACH, -dy / STICK_REACH);
      return;
    }
    const last = this.looking.get(t.identifier);
    if (!last) return;
    this.player.look((t.clientX - last.x) * LOOK_GAIN, (t.clientY - last.y) * LOOK_GAIN);
    last.x = t.clientX;
    last.y = t.clientY;
  }
}
