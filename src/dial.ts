// A kitchen-timer dial for picking minutes: drag round the ring, scroll over it, or use the arrow
// keys. Zero, at the top, is off. Dragging past the top stops at the end rather than wrapping.

const R = 25;
const RING = 2 * Math.PI * R;

/** How the dial is set up, and who hears when it turns. */
export type DialOptions = {
  max: number;
  initial: number;
  /** called as the dial turns, with `done` true once a drag, scroll or key press settles */
  onChange: (minutes: number, done: boolean) => void;
};

/** The dial, drawn into `host` as an svg slider. */
export class Dial {
  private value: number;
  private max: number;
  private host: HTMLElement;
  private onChange: (minutes: number, done: boolean) => void;

  constructor(host: HTMLElement, opts: DialOptions) {
    this.host = host;
    this.max = opts.max;
    this.value = opts.initial;
    this.onChange = opts.onChange;
    const ticks = Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2;
      return `<line x1="${32 + Math.sin(a) * 29}" y1="${32 - Math.cos(a) * 29}" x2="${32 + Math.sin(a) * 31}" `
           + `y2="${32 - Math.cos(a) * 31}"/>`;
    }).join('');
    host.innerHTML = '<svg viewBox="0 0 64 64" aria-hidden="true">'
                   + `<g class="ticks">${ticks}</g>`
                   + `<circle class="track" cx="32" cy="32" r="${R}"/>`
                   + `<circle class="arc" cx="32" cy="32" r="${R}" transform="rotate(-90 32 32)"/>`
                   + '<circle class="knob" r="4.5"/>'
                   + '<text class="readout" x="32" y="36" text-anchor="middle"></text></svg>';
    host.tabIndex = 0;
    host.setAttribute('role', 'slider');
    host.setAttribute('aria-valuemin', '0');
    host.setAttribute('aria-valuemax', String(this.max));
    this.listen();
    this.draw();
  }

  private set(minutes: number, done: boolean): void {
    const next = Math.round(Math.min(this.max, Math.max(0, minutes)));
    const changed = next !== this.value;
    this.value = next;
    this.draw();
    if (changed || done) this.onChange(this.value, done);
  }

  private draw(): void {
    const share = this.value / this.max;
    const arc = this.host.querySelector('.arc') as SVGCircleElement;
    arc.setAttribute('stroke-dasharray', `${RING * share} ${RING}`);
    const a = share * Math.PI * 2;
    const knob = this.host.querySelector('.knob') as SVGCircleElement;
    knob.setAttribute('cx', String(32 + Math.sin(a) * R));
    knob.setAttribute('cy', String(32 - Math.cos(a) * R));
    (this.host.querySelector('.readout') as SVGTextElement).textContent = this.value ? `${this.value}m` : 'off';
    this.host.setAttribute('aria-valuenow', String(this.value));
    this.host.setAttribute('aria-valuetext', this.value ? `every ${this.value} minutes` : 'off');
  }

  private listen(): void {
    // minutes for where the pointer is, clockwise from the top
    const at = (e: PointerEvent): number => {
      const box = this.host.getBoundingClientRect();
      const x = e.clientX - (box.left + box.width / 2);
      const y = e.clientY - (box.top + box.height / 2);
      const turn = (Math.atan2(x, -y) / (Math.PI * 2) + 1) % 1;
      return turn * this.max;
    };
    let dragging = false;
    const follow = (e: PointerEvent): void => {
      let minutes = at(e);
      // crossing the top would jump between the ends, so hold at the end you came from
      if (this.value > this.max * 0.75 && minutes < this.max * 0.25) minutes = this.max;
      if (this.value < this.max * 0.25 && minutes > this.max * 0.75) minutes = 0;
      this.set(minutes, false);
    };
    this.host.addEventListener('pointerdown', (e) => {
      dragging = true;
      this.host.setPointerCapture(e.pointerId);
      follow(e);
    });
    this.host.addEventListener('pointermove', (e) => {
      if (dragging) follow(e);
    });
    const end = (): void => {
      if (!dragging) return;
      dragging = false;
      this.set(this.value, true);
    };
    this.host.addEventListener('pointerup', end);
    this.host.addEventListener('pointercancel', end);
    this.host.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.set(this.value + (e.deltaY < 0 ? 1 : -1) * (e.shiftKey ? 5 : 1), true);
    }, { passive: false });
    this.host.addEventListener('keydown', (e) => {
      const steps: { [key: string]: number } = {
        ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5,
      };
      if (e.key === 'Home') this.set(0, true);
      else if (e.key === 'End') this.set(this.max, true);
      else if (steps[e.key]) this.set(this.value + steps[e.key], true);
      else return;
      e.preventDefault();
    });
  }
}
