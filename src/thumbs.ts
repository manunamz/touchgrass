// Playing with thumbs on a phone or tablet. A thumb that lands on the left half of the screen
// grows a stick under it for walking (push it all the way forward to sprint); a thumb on the right
// half drags to look. The buttons stand in for keys: jump is Space, so a double-tap flies and
// holding it rises, down is Shift, lie is E. Holding touch runs your hand through the grass, and
// dragging it looks at the same time, so one thumb can sweep the grass where you look.

import { Player } from './player';

// how far the stick's knob travels from where the thumb landed, in css pixels
const STICK_REACH = 48;
// a touch drag turns the view this much more than the same mouse movement
const LOOK_GAIN = 1.5;
// a push smaller than this, of the reach, is a resting thumb rather than a step
const STICK_DEAD = 0.15;

/** The page's pieces the thumbs work with. */
export type ThumbsOptions = {
  /** where thumbs land to walk and look */
  surface: HTMLElement;
  /** the stick drawn under the walking thumb, and its knob */
  stick: HTMLElement;
  knob: HTMLElement;
  /** buttons that hold a key down, named by `data-key`; `brush` is the hand */
  buttons: HTMLButtonElement[];
  /** whether thumbs move you now: in the meadow, not behind the menu */
  active: () => boolean;
};

/** Thumbs on a touch screen, turned into the player's walking, looking and keys. */
export class Thumbs {
  private player: Player;
  private opts: ThumbsOptions;
  private walking: { id: number; x: number; y: number } | null = null;
  // the thumbs looking, by touch id, at where each last was
  private looking: Map<number, { x: number; y: number }> = new Map();

  constructor(player: Player, opts: ThumbsOptions) {
    this.player = player;
    this.opts = opts;
    const { surface, buttons } = opts;
    // passive: false lets these keep the browser from scrolling, zooming or faking a mouse click
    const listen = (target: HTMLElement, type: string, fn: (e: TouchEvent) => void): void =>
      target.addEventListener(type, fn as EventListener, { passive: false });

    listen(surface, 'touchstart', (e) => {
      e.preventDefault();
      if (!opts.active()) return;
      Array.from(e.changedTouches).forEach((t) => {
        if (t.clientX < window.innerWidth / 2 && !this.walking) this.startWalking(t);
        else this.looking.set(t.identifier, { x: t.clientX, y: t.clientY });
      });
    });
    buttons.forEach((button) => {
      const key = button.dataset.key as string;
      listen(button, 'touchstart', (e) => {
        e.preventDefault();
        if (!opts.active()) return;
        button.classList.add('held');
        if (key === 'brush') {
          this.player.brushing = true;
          const t = e.changedTouches[0];
          this.looking.set(t.identifier, { x: t.clientX, y: t.clientY });
        } else {
          this.player.press(key, false);
        }
      });
      const up = (): void => {
        button.classList.remove('held');
        if (key === 'brush') this.player.brushing = false;
        else this.player.release(key);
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
        this.looking.delete(t.identifier);
        if (this.walking?.id === t.identifier) this.stopWalking();
      });
    };
    document.addEventListener('touchend', lift);
    document.addEventListener('touchcancel', lift);
  }

  /** Lets go of every thumb, as when the menu opens. */
  releaseAll(): void {
    this.looking.clear();
    this.stopWalking();
    this.opts.buttons.forEach((b) => b.classList.remove('held'));
  }

  private startWalking(t: Touch): void {
    this.walking = { id: t.identifier, x: t.clientX, y: t.clientY };
    const { stick, knob } = this.opts;
    stick.style.left = `${t.clientX}px`;
    stick.style.top = `${t.clientY}px`;
    knob.style.transform = '';
    stick.hidden = false;
  }

  private stopWalking(): void {
    this.walking = null;
    this.player.stick.set(0, 0);
    this.opts.stick.hidden = true;
  }

  private move(t: Touch): void {
    if (this.walking?.id === t.identifier) {
      let dx = t.clientX - this.walking.x;
      let dy = t.clientY - this.walking.y;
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
